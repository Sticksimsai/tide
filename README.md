# Tide

Fees come in, half goes back out. Like a tide. A coin locks 100% of its creator fees to its own Tide wallet. Each claim is split:

- **50% to the beat.** It makes a market on the coin. **Support** buys when the price is 4% under its moving average. **Trim** sells 20% of held tokens when the price is 8% over it, which refills the bucket. **Pulse** makes a small buy every minute on a quiet chart. The beat never buys and sells back to back to fake volume.
- **50% to the pair.** The creator picks a pair token (SOL, USDC, anything with a Jupiter route). Every 15 minutes this half buys that token and sends it to holders in proportion to their balances.

Every trade, drip and fee claim is stored and shown on the coin's page with its transaction.

## Pages

- `/`: live dashboard for the featured coin (`FEATURED_MINT`, or the coin with the most fees). It shows big stats, a candle chart with ▲ support, • pulse, ▼ trim and ◆ drip markers, beat volume bars, a trade tape and a next-drip countdown.
- `/coins`: grid of every live coin with a mini candle chart, plus search and sort.
- `/coin/<mint>`: the same dashboard for one coin.
- `/use`: add a coin. `/how`: explainer.

Price candles come from the beat's own price checks, so a chart fills in from the moment a coin goes live. They're kept in memory and start fresh after a restart.

## Flow

1. The creator launches on pump.fun, then enters the coin mint and pair mint on `/use`. Tide makes a new wallet for that coin. The key is stored AES-256-GCM encrypted with `MASTER_KEY`.
2. On pump.fun, the creator sets fee sharing to that wallet at 100% and locks it (admin revoked).
3. The lock watcher reads the coin's `sharing_config` PDA (pump fees program). When the share is 100% and locked, the coin goes live. If several people register the same mint, only the wallet that was actually locked goes live.
4. The claimer calls the permissionless `distribute_creator_fees` through `@pump-fun/pump-sdk` (sweep + distribute) every minute. It measures the SOL received and splits it into `beat_bucket` and `pair_bucket`.
5. The beat and drip loops spend only from their own bucket. `GAS_RESERVE_LAMPORTS` always stays in the wallet.

Drips skip any holder whose owner is off-curve (the bonding curve, AMM pools, lockers), the coin's own wallet, and holders under 0.05% of supply. They go to at most 150 holders, largest first. Creating new token accounts costs rent, so it's capped at 30% of a drip by dropping the smallest holders. If part of a drip fails, the leftover tokens are added to the next one.

## Run

```
npm install
npm run demo              # simulated chain + in-memory DB, http://localhost:3000
```

For production, set `DATABASE_URL`, `MASTER_KEY` (`openssl rand -hex 32`) and `RPC_URL`, then run `npm start`. `render.yaml` sets up a web service and Postgres. Every tunable is an env var; see `src/config.js`.

## Files

- `src/engine.js`: lock watcher, fee claim and 50/50 split, beat strategy, pair drips
- `src/chain.js`: Solana, pump.fun fee sharing, Jupiter swaps, holder snapshot, airdrops
- `src/sim.js`: drop-in fake chain for `DRY_RUN=1`
- `src/server.js`: API and static pages in `public/`

## Gas wallet

A new coin wallet has 0 SOL, so it can't pay for its first fee claim. Set `GAS_PAYER_SECRET` to the base58 key of a small wallet (0.05 SOL covers a lot of claims). It pays claim fees only while a coin wallet holds under 0.003 SOL.

## Before mainnet

- Test the claim path on one real coin with a small fee balance. The pump SDK's distribute instructions change with program upgrades.
- Back up `MASTER_KEY`. Without it the coin wallets can't be recovered.
- A coin's wallet holds its beat tokens and its unspent buckets. Decide what happens to them if a coin dies, for example sweeping them into a final drip.
