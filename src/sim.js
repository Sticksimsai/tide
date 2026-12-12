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
module.exports = {
  SOL,
  async solBalance(pk) { return pk.startsWith('DemoWa11et') ? 5_000_000_000 : balances.get(pk) ?? 30_000_000; },
  _add(pk, l) { balances.set(pk, (balances.get(pk) ?? 30_000_000) + Number(l)); },
  async mintInfo(mint) {
    return { programId: new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'), decimals: mint === SOL ? 9 : 6, supply: 1_000_000_000_000_000n, isSol: mint === SOL };
  },
  async checkLock(mint) {
    return locked.has(mint) ? { ok: true, holders: [] } : { ok: false, reason: 'Waiting for the fee lock' };
  },
  async uploadMetadata({ name }) {
    if (process.env.SIM_IPFS_FAIL === '1') throw new Error('Image upload failed (404)');
    return 'https://ipfs.io/ipfs/sim-' + name.replace(/\W/g, '');
  },
  async buildLaunch() {
    const mint = Keypair.generate().publicKey.toBase58();
    return { mint, txs: [Buffer.from('sim-create').toString('base64'), Buffer.from('sim-fund').toString('base64')] };
  },
  async submitSigned(txs) { return txs.map(() => sig()); },
  async lockFees(mint) { locked.add(mint); return sig(); },
  async claimFees(_mint, kp) {
    const lamports = Math.floor(5_000_000 + Math.random() * 60_000_000);
    module.exports._add(kp.publicKey.toBase58(), lamports);
    return { lamports, sig: sig() };
  },
  async price(mint) { return s(mint).price; },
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
