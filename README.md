# Tide

Fees come in, half goes back out. Like a tide. A coin locks 100% of its creator fees to its own Tide wallet. Each claim is split:

- **50% to the beat.** It makes a market on the coin. **Support** buys when the price is 4% under its moving average. **Trim** sells 20% of held tokens when the price is 8% over it, which refills the bucket. **Pulse** makes a small buy every minute on a quiet chart. The beat never buys and sells back to back to fake volume.
- **50% to the pair.** The creator picks a pair token (SOL, USDC, anything with a Jupiter route). On one shared clock (:00, :15, :30 and :45) this half buys that token for every coin at once and airdrops it to holders in proportion to their balances. A pot below `MIN_DRIP_LAMPORTS` (0.05 SOL) rolls over to the next drop.

Every trade, drip and fee claim is stored and shown on the coin's page with its transaction.

## Pages

- `/`: platform dashboard for every coin. It shows creator fees in, volume by Tide, SOL airdropped, the airdrop pot building up for the next drop and a shared countdown, plus an activity chart and an all-coin trade tape.
- `/coins`: grid of every live coin with a mini candle chart, plus search and sort.
- `/coin/<mint>`: the same dashboard for one coin.
- `/launch`: launch a coin. `/how`: explainer.

Price candles come from the beat's own price checks, so a chart fills in from the moment a coin goes live. They're kept in memory and start fresh after a restart.

## Launch flow

1. On `/launch` the creator connects a wallet and fills in the image, name, ticker, links, the pair token for holders and an optional first buy (0.1, 0.5 or 1 SOL).
2. The server uploads the image and metadata to pump.fun's IPFS and makes a new coin wallet, whose key is stored encrypted with `MASTER_KEY`. It then builds two transactions:
   - **Launch:** `create_v2` on pump.fun with the coin wallet as the coin's creator, plus the first buy. The new mint key signs here.
   - **Fund:** 0.02 SOL from the creator to the coin wallet, so it can pay for the lock and its first fee claims.
3. The creator approves both in one wallet popup, and the server sends them.
4. The coin wallet then sends the lock: it creates the coin's fee-sharing config and sets 100% of creator fees to itself. pump.fun lets that split be set only once, so it's locked for good. The coin goes live as soon as the lock is seen on-chain.
5. Every minute, fees are pulled in through the permissionless `distribute_creator_fees` and split 50/50 into the beat and the pair.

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
