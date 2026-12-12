const path = require('path');
const express = require('express');
const { PublicKey, Keypair } = require('@solana/web3.js');
const cfg = require('./config');
const db = require('./db');
const vault = require('./vault');
const engine = require('./engine');
const { chain } = engine;

const app = express();

const pub = path.join(__dirname, '..', 'public');
// Pages, scripts and styles change with every deploy: make browsers always check for the latest.
app.use(express.static(pub, { extensions: ['html'], setHeaders: (res, file) => {
  if (/\.(html|js|css)$/.test(file)) res.set('Cache-Control', 'no-cache, must-revalidate');
} }));
// Browser build of web3.js, so the launch page can hand transactions to the wallet.
app.get('/vendor/web3.js', (_req, res) => res.sendFile(require.resolve('@solana/web3.js/lib/index.iife.min.js')));
app.get('/use', (_req, res) => res.redirect(301, '/launch'));
app.get('/m/:file', async (req, res) => {
  const [, id, ext] = /^([\w-]+)\.(json|png|jpg|gif|webp)$/.exec(req.params.file) || [];
  if (!id) return res.status(404).end();
  // A new coin's picture is fetched by hundreds of bots at once: read it from the database once,
  // then answer everyone from memory.
  if (!mediaCache.has(id)) {
    if (mediaCache.size >= 300) mediaCache.delete(mediaCache.keys().next().value);
    mediaCache.set(id, db.q('select mime, image, meta from media where id=$1', [id])
      .then(([r]) => (r ? { mime: r.mime, meta: r.meta, buf: Buffer.from(r.image, 'base64') } : null))
      .catch(() => { mediaCache.delete(id); return null; }));
  }
  const r = await mediaCache.get(id);
  if (!r) { mediaCache.delete(id); return res.status(404).end(); }
  res.set('Cache-Control', 'public, max-age=31536000, immutable').set('Access-Control-Allow-Origin', '*');
  if (ext === 'json') return res.type('application/json').send(r.meta);
  res.type(r.mime).send(r.buf);
});
const mediaCache = new Map();

// Pair-token picker: popular tokens with icons, and search, from Jupiter's token list.
const tokCache = new Map();
async function jupTokens(path) {
  const hit = tokCache.get(path);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.data;
  const headers = cfg.JUP_API_KEY ? { 'x-api-key': cfg.JUP_API_KEY } : {};
  const base = cfg.JUP_API_KEY ? 'https://api.jup.ag' : 'https://lite-api.jup.ag';
  const r = await fetch(base + path, { headers });
  if (!r.ok) throw new Error('token list ' + r.status);
  const data = (await r.json()).map((x) => ({
    mint: x.id, symbol: x.symbol, name: x.name, icon: x.icon || null, decimals: x.decimals,
    verified: !!x.isVerified, mcap: x.mcap || null, price: x.usdPrice || null,
  }));
  tokCache.set(path, { at: Date.now(), data });
  return data;
}
const PINNED = ['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'];
app.get('/api/tokens', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 64);
    if (q) return res.json((await jupTokens('/tokens/v2/search?query=' + encodeURIComponent(q))).slice(0, 20));
    const [pinned, top] = await Promise.all([
      jupTokens('/tokens/v2/search?query=' + PINNED.join(',')),
      jupTokens('/tokens/v2/toptraded/24h?limit=40'),
    ]);
    const seen = new Set();
    const list = [...PINNED.map((m) => pinned.find((x) => x.mint === m)).filter(Boolean), ...top.filter((x) => x.verified)]
      .filter((x) => !seen.has(x.mint) && seen.add(x.mint));
    res.json(list.slice(0, 24));
  } catch (e) {
    res.json(PINNED.map((m, i) => ({ mint: m, symbol: ['SOL', 'USDC', 'USDT'][i], name: ['Solana', 'USD Coin', 'Tether'][i], icon: null, verified: true })));
  }
});

const isKey = (s) => { try { return new PublicKey(s).toBase58() === s; } catch { return false; } };
const PUBLIC_COLS = `id, mint, uri, pair_mint, pair_decimals, quote_mint, quote_decimals, pair_symbol, wallet, name, symbol, image, status, created_at, live_at,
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
const cleanMeta = (md) => { const o = { ...md }; for (const k of ['twitter', 'telegram', 'website', 'description']) if (!o[k]) delete o[k]; return o; };
// The permanent wallet that signs Arweave uploads (made once, stored encrypted).
async function uploaderSecret() {
  const [r] = await db.q("select v from settings where k='arweave_signer'");
  if (r) return vault.open(r.v).secretKey;
  const w = vault.newWallet();
  await db.q("insert into settings(k,v) values('arweave_signer',$1) on conflict (k) do nothing", [w.sealed]);
  const [again] = await db.q("select v from settings where k='arweave_signer'");
  return vault.open(again.v).secretKey;
}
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
    // Pair tokens pump.fun accepts as a quote launch truly paired (the coin trades against it).
    // Anything else launches in SOL and Tide buys the pair token for each airdrop.
    let quote = null;
    if (!pair.isSol) {
      try {
        const q = await chain.resolveQuote(b.pairMint);
        if (q.source !== 'sol') quote = q;
      } catch {}
      if (!quote && !cfg.DRY_RUN) {
        try { await chain.price(b.pairMint, pair.decimals); } catch { return res.status(400).json({ error: 'No swap route found for that pair token' }); }
      }
    }
    let devBuyQuote = null, swapTx = null, needSwap = false;
    if (quote && devBuy > 0) {
      // Paired first buy is paid in the pair token. If the wallet doesn't hold enough, the same
      // approval first swaps the SOL amount into it through Jupiter.
      const lpu = await chain.lamportsPerUnit(quote.mint, quote.decimals);
      if (!(lpu > 0)) return res.status(400).json({ error: 'Could not price the pair token for the first buy' });
      const need = BigInt(Math.floor((devBuy * 1e9) / lpu));
      const have = await chain.tokenBal(b.user, quote.mint, quote.quoteTokenProgram).catch(() => 0n);
      if (BigInt(have) >= need) devBuyQuote = String(need);
      else {
        needSwap = true; // built after the upload below, so its blockhash is fresh when the wallet signs
      }
    }
    vault.newWallet(); // fails fast if MASTER_KEY is not set
    // The coin's address is chosen now so its website can be locked to its own Tide page.
    const mintKp = Keypair.generate();
    const siteBase = (cfg.PUBLIC_URL || `https://${req.get('host')}`).replace(/\/$/, '');
    const md = { name, symbol, description: clean(b.description, 1000), twitter: url(b.twitter), telegram: url(b.telegram), website: `${siteBase}/coin/${mintKp.publicKey.toBase58()}` };
    let uri, imageUrl = null;
    try {
      // Tide hosts the image and details itself: they are served the instant the coin is created, so
      // the picture and links show everywhere straight away. Arweave (METADATA=arweave) is permanent
      // but takes minutes to appear, which left new coins with no picture.
      if (cfg.METADATA !== 'arweave') throw new Error('self-hosting by default');
      // pump.fun no longer takes anonymous uploads, so metadata goes to Arweave (permanent, decentralised).
      ({ uri, imageUrl } = await chain.uploadArweave({ image, signerSecret: await uploaderSecret(), meta: { ...cleanMeta(md), showName: true, createdOn: cfg.PUBLIC_URL || `https://${req.get('host')}` } }));
      console.log('[prepare] metadata on Arweave', uri);
    } catch (e) {
      // Arweave unavailable: host the image and metadata on Tide instead.
      if (cfg.METADATA === 'arweave') console.warn('[prepare] Arweave upload failed, self-hosting metadata:', e.message);
      const base = cfg.PUBLIC_URL || `https://${req.get('host')}`;
      const id = require('crypto').randomBytes(9).toString('base64url');
      // Stored small (512px WebP, under 90 KB) so serving it to every bot at launch stays cheap.
      let mime = m[1], ext = m[2] === 'jpeg' ? 'jpg' : m[2], b64 = m[3];
      try { b64 = (await require('./chain').shrinkImage(Buffer.from(m[3], 'base64'))).toString('base64'); mime = 'image/webp'; ext = 'webp'; }
      catch (err) { console.warn('[prepare] could not shrink image:', err.message); }
      imageUrl = `${base}/m/${id}.${ext}`;
      uri = `${base}/m/${id}.json`;
      // Same fields, in the same shape, as pump.fun's own coin details, so every terminal can read them.
      const meta = { name, symbol, description: md.description || '', image: imageUrl, showName: true, createdOn: 'https://pump.fun', ...(md.twitter ? { twitter: md.twitter } : {}), website: md.website };
      await db.q('insert into media(id,mime,image,meta) values($1,$2,$3,$4)', [id, mime, b64, JSON.stringify(meta)]);
      // Ready in memory before the coin exists, so the first rush of requests never waits on the database.
      mediaCache.set(id, Promise.resolve({ mime, meta: JSON.stringify(meta), buf: Buffer.from(b64, 'base64') }));
    }
    const w = vault.newWallet();
    if (needSwap) {
      const sw = await chain.buildUserSwap(b.user, chain.SOL, quote.mint, Math.round(devBuy * 1e9));
      swapTx = sw.tx;
      devBuyQuote = String(sw.minOut);
    }
    const built = await chain.buildLaunch({ user: b.user, coinWallet: w.pubkey, name, symbol, uri, devBuyLamports: Math.round(devBuy * 1e9), quoteMint: quote ? quote.mint : null, devBuyQuote, buyAfterSwap: !!swapTx, mintSecret: mintKp.secretKey });
    await db.q(
      `insert into projects(mint,pair_mint,pair_decimals,wallet,wallet_sealed,name,symbol,image,creator,uri,status,quote_mint,quote_program,quote_decimals,pair_symbol)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'prepared',$11,$12,$13,$14)`,
      [built.mint, b.pairMint, pair.decimals, w.pubkey, w.sealed, name, symbol, imageUrl, b.user, uri,
        quote ? quote.mint : chain.SOL, quote ? quote.quoteTokenProgram : null, quote ? quote.decimals : 9, clean(b.pairSymbol, 16) || null],
    );
    res.json({ mint: built.mint, wallet: w.pubkey, txs: swapTx ? [swapTx, ...built.txs] : built.txs, paired: !!quote, devBuyQuote, swapsFirst: !!swapTx });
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
    if (!Array.isArray(txs) || txs.length < 2 || txs.length > 3) return res.status(400).json({ error: 'Expected the signed launch transactions' });
    const sigs = await chain.submitSigned(txs, { user: p.creator, mint });
    await db.q("update projects set status='locking' where id=$1", [p.id]);
    await engine.event(p, 'launch', { sig: sigs[0], note: 'Launched on pump.fun' });
    engine.kickLock(); // lock right away rather than waiting for the loop
    res.json({ ok: true, mint, sig: sigs[0] });
  } catch (e) {
    console.error('[submit]', e.message);
    res.status(400).json({ error: e.message });
  }
});

// Paired coins hold buckets in their pair token; convert to SOL value for display.
async function solView(c) {
  const paired = c.quote_mint && c.quote_mint !== chain.SOL;
  let r = 1;
  if (paired) { try { r = await chain.lamportsPerUnit(c.quote_mint, c.quote_decimals); } catch { r = 0; } }
  const v = (x) => String(Math.floor(Number(x || 0) * r));
  return { paired, beat_bucket_sol: v(c.beat_bucket), pair_bucket_sol: v(c.pair_bucket) };
}
const holdersPaid = (events) => events.filter((e) => e.kind === 'drip').reduce((a, e) => a + (parseInt(e.note, 10) || 0), 0);

const balCache = new Map();
app.get('/api/balance/:addr', async (req, res) => {
  if (!isKey(req.params.addr)) return res.status(400).json({ error: 'bad address' });
  const hit = balCache.get(req.params.addr);
  if (hit && Date.now() - hit.at < 10_000) return res.json({ sol: hit.sol });
  try {
    const sol = (await chain.solBalance(req.params.addr)) / 1e9;
    balCache.set(req.params.addr, { at: Date.now(), sol });
    res.json({ sol });
  } catch { res.json({ sol: null }); }
});

// SOL price in USD, for market caps in dollars.
let solUsd = { at: 0, usd: null };
async function getSolUsd() {
  if (cfg.DRY_RUN) return 150;
  if (Date.now() - solUsd.at < 60_000 && solUsd.usd) return solUsd.usd;
  try {
    const r = await fetch('https://lite-api.jup.ag/price/v3?ids=' + chain.SOL);
    const j = await r.json();
    const usd = Number(j[chain.SOL]?.usdPrice);
    if (usd > 0) solUsd = { at: Date.now(), usd };
  } catch {}
  return solUsd.usd;
}
app.get('/api/solusd', async (_req, res) => res.json({ usd: await getSolUsd() }));

// Links from a coin's metadata JSON (Arweave, IPFS or self-hosted), cached.
const metaCache = new Map();
async function coinMeta(p) {
  if (!p.uri) return {};
  const hit = metaCache.get(p.uri);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.m;
  let m = {};
  try {
    const self = /\/m\/([\w-]+)\.json$/.exec(p.uri);
    if (self) { const [r] = await db.q('select meta from media where id=$1', [self[1]]); if (r) m = JSON.parse(r.meta); }
    else if (!cfg.DRY_RUN) m = await (await fetch(p.uri, { signal: AbortSignal.timeout(4000) })).json();
  } catch {}
  const pick = { description: m.description || '', twitter: m.twitter || '', website: m.website || '', telegram: m.telegram || '' };
  metaCache.set(p.uri, { at: Date.now(), m: pick });
  return pick;
}
// Fees waiting inside pump.fun (not yet collected), converted to SOL value. Cached 30s.
const pendCache = new Map();
async function pending(p) {
  if (p.status !== 'live') return null;
  const hit = pendCache.get(p.id);
  if (hit && Date.now() - hit.at < 30_000) return hit.v;
  let v = null;
  try {
    const paired = p.quote_mint && p.quote_mint !== chain.SOL;
    const r = await chain.pendingFees(p.mint, paired ? { mint: p.quote_mint } : null);
    const lpu = paired ? await chain.lamportsPerUnit(p.quote_mint, p.quote_decimals) : 1;
    v = { pending_sol: String(Math.floor(Number(r.pending) * lpu)), minimum_sol: r.minimum != null ? String(r.minimum) : null };
  } catch {}
  pendCache.set(p.id, { at: Date.now(), v });
  return v;
}
// Name and icon of a coin's pair token.
async function tokenInfo(mint) {
  try { const l = await jupTokens('/tokens/v2/search?query=' + mint); const t = l.find((x) => x.mint === mint); if (t) return t; } catch {}
  return { mint, symbol: mint === chain.SOL ? 'SOL' : null, name: null, icon: null };
}

app.get('/api/quotes', async (req, res) => {
  try {
    if (req.query.mint) return res.json(await chain.resolveQuote(String(req.query.mint)));
    res.json(await chain.supportedQuotes());
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.get('/api/coins', async (_req, res) => {
  const rows = await db.q(`select ${PUBLIC_COLS} from projects where status='live' and hidden=false order by fees_in desc, live_at desc limit 200`);
  const vols = await db.q("select project_id, coalesce(sum(lamports),0)::text as v from events where kind in ('support','trim','pulse') group by project_id");
  const vm = new Map(vols.map((v) => [v.project_id, v.v]));
  res.json(await Promise.all(rows.map(async (c) => ({ ...c, ...(await solView(c)), beat_volume: vm.get(c.id) || '0', ticks: await engine.getTicks(c.id, 240) }))));
});

app.get('/api/main', async (_req, res) => {
  const ticks = cfg.MAIN_MINT ? await engine.getTicks(0) : [];
  res.json({ mint: cfg.MAIN_MINT, symbol: 'TIDE', name: 'Tide', image: '/tide-token.png', live: ticks.length > 0, ticks, sol_usd: await getSolUsd() });
});

app.get('/api/featured', async (_req, res) => {
  const [p] = cfg.FEATURED_MINT
    ? [{ mint: cfg.FEATURED_MINT }]
    : await db.q("select mint from projects where status='live' and hidden=false order by fees_in desc limit 1");
  res.json({ mint: p ? p.mint : null });
});

app.get('/api/coin/:mint', async (req, res) => {
  const [p] = await db.q(`select ${PUBLIC_COLS} from projects where mint=$1 and hidden=false order by (status='live') desc, id desc limit 1`, [req.params.mint]);
  if (!p) return res.status(404).json({ error: 'not found' });
  // Tide's own activity, plus the latest market trades, newest first.
  const own = await db.q("select kind, lamports::text, tokens::text, price, sig, note, at from events where project_id=$1 and kind not in ('buy','sell') order by id desc limit 300", [p.id]);
  const mkt = await db.q("select kind, lamports::text, tokens::text, price, sig, note, at from events where project_id=$1 and kind in ('buy','sell') order by id desc limit 60", [p.id]);
  const events = [...own, ...mkt].sort((a, b) => new Date(b.at) - new Date(a.at));
  const [v] = await db.q("select coalesce(sum(lamports),0)::text as v from events where project_id=$1 and kind in ('support','trim','pulse')", [p.id]);
  const allDrips = await db.q("select note from events where project_id=$1 and kind='drip'", [p.id]);
  res.json({
    ...p, ...(await solView(p)), events, ticks: await engine.getTicks(p.id),
    meta: await coinMeta(p), pair_token: await tokenInfo(p.pair_mint), sol_usd: await getSolUsd(), fees_pending: await pending(p),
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
  const live = await db.q(`select ${PUBLIC_COLS} from projects where status='live' and hidden=false`);
  let fees = 0n, pot = 0n, beatReady = 0n, dropping = 0;
  for (const c of live) {
    const v = await solView(c);
    fees += BigInt(c.fees_in); pot += BigInt(v.pair_bucket_sol); beatReady += BigInt(v.beat_bucket_sol);
    if (BigInt(v.pair_bucket_sol) >= BigInt(cfg.MIN_DRIP_LAMPORTS)) dropping++;
  }
  const t = { coins: live.length, fees: String(fees), pot: String(pot), beat_ready: String(beatReady), dropping };
  const [v] = await db.q("select coalesce(sum(lamports),0)::text as v, count(*)::int as n from events where kind in ('support','trim','pulse')");
  const drips = await db.q("select note from events where kind='drip'");
  const events = await db.q(
    `select e.kind, e.lamports::text, e.tokens::text, e.price, e.sig, e.note, e.at, p.mint, p.symbol, p.pair_mint
     from events e join projects p on p.id=e.project_id where e.kind not in ('buy','sell') and p.hidden=false order by e.id desc limit 400`,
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
     from events e join projects p on p.id=e.project_id where e.kind not in ('buy','sell') and p.hidden=false order by e.id desc limit 60`,
  ));
});

app.get('/api/stats', async (_req, res) => {
  const [s] = await db.q(
    "select count(*)::int as coins, coalesce(sum(fees_in),0)::text as fees from projects where status='live' and hidden=false",
  );
  const [d] = await db.q("select count(*)::int as drips from events where kind='drip'");
  const [b] = await db.q("select count(*)::int as beats, coalesce(sum(lamports),0)::text as beat_volume from events where kind in ('support','trim','pulse')");
  res.json({ ...s, ...d, ...b, split: { beat: cfg.BEAT_BPS, pair: cfg.PAIR_BPS }, dryRun: cfg.DRY_RUN, site: cfg.SITE_NAME, main: cfg.MAIN_CA_PUBLIC ? cfg.MAIN_MINT : null });
});

app.get('/coin/:mint', (_req, res) => res.set('Cache-Control', 'no-cache, must-revalidate').sendFile(path.join(pub, 'coin.html')));

(async () => {
  if (cfg.BEAT_BPS + cfg.PAIR_BPS !== 10000) throw new Error('BEAT_BPS + PAIR_BPS must equal 10000');
  await db.init();
  app.listen(cfg.PORT, () => console.log(`${cfg.SITE_NAME} on :${cfg.PORT}`));
  if (process.env.NO_ENGINE !== '1') engine.start();
})();
