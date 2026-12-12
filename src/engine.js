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
      const sig = await chain.lockFees(p.mint, vault.open(p.wallet_sealed));
      log('lock sent', p.mint, sig);
    });
  }
}

// 2. Pull fees from pump and split them: platform cut, then BEAT_BPS / PAIR_BPS.
async function claimTick() {
  for (const p of await db.q("select * from projects where status='live'")) {
    await withProject(p, async () => {
      const kp = vault.open(p.wallet_sealed);
      const { lamports, sig } = await chain.claimFees(p.mint, kp);
      if (!lamports || lamports <= 0) return;
      const total = B(lamports);
      const cut = (total * B(cfg.PLATFORM_FEE_BPS)) / 10000n;
      const rest = total - cut;
      const beat = (rest * B(cfg.BEAT_BPS)) / 10000n;
      const pair = rest - beat;
      await db.q(
        'update projects set fees_in=fees_in+$2, beat_bucket=beat_bucket+$3, pair_bucket=pair_bucket+$4, platform_cut=platform_cut+$5 where id=$1',
        [p.id, String(total), String(beat), String(pair), String(cut)],
      );
      await event(p, 'fees', { lamports: total, sig, note: `${s(beat)} beat / ${s(pair)} pair${cut ? ` / ${s(cut)} platform` : ''}` });

      const owed = B(p.platform_cut) + cut;
      if (cfg.PLATFORM_WALLET && owed >= 50_000_000n) {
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
      const coin = await chain.mintInfo(p.mint);
      const price = await chain.price(p.mint, coin.decimals);
      pushTick(p.id, price);
      const ema = p.ema == null ? price : p.ema + cfg.EMA_ALPHA * (price - p.ema);
      await db.q('update projects set ema=$2 where id=$1', [p.id, ema]);

      const now = Date.now();
      const cooled = !p.last_trade_at || now - new Date(p.last_trade_at).getTime() > cfg.COOLDOWN_MS;
      const pulseDue = !p.last_pulse_at || now - new Date(p.last_pulse_at).getTime() > cfg.PULSE_EVERY_MS;
      const bucket = B(p.beat_bucket);
      const held = B(p.beat_tokens);
      const kp = vault.open(p.wallet_sealed);

      const spendable = async (want) => {
        const bal = B(await chain.solBalance(p.wallet));
        const free = minus(bal, B(cfg.GAS_RESERVE_LAMPORTS) + B(p.pair_bucket));
        return want < free ? want : free;
      };
      const buy = async (kind, want) => {
        const amt = await spendable(want);
        if (amt < B(cfg.MIN_TRADE_LAMPORTS)) return;
        const r = await chain.swap(kp, chain.SOL, p.mint, amt);
        const sets = kind === 'pulse' ? ', last_pulse_at=now()' : '';
        await db.q(
          `update projects set beat_bucket=beat_bucket+$2, beat_tokens=beat_tokens+$3, last_trade_at=now()${sets} where id=$1`,
          [p.id, String(-r.inAmount), String(r.outAmount)],
        );
        await event(p, kind, { lamports: r.inAmount, tokens: r.outAmount, price, sig: r.sig });
      };

      if (cooled && price < ema * (1 - cfg.DIP_PCT)) {
        return buy('support', (bucket * B(Math.round(cfg.SUPPORT_FRACTION * 1000))) / 1000n);
      }
      if (cooled && held > 0n && price > ema * (1 + cfg.RIP_PCT)) {
        const amt = (held * B(Math.round(cfg.TRIM_FRACTION * 1000))) / 1000n;
        if (amt <= 0n) return;
        const r = await chain.swap(kp, p.mint, chain.SOL, amt);
        await db.q('update projects set beat_bucket=beat_bucket+$2, beat_tokens=beat_tokens+$3, last_trade_at=now() where id=$1', [
          p.id, String(r.outAmount), String(-r.inAmount),
        ]);
        return event(p, 'trim', { lamports: r.outAmount, tokens: r.inAmount, price, sig: r.sig });
      }
      if (pulseDue) {
        await db.q('update projects set last_pulse_at=now() where id=$1', [p.id]);
        return buy('pulse', (bucket * B(Math.round(cfg.PULSE_FRACTION * 1000))) / 1000n);
      }
    });
  }
}

// 4. Pair drips: buy the creator's chosen pair token with the pair bucket and
//    send it to holders pro-rata. Holders below MIN_HOLDING_PCT of supply are skipped.
async function dripTick() {
  const slot = slotStart();
  const rows = await db.q("select * from projects where status='live'");
  for (const p of rows) {
    if (doneSlot.get(p.id) === slot) continue;
    if (p.last_drip_at && new Date(p.last_drip_at).getTime() >= slot) { doneSlot.set(p.id, slot); continue; }
    // Too little in the pot to be worth the fees: it rolls over to the next airdrop.
    if (B(p.pair_bucket) < B(cfg.MIN_DRIP_LAMPORTS)) { doneSlot.set(p.id, slot); continue; }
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

      // New token accounts cost rent; keep that under 30% of the drip by dropping the smallest holders.
      const bucket = B(p.pair_bucket);
      const missing = await chain.missingAtas(list.map((h) => h.owner), p.pair_mint, pair.programId);
      const rentFor = (l) => B(l.filter((h) => missing.has(h.owner)).length) * B(cfg.ATA_RENT_LAMPORTS);
      while (list.length > 1 && rentFor(list) * 10n > bucket * 3n) list.pop();
      const spend = bucket - rentFor(list);
      if (spend <= 0n) return;

      let payout = spend;
      let buySig = null;
      if (!pair.isSol) {
        const r = await chain.swap(kp, chain.SOL, p.pair_mint, spend);
        payout = r.outAmount;
        buySig = r.sig;
        await event(p, 'pair_buy', { lamports: spend, tokens: r.outAmount, sig: r.sig });
      }
      await db.q('update projects set pair_bucket=pair_bucket+$2, pair_bought=pair_bought+$3, last_drip_at=now() where id=$1', [
        p.id, String(-bucket), String(payout),
      ]);

      // Include anything left over from an earlier partly failed drip.
      const leftover = minus(B(p.pair_bought), B(p.pair_dripped));
      const pot = payout + leftover;
      const total = list.reduce((a, h) => a + h.amount, 0n);
      const shares = list.map((h) => ({ owner: h.owner, amount: (pot * h.amount) / total })).filter((s) => s.amount > 0n);
      const { sigs, sent, paid } = await chain.airdrop(kp, p.pair_mint, pair, shares);
      await db.q('update projects set pair_dripped=pair_dripped+$2 where id=$1', [p.id, String(sent)]);
      await event(p, 'drip', { lamports: pair.isSol ? sent : null, tokens: pair.isSol ? null : sent, sig: sigs[0] || buySig, note: `${paid} holders` });
      log('drip', p.mint, `${paid} holders`);
    });
  }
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
  every(Math.min(Math.floor(cfg.DRIP_EVERY_MS / 4), 20_000), dripTick);
  log(`engine started${cfg.DRY_RUN ? ' (DRY_RUN, simulated chain)' : ''}`);
}

module.exports = { start, chain, getTicks, event, nextDropAt, kickLock, lockTick, claimTick, beatTick, dripTick };
