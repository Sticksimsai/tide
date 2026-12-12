// Real Solana adapter: pump.fun fee sharing, Jupiter swaps, holder snapshots, airdrops.
const {
  Connection, PublicKey, VersionedTransaction, TransactionMessage, ComputeBudgetProgram, SystemProgram,
} = require('@solana/web3.js');
const spl = require('@solana/spl-token');
const pump = require('@pump-fun/pump-sdk');
const cfg = require('./config');

const SOL = 'So11111111111111111111111111111111111111112';
const conn = new Connection(cfg.RPC_URL, 'confirmed');
const online = new pump.OnlinePumpSdk(conn);
const bs58 = require('bs58').default || require('bs58');
const { Keypair } = require('@solana/web3.js');
const gasPayer = cfg.GAS_PAYER_SECRET ? Keypair.fromSecretKey(bs58.decode(cfg.GAS_PAYER_SECRET)) : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function send(kp, ixs) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash();
  const msg = new TransactionMessage({
    payerKey: kp.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }),
      ...ixs,
    ],
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign([kp]);
  const sig = await conn.sendTransaction(tx, { maxRetries: 3 });
  const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');
  if (res.value.err) throw new Error(`tx failed ${sig}: ${JSON.stringify(res.value.err)}`);
  return sig;
}

async function solBalance(pubkey) {
  return conn.getBalance(new PublicKey(pubkey));
}

async function mintInfo(mint) {
  if (mint === SOL) return { programId: spl.TOKEN_PROGRAM_ID, decimals: 9, supply: 0n, isSol: true };
  const pk = new PublicKey(mint);
  const acc = await conn.getAccountInfo(pk);
  if (!acc) throw new Error(`mint not found: ${mint}`);
  const m = await spl.getMint(conn, pk, 'confirmed', acc.owner);
  return { programId: acc.owner, decimals: m.decimals, supply: m.supply, isSol: false };
}

// Is 100% of the coin's creator fees locked to our wallet?
async function checkLock(mint, wallet) {
  const pda = pump.feeSharingConfigPda(new PublicKey(mint));
  const acc = await conn.getAccountInfo(pda);
  if (!acc) return { ok: false, reason: 'Fee sharing is not set up on pump.fun yet' };
  const sc = pump.PUMP_SDK.decodeSharingConfig(acc);
  const holders = sc.shareholders.map((s) => ({ address: s.address.toBase58(), bps: s.shareBps }));
  const ours = holders.find((h) => h.address === wallet);
  if (!ours) return { ok: false, reason: 'Our wallet is not a shareholder', holders };
  if (ours.bps !== 10000) return { ok: false, reason: `Our wallet gets ${ours.bps / 100}%, needs 100%`, holders };
  if (!sc.adminRevoked) return { ok: false, reason: 'Split is set but not locked yet', holders };
  return { ok: true, holders };
}

// Pull the coin's accrued creator fees out of pump into our wallet. Returns lamports received.
async function claimFees(mint, kp) {
  const mintPk = new PublicKey(mint);
  const min = await online.getMinimumDistributableFee(mintPk, kp.publicKey);
  if (!min.canDistribute) return { lamports: 0 };
  const before = await conn.getBalance(kp.publicKey);
  // A brand-new coin wallet has no SOL for the fee, so the gas wallet pays until it does.
  const payer = before < 3_000_000 && gasPayer ? gasPayer : kp;
  const { instructions } = await online.buildDistributeCreatorFeesInstructions(mintPk, { payer: payer.publicKey });
  const sig = await send(payer, instructions);
  const tx = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' });
  const after = await conn.getBalance(kp.publicKey);
  const paidHere = payer === kp ? tx?.meta?.fee || 0 : 0;
  return { lamports: after - before + paidHere, sig };
}

async function jup(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.JUP_API_KEY) headers['x-api-key'] = cfg.JUP_API_KEY;
  const r = await fetch(cfg.JUP_BASE + path, { ...opts, headers });
  if (!r.ok) throw new Error(`jupiter ${path.split('?')[0]} ${r.status}: ${await r.text()}`);
  return r.json();
}

async function quote(inputMint, outputMint, amount) {
  return jup(`/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&slippageBps=${cfg.SLIPPAGE_BPS}`);
}

// SOL per whole token, from a small buy quote.
async function price(mint, decimals) {
  const probe = 10_000_000; // 0.01 SOL
  const qt = await quote(SOL, mint, probe);
  return probe / 1e9 / (Number(qt.outAmount) / 10 ** decimals);
}

async function swap(kp, inputMint, outputMint, amount) {
  const quoteResponse = await quote(inputMint, outputMint, String(amount));
  const { swapTransaction } = await jup('/swap', {
    method: 'POST',
    body: JSON.stringify({
      quoteResponse,
      userPublicKey: kp.publicKey.toBase58(),
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 200_000, priorityLevel: 'medium' } },
    }),
  });
  const tx = VersionedTransaction.deserialize(Buffer.from(swapTransaction, 'base64'));
  tx.sign([kp]);
  const sig = await conn.sendTransaction(tx, { maxRetries: 3 });
  const bh = await conn.getLatestBlockhash();
  const res = await conn.confirmTransaction({ signature: sig, ...bh }, 'confirmed');
  if (res.value.err) throw new Error(`swap failed ${sig}`);
  return { sig, inAmount: BigInt(quoteResponse.inAmount), outAmount: BigInt(quoteResponse.outAmount) };
}

async function tokenBalance(owner, mint, programId) {
  const ata = spl.getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(owner), true, programId);
  try {
    const b = await conn.getTokenAccountBalance(ata);
    return BigInt(b.value.amount);
  } catch {
    return 0n;
  }
}

// Wallets holding the coin. PDAs (bonding curve, AMM pools, lockers) are skipped
// because their owners are off-curve, so only real people get drips.
async function holders(mint, programId, exclude = []) {
  const filters = [{ memcmp: { offset: 0, bytes: mint } }];
  if (programId.equals(spl.TOKEN_PROGRAM_ID)) filters.push({ dataSize: 165 });
  const accs = await conn.getProgramAccounts(programId, { filters, dataSlice: { offset: 32, length: 40 } });
  const byOwner = new Map();
  for (const { account } of accs) {
    const owner = new PublicKey(account.data.subarray(0, 32));
    const amount = account.data.readBigUInt64LE(32);
    if (amount === 0n || !PublicKey.isOnCurve(owner.toBytes())) continue;
    const k = owner.toBase58();
    if (exclude.includes(k)) continue;
    byOwner.set(k, (byOwner.get(k) || 0n) + amount);
  }
  return [...byOwner].map(([owner, amount]) => ({ owner, amount }));
}

// Which of these owners have no account for the pair token yet (they cost rent to create).
async function missingAtas(owners, pairMint, programId) {
  if (pairMint === SOL) return new Set();
  const atas = owners.map((o) => spl.getAssociatedTokenAddressSync(new PublicKey(pairMint), new PublicKey(o), true, programId));
  const missing = new Set();
  for (let i = 0; i < atas.length; i += 100) {
    const infos = await conn.getMultipleAccountsInfo(atas.slice(i, i + 100));
    infos.forEach((inf, j) => { if (!inf) missing.add(owners[i + j]); });
  }
  return missing;
}

// Send each recipient their share. A failed chunk is skipped; what was sent is returned.
async function airdrop(kp, pairMint, pair, list) {
  const sigs = [];
  let sent = 0n, paid = 0;
  const per = pair.isSol ? 18 : 6;
  for (let i = 0; i < list.length; i += per) {
    const chunk = list.slice(i, i + per);
    const ixs = [];
    for (const { owner, amount } of chunk) {
      const to = new PublicKey(owner);
      if (pair.isSol) {
        ixs.push(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: to, lamports: amount }));
      } else {
        const mintPk = new PublicKey(pairMint);
        const src = spl.getAssociatedTokenAddressSync(mintPk, kp.publicKey, true, pair.programId);
        const dst = spl.getAssociatedTokenAddressSync(mintPk, to, true, pair.programId);
        ixs.push(spl.createAssociatedTokenAccountIdempotentInstruction(kp.publicKey, dst, to, mintPk, pair.programId));
        ixs.push(spl.createTransferCheckedInstruction(src, mintPk, dst, kp.publicKey, amount, pair.decimals, [], pair.programId));
      }
    }
    try {
      sigs.push(await send(kp, ixs));
      for (const r of chunk) { sent += r.amount; paid += 1; }
    } catch (e) {
      console.error('[drip] chunk failed, will retry next drip:', e.message);
    }
    await sleep(400);
  }
  return { sigs, sent, paid };
}

async function transferSol(kp, to, lamports) {
  return send(kp, [SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: new PublicKey(to), lamports })]);
}

module.exports = {
  gasPayer: gasPayer ? gasPayer.publicKey.toBase58() : null,
  SOL, solBalance, mintInfo, checkLock, claimFees, price, swap, tokenBalance, holders, missingAtas, airdrop, transferSol,
};
