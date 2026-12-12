const cfg = require('./config');

let pool;
async function init() {
  if (cfg.DATABASE_URL) {
    const { Pool } = require('pg');
    // Render's internal URL (host like dpg-xxx-a) has no SSL; its external URL needs it.
    const external = /\.render\.com|amazonaws|supabase|neon\.tech/.test(cfg.DATABASE_URL);
    pool = new Pool({ connectionString: cfg.DATABASE_URL, ssl: external ? { rejectUnauthorized: false } : false });
  } else {
    // Coin wallet keys live in the database, so mainnet must never run on a throwaway one.
    if (!cfg.DRY_RUN) throw new Error('DATABASE_URL is required unless DRY_RUN=1');
    // In-memory Postgres for local runs and DRY_RUN.
    const { newDb } = require('pg-mem');
    const { Pool } = newDb().adapters.createPg();
    pool = new Pool();
  }
  await pool.query(`
    create table if not exists projects (
      id serial primary key,
      mint text not null,
      pair_mint text not null,
      pair_decimals int not null default 6,
      wallet text not null unique,
      wallet_sealed text not null,
      name text, symbol text, image text, creator text, uri text,
      status text not null default 'prepared',  -- prepared | locking | live
      created_at timestamptz not null default now(),
      live_at timestamptz,
      fees_in bigint not null default 0,        -- lamports received from pump
      beat_bucket bigint not null default 0,     -- lamports available to the beat
      pair_bucket bigint not null default 0,     -- lamports waiting to buy the pair token
      platform_cut bigint not null default 0,
      beat_tokens numeric not null default 0,    -- coin tokens held by the beat (raw units)
      pair_bought numeric not null default 0,    -- pair tokens bought (raw units)
      pair_dripped numeric not null default 0,
      ema double precision,
      last_trade_at timestamptz,
      last_pulse_at timestamptz,
      last_drip_at timestamptz
    );
    create index if not exists projects_mint on projects(mint);
    create table if not exists events (
      id serial primary key,
      project_id int not null,
      kind text not null,      -- fees | support | trim | pulse | pair_buy | drip | lock
      lamports bigint,
      tokens numeric,
      price double precision,
      sig text,
      note text,
      at timestamptz not null default now()
    );
    create index if not exists events_project on events(project_id, id);
  `);
  // Self-hosted coin images + metadata, used when pump.fun's IPFS upload is unavailable.
  await pool.query(`create table if not exists media (
      id text primary key, mime text not null, image text not null, meta text not null,
      created_at timestamptz not null default now())`);
  await pool.query(`create table if not exists ticks (project_id int not null, at bigint not null, price double precision not null)`);
  await pool.query(`create index if not exists ticks_project_at on ticks(project_id, at)`);
  await pool.query(`create table if not exists settings (k text primary key, v text not null)`);
  // Columns added after the first deploy.
  for (const col of ['creator text', 'uri text', 'quote_mint text', 'quote_program text', 'quote_decimals int', 'pair_symbol text', 'hidden boolean not null default false']) {
    await pool.query(`alter table projects add column if not exists ${col}`);
  }
  // Coins taken off the site (they keep running; only the listings skip them).
  const cfg = require('./config');
  for (const m of cfg.HIDDEN_MINTS) await pool.query('update projects set hidden=true where mint=$1', [m]);
}

const q = (text, params) => pool.query(text, params).then((r) => r.rows);

// Only one engine may run at a time (a redeploy briefly runs two copies).
// A Postgres advisory lock held on its own connection decides the leader.
async function becomeLeader(onLeader) {
  if (!cfg.DATABASE_URL) return onLeader(); // in-memory DB: single process
  const { Client } = require('pg');
  const external = /\.render\.com|amazonaws|supabase|neon\.tech/.test(cfg.DATABASE_URL);
  const tryOnce = async () => {
    const c = new Client({ connectionString: cfg.DATABASE_URL, ssl: external ? { rejectUnauthorized: false } : false });
    try {
      await c.connect();
      const { rows } = await c.query('select pg_try_advisory_lock(7310431) as ok');
      if (rows[0].ok) {
        c.on('error', () => process.exit(1)); // lost the lock connection: restart rather than run blind
        console.log('engine: leader');
        return onLeader();
      }
      await c.end();
    } catch (e) { try { await c.end(); } catch {} console.error('engine: lock check failed', e.message); }
    setTimeout(tryOnce, 10_000);
  };
  tryOnce();
}
module.exports = { init, q, becomeLeader };
