'use strict';
const { AppError } = require('../errors');

const notFound = (_req, _res, next) => next(new AppError(404, 'not_found', 'Route not found'));

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'invalid_json', message: 'Request body is not valid JSON' } });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: { code: 'too_large', message: 'Request body is too large' } });
  console.error('[treat] unexpected error:', err);
  res.status(500).json({ error: { code: 'server_error', message: 'Something went wrong' } });
};

module.exports = { notFound, errorHandler };
