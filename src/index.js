'use strict';
// Entry point for embedding in an existing Express app:
//   const { createUserModule } = require('./treat-users');
//   const treat = createUserModule({ pool, config });   // pool is optional
//   await treat.migrate();
//   app.use('/api/v1', treat.router);
const { loadConfig } = require('./config');
const { createPool } = require('./db');
const { createMailer } = require('./mailer');
const { migrate } = require('../db/migrate');
const { createAuthService } = require('./services/auth');
const { createUsersService } = require('./services/users');
const { createFriendsService } = require('./services/friends');
const { createAdminService } = require('./services/admin');
const { createEvents } = require('./services/events');
const { createWalletService } = require('./services/wallet');
const { createTreatsService } = require('./services/treats');
const { createChatService } = require('./services/chat');
const { createMediaService } = require('./services/media');
const { createNotificationsService } = require('./services/notifications');
const { createPostsService } = require('./services/posts');
const { buildRouter } = require('./routes');

function createUserModule({ pool, config, mailer, storage } = {}) {
  // Defaults come from environment variables; anything you pass in `config` (camelCase keys, e.g. jwtSecret) wins.
  const base = loadConfig({ ...process.env, JWT_SECRET: (config && config.jwtSecret) || process.env.JWT_SECRET });
  const cfg = { ...base, ...(config || {}) };
  const ownPool = !pool;
  pool = pool || createPool(cfg);
  mailer = mailer || createMailer(cfg);
  const auth = createAuthService({ pool, cfg, mailer });
  const users = createUsersService({ pool });
  const events = createEvents({ pool, cfg });
  const notifications = createNotificationsService({ pool, events });
  const friends = createFriendsService({ pool, events, notifications });
  const wallet = createWalletService({ pool, cfg });
  const treats = createTreatsService({ pool, events, notifications });
  const chat = createChatService({ pool, events });
  const admin = createAdminService({ pool });
  const media = createMediaService({ pool, cfg, storage });
  const posts = createPostsService({ pool, notifications, media });
  const router = buildRouter({ pool, cfg, auth, users, friends, admin, events, wallet, treats, chat, notifications, posts, media });

  return {
    router, pool, cfg,
    services: { auth, users, friends, admin, wallet, treats, chat, events, notifications, posts, media },
    migrate: (log) => migrate(pool, undefined, log),
    // Delete expired tokens and old revoked sessions. Call it hourly.
    async purgeExpired() {
      await pool.query("delete from user_tokens where expires_at < now() - interval '1 day' or used_at < now() - interval '7 days'");
      await pool.query("delete from refresh_tokens where expires_at < now() or revoked_at < now() - interval '7 days'");
      await media.purgeOrphans();
      await pool.query("delete from notifications where created_at < now() - interval '90 days'");
    },
    async close() { await events.close(); if (ownPool) await pool.end(); },
  };
}

module.exports = { createUserModule, loadConfig };
