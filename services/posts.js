'use strict';
// Posts (text and/or one photo), likes, comments, the home feed and your own activity log.
// A post is visible to its author and the author's friends. Blocking hides posts in both directions.
const { tx } = require('../db');
const { E } = require('../errors');
const { toBrief } = require('./shape');

const VISIBLE = `(p.user_id = $1 or (
  exists (select 1 from friendships f where f.status = 'accepted'
     and least(f.requester_id, f.addressee_id) = least($1::uuid, p.user_id) and greatest(f.requester_id, f.addressee_id) = greatest($1::uuid, p.user_id))
  and not exists (select 1 from blocks b where (b.blocker_id = $1 and b.blocked_id = p.user_id) or (b.blocker_id = p.user_id and b.blocked_id = $1))))`;

const SELECT = `select p.id, p.body, p.media_id, p.created_at, u.id as uid, u.handle, u.name, u.color, m.width, m.height,
    (select count(*)::int from post_likes l where l.post_id = p.id) as likes,
    exists (select 1 from post_likes l where l.post_id = p.id and l.user_id = $1) as liked,
    (select count(*)::int from post_comments c where c.post_id = p.id) as comments
  from posts p join users u on u.id = p.user_id and u.status = 'active' left join media m on m.id = p.media_id`;

const postOut = (r) => ({
  id: r.id, author: toBrief({ id: r.uid, handle: r.handle, name: r.name, color: r.color }), body: r.body,
  imageUrl: r.media_id ? '/media/' + r.media_id : null, width: r.width || null, height: r.height || null,
  createdAt: r.created_at, likes: r.likes, liked: r.liked, comments: r.comments,
});
const commentOut = (r) => ({ id: r.id, postId: r.post_id, body: r.body, createdAt: r.created_at, author: toBrief({ id: r.uid, handle: r.handle, name: r.name, color: r.color }) });

function createPostsService({ pool, notifications, media }) {
  async function getVisible(db, me, postId) {
    const r = await db.query(`${SELECT} where p.id = $2 and ${VISIBLE}`, [me, postId]);
    if (!r.rowCount) throw E.notFound('Post not found');
    return r.rows[0];
  }

  return {
    async create(me, { body, mediaId }) {
      return tx(pool, async (c) => {
        if (mediaId) {
          const m = await c.query('select 1 from media where id = $1 and owner_id = $2 and not exists (select 1 from posts where media_id = $1) for update', [mediaId, me.id]);
          if (!m.rowCount) throw E.badRequest('bad_media', 'That photo is not available. Upload it again.');
        }
        const lim = await c.query("select count(*)::int n from posts where user_id = $1 and created_at > now() - interval '1 hour'", [me.id]);
        if (lim.rows[0].n >= 30) throw E.badRequest('too_many_posts', 'You are posting very fast. Try again in a while.');
        const ins = await c.query('insert into posts (user_id, body, media_id) values ($1,$2,$3) returning id', [me.id, body || '', mediaId || null]);
        return postOut(await getVisible(c, me.id, ins.rows[0].id));
      });
    },

    async feed(me, { before, limit }) {
      const vals = [me, limit + 1];
      const w = before ? (vals.push(before), 'and p.id < $3') : '';
      const r = await pool.query(`${SELECT} where ${VISIBLE} ${w} order by p.id desc limit $2`, vals);
      const more = r.rows.length > limit, rows = r.rows.slice(0, limit);
      return { posts: rows.map(postOut), nextBefore: more ? rows[rows.length - 1].id : null };
    },

    async byUser(me, userId, { before, limit }) {
      const vals = [me, limit + 1, userId];
      const w = before ? (vals.push(before), 'and p.id < $4') : '';
      const r = await pool.query(`${SELECT} where p.user_id = $3 and ${VISIBLE} ${w} order by p.id desc limit $2`, vals);
      const more = r.rows.length > limit, rows = r.rows.slice(0, limit);
      return { posts: rows.map(postOut), nextBefore: more ? rows[rows.length - 1].id : null };
    },

    async get(me, id) { return postOut(await getVisible(pool, me, id)); },

    async remove(me, id) {
      const r = await pool.query('delete from posts where id = $1 and user_id = $2 returning media_id', [id, me.id]);
      if (!r.rowCount) throw E.notFound('Post not found');
      if (r.rows[0].media_id) await media.remove(r.rows[0].media_id);
    },

    async like(me, id) {
      return tx(pool, async (c) => {
        const p = await getVisible(c, me.id, id);
        const ins = await c.query('insert into post_likes (post_id, user_id) values ($1,$2) on conflict do nothing', [id, me.id]);
        if (ins.rowCount) await notifications.create(c, { userId: p.uid, type: 'post_like', actorId: me.id, postId: id });
        const n = await c.query('select count(*)::int n from post_likes where post_id = $1', [id]);
        return { liked: true, likes: n.rows[0].n };
      });
    },
    async unlike(me, id) {
      return tx(pool, async (c) => {
        const p = await getVisible(c, me.id, id);
        await c.query('delete from post_likes where post_id = $1 and user_id = $2', [id, me.id]);
        await notifications.retract(c, { userId: p.uid, type: 'post_like', actorId: me.id, postId: id });
        const n = await c.query('select count(*)::int n from post_likes where post_id = $1', [id]);
        return { liked: false, likes: n.rows[0].n };
      });
    },

    async comments(me, id, { limit }) {
      await getVisible(pool, me, id);
      const r = await pool.query(
        `select * from (select c.id, c.post_id, c.body, c.created_at, u.id as uid, u.handle, u.name, u.color
                          from post_comments c join users u on u.id = c.user_id and u.status = 'active'
                         where c.post_id = $1 order by c.id desc limit $2) x order by id asc`, [id, limit]);
      return { comments: r.rows.map(commentOut) };
    },
    async addComment(me, id, body) {
      return tx(pool, async (c) => {
        const p = await getVisible(c, me.id, id);
        const lim = await c.query("select count(*)::int n from post_comments where user_id = $1 and created_at > now() - interval '1 minute'", [me.id]);
        if (lim.rows[0].n >= 10) throw E.badRequest('too_many_comments', 'You are commenting very fast. Slow down a little.');
        const ins = await c.query('insert into post_comments (post_id, user_id, body) values ($1,$2,$3) returning id, post_id, body, created_at', [id, me.id, body]);
        await notifications.create(c, { userId: p.uid, type: 'post_comment', actorId: me.id, postId: id, data: { text: body.slice(0, 80) } });
        const cm = { ...ins.rows[0], uid: me.id, handle: me.handle, name: me.name, color: me.color };
        const n = await c.query('select count(*)::int n from post_comments where post_id = $1', [id]);
        return { comment: commentOut(cm), comments: n.rows[0].n };
      });
    },
    // The comment's author or the post's author can delete a comment.
    async removeComment(me, postId, commentId) {
      const r = await pool.query(
        `delete from post_comments c using posts p where c.id = $1 and c.post_id = $2 and p.id = c.post_id and (c.user_id = $3 or p.user_id = $3) returning c.id`, [commentId, postId, me.id]);
      if (!r.rowCount) throw E.notFound('Comment not found');
    },

    // Your own history, newest first: posts, treats, new friends, likes and comments you made.
    async activity(me, { before, limit }) {
      const vals = [me, limit + 1];
      const w = before ? (vals.push(before), 'where at < $3::timestamptz') : '';
      const r = await pool.query(
        `select * from (
           select 'post' as kind, p.created_at as at, p.id as ref, null::uuid as uid, null as handle, null as name, null::int as color,
                  null as emoji, null as label, p.body as text, (p.media_id is not null) as photo
             from posts p where p.user_id = $1
           union all
           select case when t.sender_id = $1 then 'treat_sent' else 'treat_received' end, t.created_at, t.id, o.id, o.handle, o.name, o.color,
                  tt.emoji, tt.name, t.note, false
             from treats t join treat_types tt on tt.id = t.treat_type
             join users o on o.id = case when t.sender_id = $1 then t.recipient_id else t.sender_id end
            where $1 in (t.sender_id, t.recipient_id)
           union all
           select 'friend', f.responded_at, f.id, o.id, o.handle, o.name, o.color, null, null, null, false
             from friendships f join users o on o.id = case when f.requester_id = $1 then f.addressee_id else f.requester_id end and o.status = 'active'
            where f.status = 'accepted' and $1 in (f.requester_id, f.addressee_id)
           union all
           select 'like', l.created_at, l.post_id, o.id, o.handle, o.name, o.color, null, null, left(p.body, 80), (p.media_id is not null)
             from post_likes l join posts p on p.id = l.post_id join users o on o.id = p.user_id and o.status = 'active' where l.user_id = $1
           union all
           select 'comment', c.created_at, c.post_id, o.id, o.handle, o.name, o.color, null, null, c.body, false
             from post_comments c join posts p on p.id = c.post_id join users o on o.id = p.user_id and o.status = 'active' where c.user_id = $1
         ) a ${w} order by at desc limit $2`, vals);
      const more = r.rows.length > limit, rows = r.rows.slice(0, limit);
      return {
        items: rows.map((x) => ({ kind: x.kind, at: x.at, ref: x.ref, user: x.uid ? toBrief({ id: x.uid, handle: x.handle, name: x.name, color: x.color }) : null, emoji: x.emoji, label: x.label, text: x.text, photo: x.photo })),
        nextBefore: more ? rows[rows.length - 1].at : null,
      };
    },
  };
}

module.exports = { createPostsService };
