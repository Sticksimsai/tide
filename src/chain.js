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
  // pump lets the split be updated only once, so a set split with no edits left is locked.
  if (!sc.adminRevoked && pump.isSharingConfigEditable({ sharingConfig: sc })) return { ok: false, reason: 'Split is set but not locked yet', holders };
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
        ixs.push(pair.programId.equals(spl.TOKEN_2022_PROGRAM_ID)
          ? await spl.createTransferCheckedWithTransferHookInstruction(conn, src, mintPk, dst, kp.publicKey, amount, pair.decimals, [], 'confirmed', pair.programId)
          : spl.createTransferCheckedInstruction(src, mintPk, dst, kp.publicKey, amount, pair.decimals, [], pair.programId));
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

// ---------- Launchpad ----------
const BN = require('bn.js');

// Upload image + metadata to pump.fun's IPFS endpoint; returns the metadata URI.
async function uploadMetadata({ image, mime, name, symbol, description, twitter, telegram, website }) {
  const fd = new FormData();
  fd.append('file', new Blob([image], { type: mime }), 'image');
  fd.append('name', name);
  fd.append('symbol', symbol);
  fd.append('description', description || '');
  if (twitter) fd.append('twitter', twitter);
  if (telegram) fd.append('telegram', telegram);
  if (website) fd.append('website', website);
  fd.append('showName', 'true');
  const r = await fetch('https://pump.fun/api/ipfs', { method: 'POST', body: fd });
  if (!r.ok) throw new Error(`Image upload failed (${r.status})`);
  const j = await r.json();
  if (!j.metadataUri) throw new Error('Image upload returned no metadata');
  return j.metadataUri;
}

// Two transactions for the creator's wallet to sign:
//  A: create the coin on pump.fun with the coin wallet as creator (+ optional first buy)
//  F: send the coin wallet 0.02 SOL so it can lock the fee split and pay its first claims
// The new mint key signs A here; the creator's wallet adds its signature in the browser.
async function buildLaunch({ user, coinWallet, name, symbol, uri, devBuyLamports, quoteMint, devBuyQuote, buyAfterSwap, mintSecret }) {
  const userPk = new PublicKey(user);
  const coinPk = new PublicKey(coinWallet);
  const mint = mintSecret ? Keypair.fromSecretKey(mintSecret) : Keypair.generate();
  let ixs, prepIxs = [], skipBuySim = !!buyAfterSwap;
  if (quoteMint && quoteMint !== SOL) {
    // Paired coin: the curve is quoted in the pair token; the first buy is paid in it.
    const q = await online.resolveQuoteMint(new PublicKey(quoteMint));
    ixs = [await pump.PUMP_SDK.createV2Instruction({
      mint: mint.publicKey, name, symbol, uri, creator: coinPk, user: userPk, mayhemMode: false,
      quoteMint: q.mint, quoteTokenProgram: q.quoteTokenProgram, pumpQuote: q.pumpQuote ? q.pumpQuote.accounts : undefined,
    })];
    if (devBuyQuote && BigInt(devBuyQuote) > 0n) {
      const T22 = spl.TOKEN_2022_PROGRAM_ID;
      ixs.push(spl.createAssociatedTokenAccountIdempotentInstruction(userPk, spl.getAssociatedTokenAddressSync(mint.publicKey, userPk, true, T22), userPk, mint.publicKey, T22));
      // A token-quoted buy pays a buyback slice into pump's recipient's account for this pair token,
      // which may not exist yet (that was the 6010). Create it, and the buyer's, in the small tx
      // that goes first, since the launch tx itself has no room left.
      const BUYBACK = new PublicKey('5YxQFdt3Tr9zJLvkFccqXVUwhdTWJQc1fFg2YPbxvxeD');
      const qtp = q.quoteTokenProgram;
      const bbAta = spl.getAssociatedTokenAddressSync(q.mint, BUYBACK, true, qtp);
      const userQ = spl.getAssociatedTokenAddressSync(q.mint, userPk, true, qtp);
      const [bbInfo, uqInfo] = await conn.getMultipleAccountsInfo([bbAta, userQ]);
      if (!bbInfo) { prepIxs.push(spl.createAssociatedTokenAccountIdempotentInstruction(userPk, bbAta, BUYBACK, q.mint, qtp)); skipBuySim = true; }
      if (!uqInfo) prepIxs.push(spl.createAssociatedTokenAccountIdempotentInstruction(userPk, userQ, userPk, q.mint, qtp));
      ixs.push(await pump.PUMP_SDK.getBuyExactQuoteInV3InstructionRaw({
        user: userPk, mint: mint.publicKey, spendableQuoteIn: new BN(String(devBuyQuote)), minTokensOut: new BN(1),
        tokenProgram: T22, quoteMint: q.mint, quoteTokenProgram: q.quoteTokenProgram,
      }));
    }
  } else if (devBuyLamports > 0) {
    const [global, feeConfig] = await Promise.all([online.fetchGlobal(), online.fetchFeeConfig()]);
    const solAmount = new BN(String(devBuyLamports));
    const amount = pump.getBuyTokenAmountFromSolAmount({
      global, feeConfig, mintSupply: null, bondingCurve: null, amount: solAmount, quoteMint: spl.NATIVE_MINT,
    });
    ixs = await pump.PUMP_SDK.createV2AndBuyInstructions({
      global, mint: mint.publicKey, name, symbol, uri, creator: coinPk, user: userPk,
      amount, solAmount: solAmount.muln(105).divn(100), mayhemMode: false, // 5% slippage room
    });
  } else {
    ixs = [await pump.PUMP_SDK.createV2Instruction({ mint: mint.publicKey, name, symbol, uri, creator: coinPk, user: userPk, mayhemMode: false })];
  }
  const { blockhash } = await conn.getLatestBlockhash();
  const a = new VersionedTransaction(new TransactionMessage({ payerKey: userPk, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message());
  a.sign([mint]);
  const f = new VersionedTransaction(new TransactionMessage({
    payerKey: userPk, recentBlockhash: blockhash,
    instructions: [...prepIxs, SystemProgram.transfer({ fromPubkey: userPk, toPubkey: coinPk, lamports: 20_000_000 })],
  }).compileToV0Message());
  const size = a.serialize().length;
  if (size > 1232) throw new Error('Name, ticker or links are too long to fit in one transaction');
  // Dry-run the launch on mainnet before the wallet ever opens. If the first buy is paid with
  // tokens the same approval swaps for first, they are not there yet: dry-run the create alone.
  let simTx = a;
  if (skipBuySim) {
    simTx = new VersionedTransaction(new TransactionMessage({ payerKey: userPk, recentBlockhash: blockhash, instructions: [ixs[0]] }).compileToV0Message());
    simTx.sign([mint]);
  }
  const sim = await conn.simulateTransaction(simTx, { sigVerify: false, replaceRecentBlockhash: true });
  if (sim.value.err) {
    const logs = (sim.value.logs || []).slice(-8).join(' | ');
    console.error('[launch sim]', JSON.stringify(sim.value.err), logs);
    if (/Account is frozen/i.test(logs)) throw new Error('Your pair-token account is frozen by its issuer, so it cannot pay the first buy. Pick None for the first buy.');
    if (/insufficient|InsufficientFunds|InvalidAccountForFee|AccountNotFound|0x1\b/i.test(JSON.stringify(sim.value.err) + logs)) {
      throw new Error(quoteMint && quoteMint !== SOL && devBuyQuote ? 'Not enough SOL, or not enough of the pair token for your first buy' : 'Not enough SOL in your wallet for this launch');
    }
    throw new Error('Launch check failed on-chain: ' + JSON.stringify(sim.value.err));
  }
  console.log('[launch sim] ok,', sim.value.unitsConsumed, 'CU,', size, 'bytes,', skipBuySim ? 'create only' : 'with buy', prepIxs.length ? `(+${prepIxs.length} setup)` : '');
  // Setup tx first (accounts + coin wallet gas), then the launch.
  return { mint: mint.publicKey.toBase58(), txs: [f, a].map((t) => Buffer.from(t.serialize()).toString('base64')) };
}

// Send the creator-signed launch transactions in order.
async function submitSigned(txsB64, expect) {
  const sigs = [];
  const all = txsB64.map((b) => VersionedTransaction.deserialize(Buffer.from(b, 'base64')));
  if (!all.some((x) => x.message.staticAccountKeys.some((k) => k.toBase58() === expect.mint))) throw new Error('That is not the launch Tide prepared');
  for (const b of txsB64) {
    const tx = VersionedTransaction.deserialize(Buffer.from(b, 'base64'));
    if (tx.message.staticAccountKeys[0].toBase58() !== expect.user) throw new Error('Signed by a different wallet');
    // Sent straight to the network without a dry run: the RPC node's dry run can lag a few seconds
    // behind and wrongly reject a fresh transaction ("Blockhash not found"), or miss the step before it.
    const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 5 });
    const bh = await conn.getLatestBlockhash();
    let err = null;
    try { const res = await conn.confirmTransaction({ signature: sig, ...bh }, 'confirmed'); err = res.value.err; }
    catch (e) { err = e.message; }
    if (err) {
      let logs = '';
      try { const r = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }); logs = ((r && r.meta && r.meta.logMessages) || []).filter((l) => /Error|failed|frozen|insufficient/i.test(l)).slice(-3).join(' | '); } catch (_) {}
      console.error('[submit] step', sigs.length + 1, 'failed', sig, JSON.stringify(err), logs);
      const done = sigs.length ? ` The first ${sigs.length} step${sigs.length > 1 ? 's' : ''} went through, so press Launch again to finish.` : ' Nothing was spent beyond network fees. Press Launch again.';
      throw new Error(`Launch step ${sigs.length + 1} of ${txsB64.length} did not go through.${done} ${logs.slice(0, 160)}`);
    }
    sigs.push(sig);
  }
  return sigs;
}

// Lock 100% of creator fees to the coin wallet. pump lets a split be set only once.
async function lockFees(mint, kp, quote) {
  const mintPk = new PublicKey(mint);
  const shared = pump.feeSharingConfigPda(mintPk);
  const exists = await conn.getAccountInfo(shared);
  const paired = quote && quote.mint !== SOL;
  const qm = paired ? new PublicKey(quote.mint) : spl.NATIVE_MINT;
  const qp = paired ? new PublicKey(quote.program) : spl.TOKEN_PROGRAM_ID;
  const shares = { authority: kp.publicKey, mint: mintPk, currentShareholders: [kp.publicKey], newShareholders: [{ address: kp.publicKey, shareBps: 10000 }], bondingCurveComplete: false };
  const base = [];
  // A paired coin's split pays pending fees out through each shareholder's pair-token account,
  // so the coin wallet needs one before the split can be set (InvalidAccountData otherwise).
  // It also pays out through the creator vaults' pair-token accounts, so open those too.
  const ata = (owner) => spl.createAssociatedTokenAccountIdempotentInstruction(kp.publicKey, spl.getAssociatedTokenAddressSync(qm, owner, true, qp), owner, qm, qp);
  const pre = paired ? [ata(kp.publicKey), ata(pump.creatorVaultPda(shared)), ata(pump.creatorVaultPda(kp.publicKey))] : [];
  if (!exists) base.push(await pump.PUMP_SDK.createFeeSharingConfig({ creator: kp.publicKey, mint: mintPk, pool: null }));
  base.push(paired
    ? await pump.PUMP_SDK.updateFeeSharesV2({ ...shares, quoteMint: qm, quoteTokenProgram: qp })
    : await pump.PUMP_SDK.updateFeeShares(shares));
  const sweep = (creator) => pump.PUMP_SDK.sweepCreatorFeeInstruction({ payer: kp.publicKey, mint: mintPk, creator, quoteMint: qm, quoteTokenProgram: qp });
  // The first buy can leave creator fees on the curve, which must be swept first. Fall back without sweeps.
  try {
    const withSweeps = exists ? [await sweep(shared), ...base] : [await sweep(kp.publicKey), base[0], await sweep(shared), base[1]];
    return await send(kp, [...pre, ...withSweeps]);
  } catch (e) {
    console.error('[lock] with sweeps failed, retrying plain:', e.message, (e.logs || (e.getLogs ? [] : [])).slice(-6).join(' | '));
    return send(kp, [...pre, ...base]);
  }
}

module.exports.uploadMetadata = uploadMetadata;
module.exports.buildLaunch = buildLaunch;
module.exports.submitSigned = submitSigned;
module.exports.lockFees = lockFees;

// Tokens pump.fun accepts as a coin's quote (pair) right now.
let quoteCache = null;
async function supportedQuotes() {
  if (quoteCache && Date.now() - quoteCache.at < 10 * 60_000) return quoteCache.list;
  const list = (await online.fetchSupportedQuoteMints()).map((q) => ({ mint: q.mint.toBase58(), source: q.source }));
  quoteCache = { at: Date.now(), list };
  return list;
}
async function resolveQuote(mint) {
  const r = await online.resolveQuoteMint(new PublicKey(mint));
  return { mint: r.mint.toBase58(), source: r.source, decimals: r.decimals, quoteTokenProgram: r.quoteTokenProgram.toBase58(), pumpCoin: !!r.pumpQuote, depth: r.pumpQuote ? r.pumpQuote.depth : 0 };
}
module.exports.supportedQuotes = supportedQuotes;
module.exports.resolveQuote = resolveQuote;

// ---------- Metadata on Arweave (keyless: ArDrive Turbo free tier for small files) ----------
// One permanent uploader wallet (key held encrypted in our DB) uses its free allowance.
// Images are shrunk to fit; nothing is uploaded once the allowance is used up.
async function shrinkImage(buf) {
  const sharp = require('sharp');
  for (const [size, q] of [[512, 82], [512, 70], [400, 70], [320, 65], [256, 60]]) {
    const out = await sharp(buf, { animated: false }).resize(size, size, { fit: 'cover' }).webp({ quality: q }).toBuffer();
    if (out.length <= 90 * 1024) return out;
  }
  throw new Error('Image could not be made small enough');
}
async function uploadArweave({ image, signerSecret, meta }) {
  const { TurboFactory } = require('@ardrive/turbo-sdk');
  const turbo = TurboFactory.authenticated({ privateKey: bs58.encode(signerSecret), token: 'solana' });
  const img = await shrinkImage(image);
  const json = (imgUrl) => Buffer.from(JSON.stringify({ ...meta, image: imgUrl }));
  const need = img.length + json('https://arweave.net/' + 'x'.repeat(43)).length;
  const { bytesRemaining } = await turbo.getFreeStatus();
  if (bytesRemaining !== null && bytesRemaining < need) throw new Error('Arweave free allowance used up');
  const tag = (v) => ({ tags: [{ name: 'Content-Type', value: v }, { name: 'App-Name', value: 'Tide' }] });
  const a = await turbo.upload({ data: img, dataItemOpts: tag('image/webp') });
  const imageUrl = 'https://arweave.net/' + a.id;
  const b = await turbo.upload({ data: json(imageUrl), dataItemOpts: tag('application/json') });
  const uri = 'https://arweave.net/' + b.id;
  // arweave.net can take a little while to serve a fresh upload. pump.fun reads the details the moment
  // the coin is created and marks it "Offchain" if they 404, so wait until both resolve there.
  const ready = await waitServed([imageUrl, uri], 8_000);
  console.log('[arweave]', ready ? 'served' : 'not served yet', uri);
  return { uri, imageUrl };
}
async function waitServed(urls, maxMs) {
  const end = Date.now() + maxMs;
  const left = new Set(urls);
  while (left.size && Date.now() < end) {
    for (const u of [...left]) {
      try { const r = await fetch(u, { method: 'GET', headers: { range: 'bytes=0-0' } }); if (r.ok || r.status === 206) left.delete(u); } catch (_) {}
    }
    if (left.size) await new Promise((r) => setTimeout(r, 2500));
  }
  return left.size === 0;
}
// Everyone's buys and sells of a coin since `until` (a signature), oldest first. Read from each
// transaction's balance changes, so it covers the curve and the pool after graduation.
async function marketTrades(mint, until, quoteMint) {
  const list = await conn.getSignaturesForAddress(new PublicKey(mint), { until: until || undefined, limit: until ? 60 : 25 });
  const sigs = list.filter((s) => !s.err).map((s) => s.signature).reverse();
  const out = { last: list.length ? list[0].signature : until, trades: [] };
  if (!sigs.length) return out;
  // Asked for directly, since the client library rejects the newer transaction version (1).
  const resp = await fetch(cfg.RPC_URL, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(sigs.map((s, i) => ({ jsonrpc: '2.0', id: i, method: 'getTransaction', params: [s, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }] }))) });
  const body = await resp.json();
  if (!Array.isArray(body)) throw new Error('trade lookup failed: ' + JSON.stringify(body).slice(0, 150));
  const txs = sigs.map((_, i) => { const r = body.find((b) => b.id === i); return r && r.result; });
  if (txs.some((x) => !x)) { const bad = body.find((b) => b.error); if (bad) throw new Error('trade lookup failed: ' + JSON.stringify(bad.error).slice(0, 150)); }
  const paired = quoteMint && quoteMint !== SOL;
  const qMint = paired ? quoteMint : SOL;
  txs.forEach((tx, n) => {
    try {
      if (!tx || !tx.meta || tx.meta.err) return;
      const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === 'string' ? k : String(k.pubkey)));
      const delta = (m) => {
        const d = new Map();
        for (const b of tx.meta.postTokenBalances || []) if (b.mint === m && b.owner) d.set(b.owner, (d.get(b.owner) || 0n) + BigInt(b.uiTokenAmount.amount));
        for (const b of tx.meta.preTokenBalances || []) if (b.mint === m && b.owner) d.set(b.owner, (d.get(b.owner) || 0n) - BigInt(b.uiTokenAmount.amount));
        return d;
      };
      const abs = (x) => (x < 0n ? -x : x);
      const d = delta(mint);
      // The curve or pool is a program-owned address; traders are ordinary wallets.
      let venue = null;
      for (const [o, v] of d) if (v !== 0n && !PublicKey.isOnCurve(new PublicKey(o).toBytes()) && (!venue || abs(v) > abs(d.get(venue)))) venue = o;
      if (!venue) return;
      const others = [...d].filter(([o, v]) => o !== venue && v !== 0n);
      if (!others.length) return;
      const vd = d.get(venue);
      let side, tokens, trader;
      const gained = others.filter(([, v]) => v > 0n), lost = others.filter(([, v]) => v < 0n);
      if (vd < 0n || (!lost.length && gained.length)) { // tokens left the venue (or the launch tx's first buy)
        side = 'buy'; tokens = gained.reduce((a, [, v]) => a + v, 0n); trader = gained.sort((a, b) => (b[1] > a[1] ? 1 : -1))[0];
      } else { side = 'sell'; tokens = abs(vd); trader = lost.sort((a, b) => (a[1] > b[1] ? 1 : -1))[0]; }
      if (!trader || tokens <= 0n) return;
      const qd = delta(qMint).get(venue);
      let quote = qd ? abs(qd) : 0n;
      if (!quote && !paired) { const i = keys.indexOf(venue); if (i >= 0) quote = abs(BigInt(tx.meta.postBalances[i]) - BigInt(tx.meta.preBalances[i])); }
      if (quote <= 0n) return;
      out.trades.push({ sig: sigs[n], at: tx.blockTime || Math.floor(Date.now() / 1000), side, trader: trader[0], tokens, quote });
    } catch (_) {}
  });
  return out;
}
module.exports.marketTrades = marketTrades;
module.exports.uploadArweave = uploadArweave;
module.exports.shrinkImage = shrinkImage;

// ---------- Paired coins (curve quoted in the pair token) ----------
const T22 = spl.TOKEN_2022_PROGRAM_ID;
async function tokenBal(owner, mint, program) {
  if (mint === SOL) return BigInt(await conn.getBalance(new PublicKey(owner)));
  return tokenBalance(owner, mint, new PublicKey(program));
}
// Pull creator fees (paid in the quote token) into the coin wallet. Returns quote base units received.
async function claimFeesQuote(mint, kp, quote, accounted) {
  const qm = new PublicKey(quote.mint), qp = new PublicKey(quote.program);
  const mintPk = new PublicKey(mint);
  let sig;
  // Fees wait in two places: pump's creator vault, and on the curve itself until swept.
  const { vault, curve, complete } = await quoteFeesWaiting(mintPk, qm);
  const retryPool = complete && Date.now() - (lastPoolTry.get(mint) || 0) > 10 * 60_000; // pool fees can't be read cheaply
  if (vault > 0n || curve > 0n || retryPool) {
    if (retryPool) lastPoolTry.set(mint, Date.now());
    try {
      const { instructions } = await online.buildDistributeCreatorFeesInstructions(mintPk, { quoteMint: qm, quoteTokenProgram: qp, payer: kp.publicKey });
      sig = await send(kp, instructions);
    } catch (e) { if (vault > 0n || curve > 0n) console.error('[claim]', mint, e.message, (e.logs || []).slice(-4).join(' | ')); }
  }
  // Count whatever the wallet holds beyond what is already in its buckets: that also picks up
  // fees pump paid out during the fee lock, or that anyone else's distribute call sent over.
  const bal = await tokenBalance(kp.publicKey.toBase58(), quote.mint, qp);
  const amount = bal - BigInt(accounted || 0);
  return { amount: amount > 0n ? amount : 0n, sig };
}
const lastPoolTry = new Map();
async function quoteFeesWaiting(mintPk, qm) {
  const [v, bc] = await Promise.all([
    online.getCreatorVaultQuoteBalances(pump.feeSharingConfigPda(mintPk), [qm]).catch(() => []),
    online.fetchBondingCurve(mintPk).catch(() => null),
  ]);
  const here = v.find((x) => x.mint.equals(qm));
  return { vault: here ? BigInt(here.total.toString()) : 0n, curve: bc && bc.creatorFee ? BigInt(bc.creatorFee.toString()) : 0n, complete: !!(bc && bc.complete) };
}
// Price in quote base units per whole coin, and whether the curve has graduated.
async function curveState(mint, quote) {
  const bc = await online.fetchBondingCurve(mint);
  const vq = BigInt(bc.virtualQuoteReserves.toString()), vt = BigInt(bc.virtualTokenReserves.toString());
  return { complete: bc.complete, unitsPerCoin: Number(vq) / (Number(vt) / 1e6) };
}
// Trade the coin against its quote token: on the curve while live, through Jupiter after graduation.
async function swapQuote(kp, mint, quote, side, amount) {
  const qm = new PublicKey(quote.mint), qp = new PublicKey(quote.program), mintPk = new PublicKey(mint);
  const { complete } = await curveState(mint, quote);
  if (complete) {
    return side === 'buy' ? swap(kp, quote.mint, mint, amount) : swap(kp, mint, quote.mint, amount);
  }
  const owner = kp.publicKey.toBase58();
  const qBefore = await tokenBalance(owner, quote.mint, qp), cBefore = await tokenBalance(owner, mint, T22);
  let ixs;
  if (side === 'buy') {
    const st = await online.fetchBuyState(mintPk, kp.publicKey, T22, qm);
    ixs = await pump.PUMP_SDK.buyExactQuoteInV3Instructions({
      bondingCurve: st.bondingCurve, associatedUserAccountInfo: st.associatedUserAccountInfo, mint: mintPk, user: kp.publicKey,
      amount: new BN(1), quoteAmount: new BN(String(amount)), slippage: 3, tokenProgram: T22, quoteTokenProgram: qp,
    });
  } else {
    const st = await online.fetchSellState(mintPk, kp.publicKey, T22, qm);
    ixs = await pump.PUMP_SDK.sellV3Instructions({
      bondingCurve: st.bondingCurve, mint: mintPk, user: kp.publicKey, amount: new BN(String(amount)), quoteAmount: new BN(0),
      slippage: 3, tokenProgram: T22, quoteTokenProgram: qp,
    });
  }
  const sig = await send(kp, ixs);
  const qAfter = await tokenBalance(owner, quote.mint, qp), cAfter = await tokenBalance(owner, mint, T22);
  return side === 'buy'
    ? { sig, inAmount: qBefore - qAfter, outAmount: cAfter - cBefore }
    : { sig, inAmount: cBefore - cAfter, outAmount: qAfter - qBefore };
}
// Lamports per base unit of a token (for showing everything in SOL). Cached 5 minutes.
const rateCache = new Map();
async function lamportsPerUnit(mint, decimals) {
  if (mint === SOL) return 1;
  const hit = rateCache.get(mint);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.r;
  const probe = 10n ** BigInt(Math.max(0, decimals - 1)); // 0.1 of a token
  const qt = await quote(mint, SOL, String(probe));
  const r = Number(qt.outAmount) / Number(probe);
  rateCache.set(mint, { at: Date.now(), r });
  return r;
}
module.exports.claimFeesQuote = claimFeesQuote;
module.exports.curveState = curveState;
module.exports.swapQuote = swapQuote;
module.exports.lamportsPerUnit = lamportsPerUnit;
module.exports.tokenBal = tokenBal;

// Creator fees still sitting in pump.fun for a coin, and pump's payout minimum (SOL coins).
async function pendingFees(mint, quote) {
  const mintPk = new PublicKey(mint);
  if (quote && quote.mint !== SOL) {
    const w = await quoteFeesWaiting(mintPk, new PublicKey(quote.mint));
    return { pending: w.vault + w.curve, minimum: null, unit: 'quote' };
  }
  const m = await online.getMinimumDistributableFee(mintPk);
  return { pending: BigInt(m.distributableFees.toString()), minimum: BigInt(m.minimumRequired.toString()), unit: 'sol' };
}
module.exports.pendingFees = pendingFees;

// A Jupiter swap for the creator's own wallet to sign (used to get the pair token for a paired first buy).
async function buildUserSwap(user, inputMint, outputMint, amount) {
  const quoteResponse = await quote(inputMint, outputMint, String(amount));
  const { swapTransaction } = await jup('/swap', {
    method: 'POST',
    body: JSON.stringify({
      quoteResponse, userPublicKey: user, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 300_000, priorityLevel: 'medium' } },
    }),
  });
  return { tx: swapTransaction, minOut: BigInt(quoteResponse.otherAmountThreshold) };
}
module.exports.buildUserSwap = buildUserSwap;
