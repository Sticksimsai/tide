// The four loops: lock watcher, fee claimer (does the 50/50 split), beat, pair drips.
const cfg = require('./config');
const db = require('./db');
const vault = require('./vault');
const chain = cfg.DRY_RUN ? require('./sim') : require('./chain');

// Every balance update is written as col + $n (negated for spends) so it is safe on real
// Postgres and on the in-memory test database alike.
const busy = new Set();

// Price samples per coin for the candle charts, kept in Postgres so charts survive restarts.
const MAX_TICKS = 1500;
function pushTick(id, price) {
  db.q('insert into ticks(project_id, at, price) values($1,$2,$3)', [id, String(Date.now()), price]).catch(() => {});
}
async function getTicks(id, limit = MAX_TICKS) {
  const rows = await db.q('select at::text, price from ticks where project_id=$1 order by at desc limit $2', [id, limit]);
  return rows.reverse().map((r) => [Number(r.at), r.price]);
}
async function pruneTicks() {
  await db.q('delete from ticks where at < $1', [String(Date.now() - 3 * 86400_000)]);
}

// Airdrops run on one shared clock for every coin: :00, :15, :30, :45 (DRIP_EVERY_MS).
const slotStart = (now = Date.now()) => Math.floor(now / cfg.DRIP_EVERY_MS) * cfg.DRIP_EVERY_MS;
const nextDropAt = (now = Date.now()) => slotStart(now) + cfg.DRIP_EVERY_MS;
const doneSlot = new Map(); // project id -> slot already handled (dripped or rolled over)
const log = (...a) => console.log(new Date().toISOString(), ...a);
const B = (v) => BigInt(v ?? 0);
const s = (l) => (Number(l) / 1e9).toFixed(4);
const minus = (a, b) => (a > b ? a - b : 0n);
const event = (p, kind, f = {}) =>
  db.q('insert into events(project_id,kind,lamports,tokens,price,sig,note) values($1,$2,$3,$4,$5,$6,$7)', [
    p.id, kind, f.lamports != null ? String(f.lamports) : null, f.tokens != null ? String(f.tokens) : null,
    f.price ?? null, f.sig ?? null, f.note ?? null,
  ]);

async function withProject(p, fn) {
  if (busy.has(p.id)) return;
  busy.add(p.id);
  try {
    await fn();
  } catch (e) {
    log(`[${p.symbol || p.mint.slice(0, 6)}]`, e.message);
  } finally {
    busy.delete(p.id);
  }
}

// Paired coins are quoted in their pair token on pump.fun: fees, the beat's bucket and the
// airdrop pot are all held in that token (base units). SOL coins keep everything in lamports.
// Events and fees_in are always recorded in lamports (SOL value) so totals add up across coins.
const isPaired = (p) => !!p.quote_mint && p.quote_mint !== chain.SOL;
const quoteOf = (p) => ({ mint: p.quote_mint, program: p.quote_program, decimals: p.quote_decimals });
async function rate(p) { return isPaired(p) ? chain.lamportsPerUnit(p.quote_mint, p.quote_decimals) : 1; } // lamports per unit
const toSol = (units, r) => B(Math.floor(Number(units) * r));
const fromSol = (lamports, r) => (r > 0 ? B(Math.ceil(Number(lamports) / r)) : 0n);

// Paired coin wallets earn fees in the pair token, so they top up their own SOL for gas/rent
// by swapping a little of a bucket. Returns pair-token units spent.
async function ensureSol(p, kp, needLamports, col) {
  const have = B(await chain.solBalance(p.wallet));
  if (have >= B(needLamports)) return 0n;
  const r = await rate(p);
  const want = fromSol(B(needLamports) - have + 5_000_000n, r);
  const avail = B(p[col]);
  const amt = want < avail ? want : avail;
  if (amt <= 0n) return 0n;
  const sw = await chain.swap(kp, p.quote_mint, chain.SOL, amt);
  await db.q(`update projects set ${col}=${col}+$2 where id=$1`, [p.id, String(-sw.inAmount)]);
  p[col] = String(B(p[col]) - B(sw.inAmount));
  await event(p, 'gas', { lamports: sw.outAmount, tokens: sw.inAmount, sig: sw.sig, note: 'swapped for transaction fees and rent' });
  return B(sw.inAmount);
}

// 1. Launched coins: Tide sends the lock (100% of creator fees to the coin wallet,
//    which pump allows to be set only once), then the coin goes live.
const lockTried = new Map();
async function lockTick() {
  for (const p of await db.q("select * from projects where status='locking' and created_at > now() - interval '7 days'")) {
    await withProject(p, async () => {
      const r = await chain.checkLock(p.mint, p.wallet);
      if (r.ok) {
        await db.q("update projects set status='live', live_at=now() where id=$1", [p.id]);
        await event(p, 'lock', { note: '100% of creator fees locked to this coin wallet' });
        log('live', p.mint);
        return;
      }
      const last = lockTried.get(p.id) || 0;
      if (Date.now() - last < 60_000) return; // one attempt a minute
      lockTried.set(p.id, Date.now());
      const sig = await chain.lockFees(p.mint, vault.open(p.wallet_sealed), isPaired(p) ? quoteOf(p) : null);
      log('lock sent', p.mint, sig);
    });
  }
}

// 2. Pull fees from pump and split them: platform cut, then BEAT_BPS / PAIR_BPS.
async function claimTick() {
  for (const p of await db.q("select * from projects where status='live'")) {
    await withProject(p, async () => {
      const kp = vault.open(p.wallet_sealed);
      const paired = isPaired(p);
      let accounted = 0n;
      if (paired) { const [f] = await db.q('select beat_bucket::text, pair_bucket::text from projects where id=$1', [p.id]); accounted = B(f.beat_bucket) + B(f.pair_bucket); }
      const got = paired ? await chain.claimFeesQuote(p.mint, kp, quoteOf(p), accounted) : await chain.claimFees(p.mint, kp);
      const total = B(paired ? got.amount : got.lamports);
      if (total <= 0n) return;
      const r = await rate(p);
      const cut = paired ? 0n : (total * B(cfg.PLATFORM_FEE_BPS)) / 10000n; // platform cut is SOL coins only
      const rest = total - cut;
      const beat = (rest * B(cfg.BEAT_BPS)) / 10000n;
      const pair = rest - beat;
      const solValue = toSol(total, r);
      await db.q(
        'update projects set fees_in=fees_in+$2, beat_bucket=beat_bucket+$3, pair_bucket=pair_bucket+$4, platform_cut=platform_cut+$5 where id=$1',
        [p.id, String(solValue), String(beat), String(pair), String(cut)],
      );
      await event(p, 'fees', {
        lamports: solValue, tokens: paired ? total : null, sig: got.sig,
        note: `${s(toSol(beat, r))} beat / ${s(toSol(pair, r))} pair${cut ? ` / ${s(cut)} platform` : ''}`,
      });

      const owed = B(p.platform_cut) + cut;
      if (!paired && cfg.PLATFORM_WALLET && owed >= 50_000_000n) {
        await chain.transferSol(kp, cfg.PLATFORM_WALLET, Number(owed));
        await db.q('update projects set platform_cut=platform_cut+$2 where id=$1', [p.id, String(-owed)]);
      }
    });
  }
}

// 3. The beat. Market making with the beat bucket, never buy-then-sell churn:
//    support = buy when price sits under its EMA (dip), trim = sell some held
//    tokens when price runs over it (refills the bucket), pulse = a small buy on
//    a timer so a quiet chart still has a heartbeat. Every trade is logged and public.
async function beatTick() {
  for (const p of await db.q("select * from projects where status='live'")) {
    await withProject(p, async () => {
      const paired = isPaired(p);
      const r = await rate(p);
      // Price in SOL per whole coin, for the chart and the strategy alike.
      let price;
      if (paired) price = ((await chain.curveState(p.mint, quoteOf(p))).unitsPerCoin * r) / 1e9;
      else price = await chain.price(p.mint, (await chain.mintInfo(p.mint)).decimals);
      if (!(price > 0)) return;
      pushTick(p.id, price);
      const ema = p.ema == null ? price : p.ema + cfg.EMA_ALPHA * (price - p.ema);
      await db.q('update projects set ema=$2 where id=$1', [p.id, ema]);

      const now = Date.now();
      const cooled = !p.last_trade_at || now - new Date(p.last_trade_at).getTime() > cfg.COOLDOWN_MS;
      const pulseDue = !p.last_pulse_at || now - new Date(p.last_pulse_at).getTime() > cfg.PULSE_EVERY_MS;
      const bucket = B(p.beat_bucket);
      const held = B(p.beat_tokens);
      const kp = vault.open(p.wallet_sealed);
      const minTrade = paired ? fromSol(cfg.MIN_TRADE_LAMPORTS, r) : B(cfg.MIN_TRADE_LAMPORTS);

      if (paired) await ensureSol(p, kp, 6_000_000, 'beat_bucket'); // keep ~0.006 SOL for fees

      const spendable = async (want) => {
        const bal = paired ? B(await chain.tokenBal(p.wallet, p.quote_mint, p.quote_program)) : B(await chain.solBalance(p.wallet));
        const reserve = paired ? B(p.pair_bucket) : B(cfg.GAS_RESERVE_LAMPORTS) + B(p.pair_bucket);
        const free = minus(bal, reserve);
        const cap = B(p.beat_bucket);
        const lim = want < cap ? want : cap;
        return lim < free ? lim : free;
      };
      const trade = (side, amt) => (paired
        ? chain.swapQuote(kp, p.mint, quoteOf(p), side, amt)
        : side === 'buy' ? chain.swap(kp, chain.SOL, p.mint, amt) : chain.swap(kp, p.mint, chain.SOL, amt));
      const buy = async (kind, want) => {
        const amt = await spendable(want);
        if (amt < minTrade || amt <= 0n) return;
        const t = await trade('buy', amt);
        const sets = kind === 'pulse' ? ', last_pulse_at=now()' : '';
        await db.q(
          `update projects set beat_bucket=beat_bucket+$2, beat_tokens=beat_tokens+$3, last_trade_at=now()${sets} where id=$1`,
          [p.id, String(-t.inAmount), String(t.outAmount)],
        );
        await event(p, kind, { lamports: toSol(t.inAmount, r), tokens: t.outAmount, price, sig: t.sig });
      };

      if (cooled && price < ema * (1 - cfg.DIP_PCT)) {
        return buy('support', (bucket * B(Math.round(cfg.SUPPORT_FRACTION * 1000))) / 1000n);
      }
      if (cooled && held > 0n && price > ema * (1 + cfg.RIP_PCT)) {
        const amt = (held * B(Math.round(cfg.TRIM_FRACTION * 1000))) / 1000n;
        if (amt <= 0n) return;
        const t = await trade('sell', amt);
        await db.q('update projects set beat_bucket=beat_bucket+$2, beat_tokens=beat_tokens+$3, last_trade_at=now() where id=$1', [
          p.id, String(t.outAmount), String(-t.inAmount),
        ]);
        return event(p, 'trim', { lamports: toSol(t.outAmount, r), tokens: t.inAmount, price, sig: t.sig });
      }
      if (pulseDue) {
        await db.q('update projects set last_pulse_at=now() where id=$1', [p.id]);
        return buy('pulse', (bucket * B(Math.round(cfg.PULSE_FRACTION * 1000))) / 1000n);
      }
    });
  }
}

// 4. Airdrops: SOL coins buy the creator's chosen pair token with the pot; paired coins
//    already hold it (their fees arrive in it). Either way it goes to holders pro-rata.
//    Holders below MIN_HOLDING_PCT of supply are skipped.
async function dripTick() {
  const slot = slotStart();
  const rows = await db.q("select * from projects where status='live'");
  for (const p of rows) {
    if (doneSlot.get(p.id) === slot) continue;
    if (p.last_drip_at && new Date(p.last_drip_at).getTime() >= slot) { doneSlot.set(p.id, slot); continue; }
    const paired = isPaired(p);
    const r = paired ? await rate(p).catch(() => 0) : 1;
    // Too little in the pot to be worth the fees: it rolls over to the next airdrop.
    if (toSol(p.pair_bucket, r) < B(cfg.MIN_DRIP_LAMPORTS)) { doneSlot.set(p.id, slot); continue; }
    await withProject(p, async () => {
      doneSlot.set(p.id, slot); // marked only once the airdrop really starts; a busy coin is retried next tick
      const kp = vault.open(p.wallet_sealed);
      const coin = await chain.mintInfo(p.mint);
      const pair = await chain.mintInfo(p.pair_mint);
      const minHold = coin.supply ? (coin.supply * B(Math.round(cfg.MIN_HOLDING_PCT * 1e6))) / 1_000_000n : 1n;

      let list = (await chain.holders(p.mint, coin.programId, [p.wallet]))
        .filter((h) => h.amount >= minHold)
        .sort((a, b) => (b.amount > a.amount ? 1 : -1))
        .slice(0, cfg.MAX_DRIP_RECIPIENTS);
      if (!list.length) return;

      // New token accounts cost rent (in SOL); keep that under 30% of the drop by dropping the smallest holders.
      const potSol = toSol(p.pair_bucket, r);
      const missing = await chain.missingAtas(list.map((h) => h.owner), p.pair_mint, pair.programId);
      const rentFor = (l) => B(l.filter((h) => missing.has(h.owner)).length) * B(cfg.ATA_RENT_LAMPORTS);
      while (list.length > 1 && rentFor(list) * 10n > potSol * 3n) list.pop();

      let payout, buySig = null, spentFromPot;
      if (paired) {
        // Pay the rent in SOL by swapping a slice of the pot, then airdrop the rest as is.
        await ensureSol(p, kp, rentFor(list) + 6_000_000n, 'pair_bucket');
        payout = B(p.pair_bucket);
        spentFromPot = payout;
      } else {
        const bucket = B(p.pair_bucket);
        const spend = bucket - rentFor(list);
        if (spend <= 0n) return;
        payout = spend;
        spentFromPot = bucket;
        if (!pair.isSol) {
          const sw = await chain.swap(kp, chain.SOL, p.pair_mint, spend);
          payout = sw.outAmount;
          buySig = sw.sig;
          await event(p, 'pair_buy', { lamports: spend, tokens: sw.outAmount, sig: sw.sig });
        }
      }
      if (payout <= 0n) return;
      await db.q('update projects set pair_bucket=pair_bucket+$2, pair_bought=pair_bought+$3, last_drip_at=now() where id=$1', [
        p.id, String(-spentFromPot), String(payout),
      ]);

      // Include anything left over from an earlier partly failed drop.
      const leftover = minus(B(p.pair_bought), B(p.pair_dripped));
      const pot = payout + leftover;
      const total = list.reduce((a, h) => a + h.amount, 0n);
      const shares = list.map((h) => ({ owner: h.owner, amount: (pot * h.amount) / total })).filter((x) => x.amount > 0n);
      const { sigs, sent, paid } = await chain.airdrop(kp, p.pair_mint, pair, shares);
      await db.q('update projects set pair_dripped=pair_dripped+$2 where id=$1', [p.id, String(sent)]);
      const sentSol = pair.isSol ? sent : paired ? toSol(sent, r) : null;
      await event(p, 'drip', { lamports: sentSol, tokens: pair.isSol ? null : sent, sig: sigs[0] || buySig, note: `${paid} holders` });
      log('drip', p.mint, `${paid} holders`);
    });
  }
}

// Main token ($TIDE): price only, for the homepage chart. No beat, no airdrop.
// Stored as project_id 0. Quietly does nothing until the mint exists on chain.
// Everyone's trades on each coin, for the coin page's trade list (Tide's own show as beat rows).
const lastSeen = new Map();
async function tradesTick() {
  const coins = await db.q("select * from projects where status in ('locking','live')");
  for (const p of coins) {
    try {
      const key = 'trades:' + p.id;
      if (!lastSeen.has(p.id)) { const [r] = await db.q('select v from settings where k=$1', [key]); lastSeen.set(p.id, r ? r.v : null); }
      const { last, trades } = await chain.marketTrades(p.mint, lastSeen.get(p.id), isPaired(p) ? p.quote_mint : null);
      const r = trades.length ? await rate(p) : 1;
      for (const t of trades) {
        if (t.trader === p.wallet) continue; // the beat: already listed
        const lamports = isPaired(p) ? toSol(t.quote, r) : t.quote;
        const price = Number(lamports) / 1e9 / (Number(t.tokens) / 1e6);
        await db.q('insert into events(project_id,kind,lamports,tokens,price,sig,note,at) values($1,$2,$3,$4,$5,$6,$7,$8)',
          [p.id, t.side, String(lamports), String(t.tokens), price, t.sig, t.trader, new Date(t.at * 1000).toISOString()]);
        if (price > 0 && Date.now() / 1000 - t.at < 90) pushTick(p.id, price); // not for back-filled trades
      }
      if (last && last !== lastSeen.get(p.id)) {
        lastSeen.set(p.id, last);
        await db.q('insert into settings(k,v) values($1,$2) on conflict (k) do update set v=excluded.v', [key, last]);
      }
    } catch (e) { log('trades', p.symbol, e.message); }
  }
}

async function mainTick() {
  if (!cfg.MAIN_MINT) return;
  try {
    const price = await chain.price(cfg.MAIN_MINT, 6);
    if (price > 0) pushTick(0, price);
  } catch {}
}

function every(ms, fn) {
  const run = async () => {
    try { await fn(); } catch (e) { log('loop error', e.message); }
    setTimeout(run, ms);
  };
  setTimeout(run, 1000);
}

let leader = false;
// Called right after a launch so the lock goes out without waiting for the loop (leader only).
function kickLock() { if (leader) lockTick().catch(() => {}); }
function start() {
  db.becomeLeader(run);
}
function run() {
  leader = true;
  every(60 * 60_000, pruneTicks);
  every(cfg.LOCK_CHECK_EVERY_MS, lockTick);
  every(cfg.CLAIM_EVERY_MS, claimTick);
  every(cfg.BEAT_TICK_MS, beatTick);
  every(cfg.BEAT_TICK_MS, mainTick);
  every(8000, tradesTick);
  every(Math.min(Math.floor(cfg.DRIP_EVERY_MS / 4), 20_000), dripTick);
  log(`engine started${cfg.DRY_RUN ? ' (DRY_RUN, simulated chain)' : ''}`);
}

module.exports = { start, chain, getTicks, event, nextDropAt, kickLock, lockTick, claimTick, beatTick, dripTick };
