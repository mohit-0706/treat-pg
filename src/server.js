'use strict';
require('dotenv').config();
const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const { createUserModule, loadConfig } = require('./index');

async function main() {
  const cfg = loadConfig();
  const treat = createUserModule({ config: cfg });
  if (process.env.AUTO_MIGRATE !== 'false') await treat.migrate();

  const app = express();
  app.set('trust proxy', cfg.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], connectSrc: ["'self'"], imgSrc: ["'self'", 'data:', 'blob:'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      objectSrc: ["'none'"], upgradeInsecureRequests: cfg.env === 'production' ? [] : null, frameAncestors: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"],
    } },
  }));
  if (cfg.corsOrigin) {
    app.use((req, res, next) => {
      res.set({ 'Access-Control-Allow-Origin': cfg.corsOrigin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS', Vary: 'Origin' });
      if (req.method === 'OPTIONS') return res.status(204).end();
      next();
    });
  }
  app.use('/api/v1', treat.router);

  // Serve the web app from ./public (same address as the API, so no CORS needed).
  const pub = path.join(__dirname, '..', 'public');
  if (fs.existsSync(pub)) {
    app.use(express.static(pub, { index: 'index.html', maxAge: '5m' }));
    // Links in emails land on these paths; the app reads the token and finishes the job.
    app.get(['/verify-email', '/reset-password', '/confirm-email'], (_req, res) => res.sendFile(path.join(pub, 'index.html')));
  }

  const server = app.listen(cfg.port, () => console.log(`Treat API listening on :${cfg.port}`));
  const timer = setInterval(() => treat.purgeExpired().catch(e => console.error('purge failed', e.message)), 60 * 60 * 1000);
  timer.unref();

  const stop = () => { clearInterval(timer); server.close(() => treat.close().then(() => process.exit(0))); setTimeout(() => process.exit(1), 10000).unref(); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
