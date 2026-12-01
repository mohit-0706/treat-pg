'use strict';
// Usage: node scripts/make-admin.js you@example.com
require('dotenv').config();
const { createPool } = require('../src/db');
const { loadConfig } = require('../src/config');

(async () => {
  const email = (process.argv[2] || '').toLowerCase();
  if (!email) { console.error('Usage: node scripts/make-admin.js <email>'); process.exit(1); }
  const pool = createPool(loadConfig());
  const r = await pool.query("update users set role = 'admin' where lower(email) = $1 and status = 'active' returning handle", [email]);
  console.log(r.rowCount ? `@${r.rows[0].handle} is now an admin` : 'No active user with that email');
  await pool.end();
})().catch(e => { console.error(e.message); process.exit(1); });
