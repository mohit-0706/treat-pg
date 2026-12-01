'use strict';
// Applies db/migrations/*.sql in order, each once, inside a transaction.
const fs = require('fs');
const path = require('path');

async function migrate(pool, dir = path.join(__dirname, 'migrations'), log = console.log) {
  const client = await pool.connect();
  try {
    await client.query('select pg_advisory_lock(727274)'); // two processes must not migrate at once
    await client.query(`create table if not exists schema_migrations (
      name text primary key, applied_at timestamptz not null default now())`);
    const done = new Set((await client.query('select name from schema_migrations')).rows.map(r => r.name));
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
    const applied = [];
    for (const f of files) {
      if (done.has(f)) continue;
      log(`migrating ${f}`);
      try {
        await client.query('begin');
        await client.query(fs.readFileSync(path.join(dir, f), 'utf8'));
        await client.query('insert into schema_migrations(name) values ($1)', [f]);
        await client.query('commit');
        applied.push(f);
      } catch (e) {
        await client.query('rollback');
        e.message = `Migration ${f} failed: ${e.message}`;
        throw e;
      }
    }
    return applied;
  } finally {
    await client.query('select pg_advisory_unlock(727274)').catch(() => {});
    client.release();
  }
}

module.exports = { migrate };

if (require.main === module) {
  require('dotenv').config();
  const { createPool } = require('../src/db');
  const { loadConfig } = require('../src/config');
  const pool = createPool(loadConfig());
  migrate(pool).then(a => { console.log(a.length ? 'done' : 'already up to date'); return pool.end(); })
    .catch(e => { console.error(e.message); process.exit(1); });
}
