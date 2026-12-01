'use strict';
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const randomToken = () => crypto.randomBytes(32).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function signAccess(cfg, userId, sessionId) {
  return jwt.sign({ sub: userId, sid: sessionId }, cfg.jwtSecret, { algorithm: 'HS256', expiresIn: cfg.accessTtlSeconds, issuer: 'treat' });
}
function verifyAccess(cfg, token) {
  return jwt.verify(token, cfg.jwtSecret, { algorithms: ['HS256'], issuer: 'treat' });
}

module.exports = { randomToken, sha256, signAccess, verifyAccess };
