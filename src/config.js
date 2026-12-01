'use strict';

function loadConfig(env = process.env) {
  const num = (v, d) => (v === undefined || v === '' ? d : Number(v));
  const bool = (v, d) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
  const cfg = {
    env: env.NODE_ENV || 'development',
    port: num(env.PORT, 3000),
    databaseUrl: env.DATABASE_URL || 'postgres://treat:treat@localhost:5432/treat',
    dbSsl: bool(env.DATABASE_SSL, false),
    jwtSecret: env.JWT_SECRET || '',
    accessTtlSeconds: num(env.ACCESS_TOKEN_TTL_SECONDS, 15 * 60),
    refreshTtlDays: num(env.REFRESH_TOKEN_TTL_DAYS, 30),
    bcryptRounds: num(env.BCRYPT_ROUNDS, 12),
    appUrl: (env.APP_URL || 'http://localhost:3000').replace(/\/$/, ''),
    requireEmailVerification: bool(env.REQUIRE_EMAIL_VERIFICATION, false),
    maxFailedLogins: num(env.MAX_FAILED_LOGINS, 5),
    lockMinutes: num(env.LOCK_MINUTES, 15),
    rateLimitEnabled: bool(env.RATE_LIMIT_ENABLED, true),
    trustProxy: env.TRUST_PROXY === undefined ? false : (env.TRUST_PROXY === 'true' ? 1 : Number.isNaN(Number(env.TRUST_PROXY)) ? env.TRUST_PROXY : Number(env.TRUST_PROXY)),
    corsOrigin: env.CORS_ORIGIN || '',
    welcomeBonus: num(env.WELCOME_BONUS, 60),
    dailyBonus: num(env.DAILY_BONUS, 10),
    dailyTimezone: env.DAILY_TIMEZONE || 'Asia/Kolkata',
    uploadDir: env.UPLOAD_DIR || require('path').join(process.cwd(), 'uploads'),
    uploadsPerHour: num(env.UPLOADS_PER_HOUR, 30),
    maxUploadBytes: num(env.MAX_UPLOAD_BYTES, 8 * 1024 * 1024),
    smtpUrl: env.SMTP_URL || '',
    mailFrom: env.MAIL_FROM || 'Treat <no-reply@treat.local>',
  };
  if (cfg.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set to a random string of at least 32 characters (try: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'base64url\'))")');
  }
  return cfg;
}

module.exports = { loadConfig };
