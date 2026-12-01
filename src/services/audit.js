'use strict';

// Records security-relevant events. `db` may be a pool or a transaction client.
async function log(db, { actorId = null, action, targetId = null, ip = null, meta = {} }) {
  await db.query('insert into audit_log(actor_id, action, target_id, ip, meta) values ($1,$2,$3,$4,$5)',
    [actorId, action, targetId, ip, JSON.stringify(meta)]);
}

module.exports = { log };
