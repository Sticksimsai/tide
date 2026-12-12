const path = require('path');
const express = require('express');
const { PublicKey } = require('@solana/web3.js');
const cfg = require('./config');
const db = require('./db');
const vault = require('./vault');
const engine = require('./engine');
const { chain } = engine;

const app = express();
app.use(express.json({ limit: '20kb' }));
const pub = path.join(__dirname, '..', 'public');
app.use(express.static(pub, { extensions: ['html'] }));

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
function limited(ip) {
  const now = Date.now();
  const h = (hits.get(ip) || []).filter((t) => now - t < 3600_000);
  h.push(now);
  hits.set(ip, h);
  return h.length > 10;
}

app.post('/api/register', async (req, res) => {
  try {
    if (limited(req.ip)) return res.status(429).json({ error: 'Too many registrations, try again later' });
    const { mint, pairMint } = req.body || {};
    if (!isKey(mint)) return res.status(400).json({ error: 'That coin address is not valid' });
    if (!isKey(pairMint)) return res.status(400).json({ error: 'That pair token address is not valid' });
    if (mint === pairMint) return res.status(400).json({ error: 'The pair token must be a different token' });
    const live = await db.q("select 1 from projects where mint=$1 and status='live'", [mint]);
    if (live.length) return res.status(409).json({ error: 'This coin is already live' });

    await chain.mintInfo(mint);
    const pair = await chain.mintInfo(pairMint);
    if (!pair.isSol && !cfg.DRY_RUN) {
      // Make sure there is a route to buy the pair token at all.
      try { await chain.price(pairMint, pair.decimals); } catch { return res.status(400).json({ error: 'No swap route found for that pair token' }); }
    }

    const w = vault.newWallet();
    const m = await meta(mint);
    const [p] = await db.q(
      `insert into projects(mint,pair_mint,pair_decimals,wallet,wallet_sealed,name,symbol,image) values($1,$2,$8,$3,$4,$5,$6,$7) returning ${PUBLIC_COLS}`,
      [mint, pairMint, w.pubkey, w.sealed, m.name || null, m.symbol || null, m.image || null, pair.decimals],
    );
    res.json(p);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/setup/:wallet', async (req, res) => {
  const [p] = await db.q(`select ${PUBLIC_COLS} from projects where wallet=$1`, [req.params.wallet]);
  if (!p) return res.status(404).json({ error: 'not found' });
  let lock = { ok: p.status === 'live' };
  if (p.status === 'pending') { try { lock = await chain.checkLock(p.mint, p.wallet); } catch (e) { lock = { ok: false, reason: e.message }; } }
  res.json({ ...p, lock });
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
  const last = p.last_drip_at ? new Date(p.last_drip_at).getTime() : null;
  res.json({
    ...p, events, ticks: engine.getTicks(p.id),
    beat_volume: v.v,
    holders_paid: holdersPaid(allDrips.map((d) => ({ ...d, kind: 'drip' }))),
    next_drip_at: last ? last + cfg.DRIP_EVERY_MS : null,
    drip_every: cfg.DRIP_EVERY_MS,
    split: { beat: cfg.BEAT_BPS, pair: cfg.PAIR_BPS },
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
