'use strict';

const toSelf = (r) => ({
  id: r.id, email: r.email, handle: r.handle, name: r.name, bio: r.bio, color: r.color,
  role: r.role, status: r.status, emailVerified: !!r.email_verified_at, ghostMode: r.ghost_mode,
  createdAt: r.created_at,
});
const toPublic = (r) => ({ id: r.id, handle: r.handle, name: r.name, bio: r.bio, color: r.color, createdAt: r.created_at });
const toBrief = (r) => ({ id: r.id, handle: r.handle, name: r.name, color: r.color });
const toAdmin = (r) => ({
  id: r.id, email: r.email, handle: r.handle, name: r.name, role: r.role, status: r.status,
  suspendedReason: r.suspended_reason, emailVerified: !!r.email_verified_at,
  lastLoginAt: r.last_login_at, createdAt: r.created_at, deletedAt: r.deleted_at,
});

// SQL fragment: how the signed-in user ($1) relates to user alias `u`, via a LEFT JOINed friendship `f`.
const RELATION_SQL = `case
  when f.id is null then 'none'
  when f.status = 'accepted' then 'friend'
  when f.requester_id = $1 then 'request_sent'
  else 'request_received' end`;
const PAIR_JOIN = `left join friendships f
  on least(f.requester_id, f.addressee_id) = least(u.id, $1::uuid)
 and greatest(f.requester_id, f.addressee_id) = greatest(u.id, $1::uuid)`;
const NOT_BLOCKED = `not exists (select 1 from blocks b
  where (b.blocker_id = $1 and b.blocked_id = u.id) or (b.blocker_id = u.id and b.blocked_id = $1))`;

module.exports = { toSelf, toPublic, toBrief, toAdmin, RELATION_SQL, PAIR_JOIN, NOT_BLOCKED };
