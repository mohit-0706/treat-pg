'use strict';
// Photo uploads. The browser sends one image as the raw request body. We re-encode it (this drops location and camera
// data, fixes rotation and caps the size), store it, and hand back an id.
// Storage is a small adapter ({ put, stream, remove }). The disk adapter below is fine for one server;
// to use S3/R2 later, write another adapter with the same three methods and pass it as `storage`.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { E, AppError } = require('../errors');

const ID = /^[a-f0-9]{32}$/;

function diskStorage(dir) {
  const file = (id) => path.join(dir, id.slice(0, 2), id + '.jpg');
  return {
    async put(id, buf) { const f = file(id); await fs.promises.mkdir(path.dirname(f), { recursive: true }); await fs.promises.writeFile(f, buf); },
    stream(id) { return fs.createReadStream(file(id)); },
    async remove(id) { await fs.promises.rm(file(id), { force: true }); },
  };
}

function createMediaService({ pool, cfg, storage }) {
  storage = storage || diskStorage(cfg.uploadDir);
  let sharp = null;
  try { sharp = require('sharp'); } catch { /* handled in upload() */ }

  return {
    isId: (v) => ID.test(String(v)),

    async upload(user, buf) {
      if (!sharp) throw new AppError(501, 'uploads_unavailable', 'Photo uploads are not set up on this server (npm install sharp).');
      if (!Buffer.isBuffer(buf) || !buf.length) throw E.badRequest('no_image', 'Send an image as the request body');
      const recent = await pool.query("select count(*)::int n from media where owner_id = $1 and created_at > now() - interval '1 hour'", [user.id]);
      if (recent.rows[0].n >= cfg.uploadsPerHour) throw new AppError(429, 'rate_limited', 'You have uploaded a lot of photos. Try again in a while.');
      let out, info;
      try {
        // Decoding proves it really is an image. rotate() applies EXIF orientation; metadata is not kept by default.
        const r = await sharp(buf, { limitInputPixels: 50e6 }).rotate().resize(1440, 1440, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toBuffer({ resolveWithObject: true });
        out = r.data; info = r.info;
      } catch { throw E.badRequest('bad_image', 'That file is not a valid image (use JPEG, PNG, WebP or GIF)'); }
      const id = crypto.randomBytes(16).toString('hex');
      await storage.put(id, out);
      try {
        await pool.query('insert into media (id, owner_id, mime, bytes, width, height) values ($1,$2,$3,$4,$5,$6)', [id, user.id, 'image/jpeg', out.length, info.width, info.height]);
      } catch (e) { await storage.remove(id).catch(() => {}); throw e; }
      return { id, url: '/media/' + id, width: info.width, height: info.height };
    },

    // Returns a readable stream, or null when there is no such photo.
    async open(id) {
      if (!ID.test(id)) return null;
      const r = await pool.query('select bytes from media where id = $1', [id]);
      if (!r.rowCount) return null;
      return { stream: storage.stream(id), bytes: r.rows[0].bytes };
    },

    async remove(id) {
      await pool.query('delete from media where id = $1', [id]);
      await storage.remove(id).catch(() => {});
    },

    // Photos that were uploaded but never attached to a post.
    async purgeOrphans() {
      const r = await pool.query("delete from media m where m.created_at < now() - interval '1 day' and not exists (select 1 from posts p where p.media_id = m.id) returning m.id");
      await Promise.all(r.rows.map((x) => storage.remove(x.id).catch(() => {})));
      return r.rowCount;
    },
  };
}

module.exports = { createMediaService, diskStorage };
