const path = require('path');
const express = require('express');
const { PublicKey } = require('@solana/web3.js');
const cfg = require('./config');
const db = require('./db');
const vault = require('./vault');
const engine = require('./engine');
const { chain } = engine;

const app = express();

const pub = path.join(__dirname, '..', 'public');
app.use(express.static(pub, { extensions: ['html'] }));
// Browser build of web3.js, so the launch page can hand transactions to the wallet.
app.get('/vendor/web3.js', (_req, res) => res.sendFile(require.resolve('@solana/web3.js/lib/index.iife.min.js')));
app.get('/use', (_req, res) => res.redirect(301, '/launch'));

const isKey = (s) => { try { return new PublicKey(s).toBase58() === s; } catch { return false; } };
const PUBLIC_COLS = `id, mint, pair_mint, pair_decimals, wallet, name, symbol, image, status, created_at, live_at,
  fees_in::text, beat_bucket::text, pair_bucket::text, beat_tokens::text, pair_bought::text, pair_dripped::text,
  last_drip_at`;

// Best-effort coin metadata from pump.fun's public API.
async function meta(mint) {
  if (cfg.DRY_RUN) {
    const names = ['Moth', 'Lantern', 'Pigeon', 'Saint', 'Velvet', 'Orbit', 'Gristle'];
    const n = names[Math.floor(Math.random() * names.length)];
    return { name: n, symbol: n.toUpperCase().slice(0, 5), image: null };
  }
  try {
    const r = await fetch(`https://frontend-api-v3.pump.fun/coins/${mint}`);
    if (!r.ok) return {};
    const j = await r.json();
    return { name: j.name, symbol: j.symbol, image: j.image_uri };
  } catch { return {}; }
}

const hits = new Map();
function limited(ip, max = 12) {
  const now = Date.now();
  const h = (hits.get(ip) || []).filter((t) => now - t < 3600_000);
  h.push(now);
  hits.set(ip, h);
  return h.length > max;
}

const DEV_BUYS = [0, 0.1, 0.5, 1];
const clean = (s, n) => String(s || '').trim().slice(0, n);
const url = (s) => { s = clean(s, 200); if (!s) return ''; return /^https?:\/\//i.test(s) ? s : 'https://' + s; };

// Step 1: upload metadata, make the coin wallet, build the launch transactions for the creator to sign.
app.post('/api/launch/prepare', express.json({ limit: '6mb' }), async (req, res) => {
  try {
    if (limited(req.ip)) return res.status(429).json({ error: 'Too many launches from here. Try again in an hour.' });
    const b = req.body || {};
    if (!isKey(b.user)) return res.status(400).json({ error: 'Connect a wallet first' });
    const name = clean(b.name, 32), symbol = clean(b.symbol, 10).replace(/^\$/, '').toUpperCase();
    if (!name) return res.status(400).json({ error: 'Add a name' });
    if (!/^[A-Z0-9]{1,10}$/.test(symbol)) return res.status(400).json({ error: 'Ticker must be 1 to 10 letters or numbers' });
    if (!isKey(b.pairMint)) return res.status(400).json({ error: 'Pick a pair token for your holders' });
    const devBuy = Number(b.devBuySol || 0);
    if (!DEV_BUYS.includes(devBuy)) return res.status(400).json({ error: 'Pick a first buy' });
    const m = /^data:(image\/(png|jpeg|gif|webp));base64,(.+)$/.exec(b.image || '');
    if (!m) return res.status(400).json({ error: 'Add an image (PNG, JPG, GIF or WebP)' });
    const image = Buffer.from(m[3], 'base64');
    if (image.length > 4 * 1024 * 1024) return res.status(400).json({ error: 'Image must be 4 MB or smaller' });

    const pair = await chain.mintInfo(b.pairMint);
    if (!pair.isSol && !cfg.DRY_RUN) {
      try { await chain.price(b.pairMint, pair.decimals); } catch { return res.status(400).json({ error: 'No swap route found for that pair token' }); }
    }
    vault.newWallet(); // fails fast if MASTER_KEY is not set
    const uri = await chain.uploadMetadata({
      image, mime: m[1], name, symbol, description: clean(b.description, 1000),
      twitter: url(b.twitter), telegram: url(b.telegram), website: url(b.website),
    });
    let imageUrl = null;
    if (!cfg.DRY_RUN) { try { imageUrl = (await (await fetch(uri)).json()).image || null; } catch {} }
    const w = vault.newWallet();
    const built = await chain.buildLaunch({ user: b.user, coinWallet: w.pubkey, name, symbol, uri, devBuyLamports: Math.round(devBuy * 1e9) });
    await db.q(
      `insert into projects(mint,pair_mint,pair_decimals,wallet,wallet_sealed,name,symbol,image,creator,uri,status) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'prepared')`,
      [built.mint, b.pairMint, pair.decimals, w.pubkey, w.sealed, name, symbol, imageUrl, b.user, uri],
    );
    res.json({ mint: built.mint, wallet: w.pubkey, txs: built.txs });
  } catch (e) {
    console.error('[prepare]', e.message);
    res.status(400).json({ error: /MASTER_KEY/.test(e.message) ? 'Launches are not switched on yet' : e.message });
  }
});

// Step 2: the creator signed both transactions; send them, then lock the fees.
app.post('/api/launch/submit', express.json({ limit: '64kb' }), async (req, res) => {
  try {
    const { mint, txs } = req.body || {};
    const [p] = await db.q("select * from projects where mint=$1 and status='prepared'", [mint]);
    if (!p) return res.status(404).json({ error: 'Launch not found or already sent' });
    if (!Array.isArray(txs) || txs.length !== 2) return res.status(400).json({ error: 'Expected two signed transactions' });
    const sigs = await chain.submitSigned(txs, { user: p.creator, mint });
    await db.q("update projects set status='locking' where id=$1", [p.id]);
    await engine.event(p, 'launch', { sig: sigs[0], note: 'Launched on pump.fun' });
    engine.lockTick().catch(() => {}); // lock right away rather than waiting for the loop
    res.json({ ok: true, mint, sig: sigs[0] });
  } catch (e) {
    console.error('[submit]', e.message);
    res.status(400).json({ error: e.message });
  }
});

const holdersPaid = (events) => events.filter((e) => e.kind === 'drip').reduce((a, e) => a + (parseInt(e.note, 10) || 0), 0);

app.get('/api/coins', async (_req, res) => {
  const rows = await db.q(`select ${PUBLIC_COLS} from projects where status='live' order by fees_in desc, live_at desc limit 200`);
  const vols = await db.q("select project_id, coalesce(sum(lamports),0)::text as v from events where kind in ('support','trim','pulse') group by project_id");
  const vm = new Map(vols.map((v) => [v.project_id, v.v]));
  res.json(rows.map((c) => ({ ...c, beat_volume: vm.get(c.id) || '0', ticks: engine.getTicks(c.id).filter((_, i, a) => i >= a.length - 240) })));
});

app.get('/api/featured', async (_req, res) => {
  const [p] = cfg.FEATURED_MINT
    ? [{ mint: cfg.FEATURED_MINT }]
    : await db.q("select mint from projects where status='live' order by fees_in desc limit 1");
  res.json({ mint: p ? p.mint : null });
});

app.get('/api/coin/:mint', async (req, res) => {
  const [p] = await db.q(`select ${PUBLIC_COLS} from projects where mint=$1 order by (status='live') desc, id desc limit 1`, [req.params.mint]);
  if (!p) return res.status(404).json({ error: 'not found' });
  const events = await db.q('select kind, lamports::text, tokens::text, price, sig, note, at from events where project_id=$1 order by id desc limit 300', [p.id]);
  const [v] = await db.q("select coalesce(sum(lamports),0)::text as v from events where project_id=$1 and kind in ('support','trim','pulse')", [p.id]);
  const allDrips = await db.q("select note from events where project_id=$1 and kind='drip'", [p.id]);
  res.json({
    ...p, events, ticks: engine.getTicks(p.id),
    beat_volume: v.v,
    holders_paid: holdersPaid(allDrips.map((d) => ({ ...d, kind: 'drip' }))),
    next_drip_at: engine.nextDropAt(),
    min_drip: cfg.MIN_DRIP_LAMPORTS,
    airdropped_sol: await airdroppedSol(p.id),
    drip_every: cfg.DRIP_EVERY_MS,
    split: { beat: cfg.BEAT_BPS, pair: cfg.PAIR_BPS },
  });
});

// SOL value of everything sent to holders: SOL spent buying pair tokens, plus SOL airdropped directly.
async function airdroppedSol(projectId) {
  const where = projectId ? 'and project_id=$1' : '';
  const [r] = await db.q(
    `select coalesce(sum(lamports),0)::text as v from events where (kind='pair_buy' or (kind='drip' and lamports is not null)) ${where}`,
    projectId ? [projectId] : [],
  );
  return r.v;
}

// Platform totals across every coin, for the home dashboard.
app.get('/api/overview', async (_req, res) => {
  const [t] = await db.q(`select count(*)::int as coins, coalesce(sum(fees_in),0)::text as fees,
    coalesce(sum(pair_bucket),0)::text as pot, coalesce(sum(beat_bucket),0)::text as beat_ready,
    count(*) filter (where pair_bucket >= $1)::int as dropping
    from projects where status='live'`, [String(cfg.MIN_DRIP_LAMPORTS)]);
  const [v] = await db.q("select coalesce(sum(lamports),0)::text as v, count(*)::int as n from events where kind in ('support','trim','pulse')");
  const drips = await db.q("select note from events where kind='drip'");
  const events = await db.q(
    `select e.kind, e.lamports::text, e.tokens::text, e.price, e.sig, e.note, e.at, p.mint, p.symbol, p.pair_mint
     from events e join projects p on p.id=e.project_id order by e.id desc limit 400`,
  );
  res.json({
    ...t, beat_volume: v.v, beat_trades: v.n, airdropped_sol: await airdroppedSol(null),
    holders_paid: holdersPaid(drips.map((d) => ({ ...d, kind: 'drip' }))), airdrops: drips.length,
    next_drip_at: engine.nextDropAt(), drip_every: cfg.DRIP_EVERY_MS, min_drip: cfg.MIN_DRIP_LAMPORTS,
    split: { beat: cfg.BEAT_BPS, pair: cfg.PAIR_BPS }, events,
  });
});

app.get('/api/feed', async (_req, res) => {
  res.json(await db.q(
    `select e.kind, e.lamports::text, e.tokens::text, e.sig, e.note, e.at, p.mint, p.symbol
     from events e join projects p on p.id=e.project_id order by e.id desc limit 60`,
  ));
});

app.get('/api/stats', async (_req, res) => {
  const [s] = await db.q(
    "select count(*)::int as coins, coalesce(sum(fees_in),0)::text as fees from projects where status='live'",
  );
  const [d] = await db.q("select count(*)::int as drips from events where kind='drip'");
  const [b] = await db.q("select count(*)::int as beats, coalesce(sum(lamports),0)::text as beat_volume from events where kind in ('support','trim','pulse')");
  res.json({ ...s, ...d, ...b, split: { beat: cfg.BEAT_BPS, pair: cfg.PAIR_BPS }, dryRun: cfg.DRY_RUN, site: cfg.SITE_NAME });
});

app.get('/coin/:mint', (_req, res) => res.sendFile(path.join(pub, 'coin.html')));

(async () => {
  if (cfg.BEAT_BPS + cfg.PAIR_BPS !== 10000) throw new Error('BEAT_BPS + PAIR_BPS must equal 10000');
  await db.init();
  app.listen(cfg.PORT, () => console.log(`${cfg.SITE_NAME} on :${cfg.PORT}`));
  if (process.env.NO_ENGINE !== '1') engine.start();
})();
