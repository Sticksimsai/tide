// DRY_RUN chain: same interface as chain.js, no network. Prices random-walk,
// fees trickle in, and every new project locks its split after ~10 seconds.
const { PublicKey, Keypair } = require('@solana/web3.js');
const SOL = 'So11111111111111111111111111111111111111112';
const state = new Map();
const locked = new Set();
const rnd = () => Math.random().toString(36).slice(2, 10);
const sig = () => 'sim' + rnd() + rnd();

function s(mint) {
  if (!state.has(mint)) {
    state.set(mint, {
      price: 0.0000002 + Math.random() * 0.000003,
      born: Date.now(),
      holders: Array.from({ length: 40 }, () => ({
        owner: Keypair.generate().publicKey.toBase58(),
        amount: BigInt(Math.floor(Math.random() ** 3 * 2e13)),
      })),
    });
  }
  const st = state.get(mint);
  st.price *= 1 + (Math.random() - 0.5) * 0.03 + (Math.random() < 0.03 ? (Math.random() - 0.5) * 0.14 : 0); // drift + rare jumps
  return st;
}

const balances = new Map();
// Paired-coin simulation: USDC and xStock-style mints (Xs...) count as pump.fun quotes.
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const toks = new Map(); // owner:mint -> base units
const tk = (o, m) => toks.get(o + ':' + m) || 0n;
const addTk = (o, m, v) => toks.set(o + ':' + m, tk(o, m) + BigInt(v));
const lpu = (m) => (m === USDC ? 1e9 / 150 / 1e6 : 1e9 / 1200 / 1e8 * 3); // lamports per base unit
module.exports = {
  SOL,
  async solBalance(pk) { return pk.startsWith('DemoWa11et') ? 5_000_000_000 : balances.get(pk) ?? 30_000_000; },
  _add(pk, l) { balances.set(pk, (balances.get(pk) ?? 30_000_000) + Number(l)); },
  async mintInfo(mint) {
    return { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'), decimals: mint === SOL ? 9 : mint.startsWith('Xs') ? 8 : 6, supply: 1_000_000_000_000_000n, isSol: mint === SOL };
  },
  async checkLock(mint) {
    return locked.has(mint) ? { ok: true, holders: [] } : { ok: false, reason: 'Waiting for the fee lock' };
  },
  async uploadMetadata({ name }) {
    if (process.env.SIM_IPFS_FAIL === '1') throw new Error('Image upload failed (404)');
    return 'https://ipfs.io/ipfs/sim-' + name.replace(/\W/g, '');
  },
  async buildLaunch({ mintSecret } = {}) {
    const mint = (mintSecret ? Keypair.fromSecretKey(mintSecret) : Keypair.generate()).publicKey.toBase58();
    return { mint, txs: [Buffer.from('sim-create').toString('base64'), Buffer.from('sim-fund').toString('base64')] };
  },
  async pendingFees() { return { pending: BigInt(Math.floor(Math.random() * 20_000_000)), minimum: 1_000_000n, unit: 'sol' }; },
  async buildUserSwap() { return { tx: Buffer.from('sim-swap').toString('base64'), minOut: 14_000_000n }; },
  async supportedQuotes() { return [{ mint: SOL, source: 'sol' }, { mint: USDC, source: 'global' }]; },
  async resolveQuote(mint) {
    if (mint !== USDC && !mint.startsWith('Xs')) throw new Error('not a quote mint');
    return { mint, source: 'quoteControl', decimals: mint === USDC ? 6 : 8, quoteTokenProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', pumpCoin: false, depth: 0 };
  },
  async lamportsPerUnit(mint) { return mint === SOL ? 1 : lpu(mint); },
  async claimFeesQuote(_mint, kp, quote) {
    const lamports = 5_000_000 + Math.random() * 60_000_000;
    const amount = BigInt(Math.floor(lamports / lpu(quote.mint)));
    addTk(kp.publicKey.toBase58(), quote.mint, amount);
    return { amount, sig: sig() };
  },
  async curveState(mint, quote) { return { complete: false, unitsPerCoin: (s(mint).price * 1e9) / lpu(quote.mint) }; },
  async swapQuote(kp, mint, quote, side, amount) {
    const st = s(mint), unitsPerCoin = (st.price * 1e9) / lpu(quote.mint), o = kp.publicKey.toBase58();
    if (side === 'buy') {
      const out = BigInt(Math.floor((Number(amount) / unitsPerCoin) * 1e6));
      addTk(o, quote.mint, -BigInt(amount)); st.price *= 1.01;
      return { sig: sig(), inAmount: BigInt(amount), outAmount: out };
    }
    const out = BigInt(Math.floor((Number(amount) / 1e6) * unitsPerCoin));
    addTk(o, quote.mint, out); st.price *= 0.99;
    return { sig: sig(), inAmount: BigInt(amount), outAmount: out };
  },
  async tokenBal(owner, mint) {
    if (owner.startsWith('DemoWa11et')) return 0n; return mint === SOL ? BigInt(await module.exports.solBalance(owner)) : tk(owner, mint); },
  async uploadArweave({ meta }) {
    if (process.env.SIM_ARWEAVE_FAIL === '1') throw new Error('Arweave free allowance used up');
    const id = 'sim' + rnd() + rnd();
    return { uri: 'https://arweave.net/' + id, imageUrl: 'https://arweave.net/' + id + 'img' };
  },
  async submitSigned(txs) { return txs.map(() => sig()); },
  async lockFees(mint) { locked.add(mint); return sig(); },
  async claimFees(_mint, kp) {
    const lamports = Math.floor(5_000_000 + Math.random() * 60_000_000);
    module.exports._add(kp.publicKey.toBase58(), lamports);
    return { lamports, sig: sig() };
  },
  async price(mint) { return s(mint).price; },
  async marketTrades(mint, until) { // demo: an occasional random trader
    if (Math.random() > 0.35) return { last: until, trades: [] };
    const side = Math.random() > 0.45 ? 'buy' : 'sell', sol = 0.02 + Math.random() * 0.6, sg = sig();
    return { last: sg, trades: [{ sig: sg, at: Math.floor(Date.now() / 1000), side, trader: Keypair.generate().publicKey.toBase58(), tokens: BigInt(Math.floor(sol / s(mint).price * 1e6)), quote: BigInt(Math.floor(sol * 1e9)) }] };
  },
  async swap(kp, inMint, outMint, amount) {
    const isBuy = inMint === SOL;
    const mint = isBuy ? outMint : inMint;
    const st = s(mint); const p = st.price;
    st.price *= isBuy ? 1 + Math.min(0.03, Number(amount) / 1e9 * 0.4) : 1 - Math.min(0.03, Number(out) / 1e9 * 0.4); // our trades move the curve
    const out = isBuy ? BigInt(Math.floor((Number(amount) / 1e9 / p) * 1e6)) : BigInt(Math.floor((Number(amount) / 1e6) * p * 1e9));
    module.exports._add(kp.publicKey.toBase58(), isBuy ? -Number(amount) : Number(out));
    return { sig: sig(), inAmount: BigInt(amount), outAmount: out };
  },
  async tokenBalance() { return 0n; },
  async holders(mint, _p, exclude = []) { return s(mint).holders.filter((h) => !exclude.includes(h.owner)); },
  async missingAtas(owners, pairMint) { return pairMint === SOL ? new Set() : new Set(owners.filter((_, i) => i % 3 === 0)); },
  async airdrop(_kp, _m, _p, list) { return { sigs: list.length ? [sig()] : [], sent: list.reduce((a, x) => a + x.amount, 0n), paid: list.length }; },
  async transferSol() { return sig(); },
};
