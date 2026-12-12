// All tunables come from env so they can be changed on Render without a deploy.
const num = (k, d) => (process.env[k] !== undefined ? Number(process.env[k]) : d);

module.exports = {
  PORT: num('PORT', 3000),
  DRY_RUN: process.env.DRY_RUN === '1', // simulated chain, no real transactions
  DATABASE_URL: process.env.DATABASE_URL || '',
  RPC_URL: process.env.RPC_URL || 'https://api.mainnet-beta.solana.com', // use a Helius URL in production
  JUP_BASE: process.env.JUP_BASE || 'https://lite-api.jup.ag/swap/v1',
  JUP_API_KEY: process.env.JUP_API_KEY || '',
  GAS_PAYER_SECRET: process.env.GAS_PAYER_SECRET || '', // base58 key of a small SOL wallet that pays claim fees for empty coin wallets
  MASTER_KEY: process.env.MASTER_KEY || '', // 64 hex chars, encrypts project wallet keys
  MAIN_MINT: process.env.MAIN_MINT || '44UJSKZMPFE221ejFb5CDP8CW8hjLPzHyB4PpwKQpump', // $TIDE, the launchpad's own token
  MAIN_CA_PUBLIC: process.env.MAIN_CA_PUBLIC !== '0', // show/copy the $TIDE address in the header (set to 0 to hide)
  HIDDEN_MINTS: (process.env.HIDDEN_MINTS || 'EXQb6BJbfu5ryaLrnJf3SZJ8t1CSPqWZMBEx3kAbvxmC').split(',').map((s) => s.trim()).filter(Boolean), // coins not listed on the site
  METADATA: process.env.METADATA || 'self', // 'self' = hosted by Tide (instant); 'arweave' = permanent but slow to appear
  FEATURED_MINT: process.env.FEATURED_MINT || '', // coin shown on the home dashboard (default: most fees)
  PUBLIC_URL: process.env.PUBLIC_URL || '', // e.g. https://launchontide.fun (defaults to the request host)
  SITE_NAME: process.env.SITE_NAME || 'Tide',

  // The split. Must add to 10000.
  BEAT_BPS: num('BEAT_BPS', 5000),
  PAIR_BPS: num('PAIR_BPS', 5000),
  PLATFORM_FEE_BPS: num('PLATFORM_FEE_BPS', 0), // taken off the top before the split
  PLATFORM_WALLET: process.env.PLATFORM_WALLET || '',

  // Every project keeps this much SOL back for tx fees and ATA rent.
  GAS_RESERVE_LAMPORTS: num('GAS_RESERVE_LAMPORTS', 20_000_000), // 0.02 SOL

  // Loops
  CLAIM_EVERY_MS: num('CLAIM_EVERY_MS', 60_000),
  LOCK_CHECK_EVERY_MS: num('LOCK_CHECK_EVERY_MS', 30_000),
  BEAT_TICK_MS: num('BEAT_TICK_MS', 5_000),
  DRIP_EVERY_MS: num('DRIP_EVERY_MS', 15 * 60_000),

  // Beat strategy (adaptive market making, not self-churn)
  EMA_ALPHA: num('EMA_ALPHA', 0.05), // smoothing of the reference price
  DIP_PCT: num('DIP_PCT', 0.04), // buy when price is 4% under the EMA
  RIP_PCT: num('RIP_PCT', 0.08), // trim when price is 8% over the EMA
  SUPPORT_FRACTION: num('SUPPORT_FRACTION', 0.15), // share of beat bucket per support buy
  TRIM_FRACTION: num('TRIM_FRACTION', 0.2), // share of held tokens per trim sell
  PULSE_EVERY_MS: num('PULSE_EVERY_MS', 60_000), // quiet-market heartbeat buy
  PULSE_FRACTION: num('PULSE_FRACTION', 0.03),
  MIN_TRADE_LAMPORTS: num('MIN_TRADE_LAMPORTS', 5_000_000), // 0.005 SOL
  COOLDOWN_MS: num('COOLDOWN_MS', 20_000), // min gap between support/trim trades
  SLIPPAGE_BPS: num('SLIPPAGE_BPS', 300),

  // Pair drips
  MIN_DRIP_LAMPORTS: num('MIN_DRIP_LAMPORTS', 50_000_000), // 0.05 SOL before a drip runs
  MAX_DRIP_RECIPIENTS: num('MAX_DRIP_RECIPIENTS', 150),
  MIN_HOLDING_PCT: num('MIN_HOLDING_PCT', 0.0005), // 0.05% of supply to qualify
  ATA_RENT_LAMPORTS: 2_039_280,
};
