'use strict';
const { z } = require('zod');
const { E } = require('./errors');

const RESERVED = new Set(['admin', 'administrator', 'root', 'support', 'treat', 'treatapp', 'api', 'me', 'system', 'help', 'staff', 'moderator', 'null', 'undefined', 'deleted']);
const COMMON = new Set(['password', 'password1', '12345678', '123456789', 'qwertyuiop', 'iloveyou', 'letmein123', 'treat1234', 'welcome1']);

const email = z.string().trim().toLowerCase().max(254).email('Enter a valid email address');
const handle = z.string().trim().regex(/^[A-Za-z0-9_]{3,20}$/, 'Use 3 to 20 letters, numbers or underscores')
  .refine(h => !RESERVED.has(h.toLowerCase()), 'That username is reserved');
const name = z.string().trim().min(1, 'Enter your name').max(40);
const password = z.string().min(8, 'Use at least 8 characters')
  .refine(p => Buffer.byteLength(p, 'utf8') <= 72, 'Use at most 72 bytes')
  .refine(p => !COMMON.has(p.toLowerCase()), 'That password is too common');
const color = z.number().int().min(0).max(7);

const schemas = {
  register: z.object({ email, password, name, handle, color: color.optional() }).strict(),
  login: z.object({ identifier: z.string().trim().min(1).max(254), password: z.string().min(1).max(200) }).strict(),
  refresh: z.object({ refreshToken: z.string().min(10).max(200) }).strict(),
  token: z.object({ token: z.string().min(10).max(200) }).strict(),
  forgot: z.object({ email }).strict(),
  reset: z.object({ token: z.string().min(10).max(200), password }).strict(),
  changePassword: z.object({ currentPassword: z.string().min(1).max(200), newPassword: password }).strict(),
  updateMe: z.object({
    name: name.optional(), handle: handle.optional(), bio: z.string().trim().max(160).optional(),
    color: color.optional(), ghostMode: z.boolean().optional(),
  }).strict().refine(o => Object.keys(o).length > 0, 'Nothing to update'),
  changeEmail: z.object({ newEmail: email, password: z.string().min(1).max(200) }).strict(),
  deleteMe: z.object({ password: z.string().min(1).max(200) }).strict(),
  friendRequest: z.object({ handle: z.string().trim().min(1).max(20) }).strict(),
  sendMessage: z.object({ body: z.string().trim().min(1, 'Write a message').max(1000) }).strict(),
  sendTreat: z.object({
    to: z.string().trim().min(1).max(40), treat: z.string().regex(/^[a-z0-9_]{2,30}$/), note: z.string().trim().max(80).optional(),
  }).strict(),
  createPost: z.object({ body: z.string().trim().max(500).optional(), mediaId: z.string().regex(/^[a-f0-9]{32}$/).optional() }).strict()
    .refine(o => (o.body && o.body.length) || o.mediaId, 'Write something or add a photo'),
  comment: z.object({ body: z.string().trim().min(1, 'Write a comment').max(300) }).strict(),
  suspend: z.object({ reason: z.string().trim().min(1).max(200) }).strict(),
  role: z.object({ role: z.enum(['user', 'admin']) }).strict(),
};

function parse(schema, data) {
  const r = schema.safeParse(data === undefined ? {} : data);
  if (r.success) return r.data;
  const details = {};
  for (const i of r.error.issues) details[i.path.join('.') || '_'] = i.message;
  throw E.validation(details);
}
const uuid = z.string().uuid();
const isUuid = (v) => uuid.safeParse(v).success;

module.exports = { schemas, parse, isUuid };
