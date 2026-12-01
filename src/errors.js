'use strict';

class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
const E = {
  badRequest: (code, msg, d) => new AppError(400, code, msg, d),
  unauthorized: (msg = 'Sign in required', code = 'unauthorized') => new AppError(401, code, msg),
  forbidden: (code, msg) => new AppError(403, code, msg),
  notFound: (msg = 'Not found') => new AppError(404, 'not_found', msg),
  conflict: (code, msg) => new AppError(409, code, msg),
  validation: (details) => new AppError(422, 'validation_error', 'Some fields are not valid', details),
  locked: (msg) => new AppError(429, 'account_locked', msg),
};

module.exports = { AppError, E };
