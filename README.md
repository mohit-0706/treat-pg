# Treat backend: users, chat, treats and wallet (Node.js + PostgreSQL)

Express API with its own PostgreSQL schema: sign-up, login sessions, email verification, password reset, profiles, friends, blocking, account deletion, an admin API, plus one-to-one chat with live updates, treats and a coin wallet. It is covered by integration tests that run against a real PostgreSQL.

Requires Node 18+ and PostgreSQL 13+.

## The web app (included)
`public/` is a complete web app for this API: sign up and sign in, find and add friends, live chat with read receipts, treats, wallet and daily bonus, profile, signed-in devices, blocking, password reset and email verification pages. The Home screen has a top bar with **search friends, new post, share a photo, your activity and notifications**, plus a feed of your and your friends' posts with likes and comments. `npm start` serves it at `http://localhost:3000` next to the API, so there is nothing else to run. It uses plain HTML and JavaScript with no build step.

To host the app somewhere else (Netlify, for example), put the contents of `public/` there, set `window.TREAT_API` in `public/config.js` to your API address (such as `https://api.yourdomain.com/api/v1`), and set `CORS_ORIGIN` and `APP_URL` on the server to the app's address. Not included in the app yet: stories, the map and places, and rewards. Photos are served by this server, so the app's address must be able to reach `/api/v1/media/...`.

**To let friends use it together online, see DEPLOY.md.**

## Run it on its own (5 minutes)
```bash
npm install
docker compose up -d                 # local Postgres (or use any PostgreSQL you have)
cp .env.example .env                 # then set JWT_SECRET (the command is inside the file)
npm start                            # creates the tables on first start, listens on :3000
```
Open `http://localhost:3000` for the app, or check the API with `curl http://localhost:3000/api/v1/health`.

In development, emails (verify, reset) are printed in the terminal. For real email set `SMTP_URL`.

Make yourself an admin after signing up: `npm run make-admin you@example.com`

Run the tests. They wipe the `public` schema of the database you give them, so use a throwaway one whose name contains "test":
```bash
createdb treat_test
TEST_DATABASE_URL=postgres://treat:treat@localhost:5432/treat_test npm test
```

## Add it to your existing Express project
1. Copy `src/`, `db/` and `scripts/` into your project (for example into `treat-users/`) and install the dependencies: `npm i express pg bcryptjs jsonwebtoken zod express-rate-limit nodemailer` (plus `helmet` and `dotenv` if you don't already use them).
2. Mount it:
```js
const { createUserModule } = require('./treat-users/src');

const treat = createUserModule({
  pool: yourExistingPgPool,          // optional: omit and it creates its own from DATABASE_URL
  config: { jwtSecret: process.env.JWT_SECRET, appUrl: 'https://app.treat.example' },
});
await treat.migrate();               // creates/updates tables (safe to run on every start)
app.use('/api/v1', treat.router);
setInterval(() => treat.purgeExpired().catch(console.error), 60 * 60 * 1000);
```
3. The `users` table is yours to build on, for example `posts.author_id uuid references users(id)`. `treat.services.*` exposes the same logic the routes use.

Config keys are the camelCase names in `src/config.js`; anything you don't pass comes from the environment variables listed in `.env.example`.

## API (all under `/api/v1`, JSON)
Send `Authorization: Bearer <accessToken>` where marked 🔒.

| Area | Endpoint | Notes |
|---|---|---|
| Auth | `POST /auth/register` | `{email, password, name, handle, color?}` returns `{user, accessToken, refreshToken}` |
| | `POST /auth/login` | `{identifier (email or username), password}` |
| | `POST /auth/refresh` | `{refreshToken}`. Rotates the token. Reusing an old one ends the session |
| | `POST /auth/logout` 🔒, `POST /auth/logout-all` 🔒 | |
| | `POST /auth/verify-email` | `{token}` from the email link |
| | `POST /auth/resend-verification` 🔒 | |
| | `POST /auth/forgot-password` | `{email}`. Always answers 202 |
| | `POST /auth/reset-password` | `{token, password}`. Ends all sessions |
| | `POST /auth/change-password` 🔒 | `{currentPassword, newPassword}`. Ends other sessions |
| | `GET /auth/handle-available?handle=x` | For live username checks on the sign-up form |
| Me | `GET /me` 🔒, `PATCH /me` 🔒 | `{name, handle, bio, color, ghostMode}` |
| | `POST /me/email` 🔒, then `POST /auth/confirm-email-change` | `{newEmail, password}`, then `{token}` |
| | `DELETE /me` 🔒 | `{password}`. Erases personal data, frees username and email |
| | `GET /me/sessions` 🔒, `DELETE /me/sessions/:id` 🔒 | Signed-in devices |
| People | `GET /users/search?q=` 🔒, `GET /users/:handle` 🔒 | Never returns email addresses |
| Friends | `GET /friends` 🔒, `GET /friends/requests` 🔒 | |
| | `POST /friends/requests` 🔒 | `{handle}`. If they already asked you, it accepts |
| | `POST /friends/requests/:id/accept` 🔒, `DELETE /friends/requests/:id` 🔒 | Decline or cancel |
| | `DELETE /friends/:userId` 🔒 | Unfriend |
| Blocks | `GET /blocks`, `PUT /blocks/:userId`, `DELETE /blocks/:userId` (all 🔒) | Blocking hides both people from each other and removes the friendship |
| Chat | `GET /chats` 🔒 | Your conversations with last message and unread counts |
| | `GET /chats/:userId/messages?limit=&before=` 🔒 | Oldest first inside each page; use `nextBefore` to load older |
| | `POST /chats/:userId/messages` 🔒 | `{body}` up to 1000 characters. Friends only |
| | `POST /chats/:userId/read` 🔒 | Marks their messages to you as read |
| Treats | `GET /treats/catalog` 🔒 | Names, emoji and prices (edit the `treat_types` table to change them) |
| | `POST /treats` 🔒 | `{to (username or user id), treat, note?}`. Sender pays the full price, receiver gets half back (rounded up). Friends only. 402 if not enough coins |
| | `GET /treats?direction=sent\|received` 🔒 | History |
| Wallet | `GET /wallet?limit=&before=` 🔒 | `{balance, entries[]}` from the coin ledger |
| | `POST /wallet/daily` 🔒 | Daily bonus, once per day (Asia/Kolkata by default) |
| Live | `GET /events` 🔒 | Server-Sent Events: `message.new`, `message.read`, `treat.received`, `friend.request`, `friend.accepted` |
| Admin | `GET /admin/users?q=&status=&limit=&offset=` 🔒 | Admins only |
| | `GET /admin/users/:id`, `POST /admin/users/:id/suspend` `{reason}`, `POST /admin/users/:id/unsuspend`, `PATCH /admin/users/:id/role` `{role}`, `GET /admin/audit` | |

| Photos | `POST /uploads` 🔒 (raw image as the body, `Content-Type: image/*`) → `{id, url}`; `GET /media/:id` (open, unguessable id) | Re-encoded to JPEG, max 1440px, metadata removed. 30 uploads per hour per person |
| Posts | `POST /posts` `{body?, mediaId?}` 🔒, `GET /feed?limit=&before=` 🔒, `GET /posts/:id`, `DELETE /posts/:id`, `GET /people/:userId/posts` | Visible to the author and their friends. Blocking hides posts both ways |
| Likes and comments | `PUT`/`DELETE /posts/:id/like`, `GET`/`POST /posts/:id/comments`, `DELETE /posts/:id/comments/:cid` | The comment's author or the post's author can delete a comment |
| Notifications | `GET /notifications?limit=&before=` (includes `unread`), `POST /notifications/read` | Friend requests, accepted requests, treats, likes, comments. Also pushed live as a `notification` event |
| Activity | `GET /activity?limit=&before=` 🔒 | Your own history: posts, treats, new friends, likes and comments you made |

Errors always look like `{"error": {"code": "email_taken", "message": "...", "details": {...}}}`. Validation problems are 422 with one message per field in `details`.

Typical browser flow: log in, store the `refreshToken` safely, send the `accessToken` (valid 15 minutes) with each call. On a 401 with code `token_expired`, call `/auth/refresh` once and retry.

## Live events
`GET /events` is a Server-Sent Events stream. Browsers' `EventSource` can't send an Authorization header, so open it with `fetch` and read the stream (or use `@microsoft/fetch-event-source`). The stream sends `ready`, then events as they happen, and closes if the session is revoked. Events travel through PostgreSQL `NOTIFY`, so they reach people connected to any copy of the server. If the stream drops, reconnect and reload `GET /chats` once to catch up.

## Coins
Every coin movement is a row in `coin_ledger`; a balance is the sum of a person's rows and nothing is ever edited. Spending locks the sender's row, so two treats sent at the same instant can't spend the same coins (tested with parallel requests). Welcome bonus (60) and daily bonus (10) are configurable with `WELCOME_BONUS` and `DAILY_BONUS`. Because the receiver only gets half back, trading treats between two accounts always loses coins. Creating many accounts to collect welcome bonuses is still possible, so require email verification (`REQUIRE_EMAIL_VERIFICATION=true`) before you let coins buy anything of real value.

## Database
`001_init.sql` creates `users`, `refresh_tokens`, `user_tokens`, `friendships`, `blocks` and `audit_log`. `002_chat_treats.sql` adds `messages`, `treats`, `treat_types` and `coin_ledger`. `003_posts_notifications.sql` adds `media`, `posts`, `post_likes`, `post_comments` and `notifications`. Add later changes as `004_*.sql` and so on; each runs once, in order, inside a transaction. Usernames and emails are unique regardless of upper or lower case.

## Security notes
- Passwords use bcrypt (12 rounds by default), 8 to 72 characters, common passwords refused. They are never logged or returned.
- Sessions are short-lived JWT access tokens plus rotating refresh tokens stored only as SHA-256 hashes. The access token is checked against the database on every request, so logout, password change and suspension take effect at once.
- Brute force: an account locks for 15 minutes after 5 wrong passwords, and sign-in, sign-up, reset and similar routes have per-IP rate limits. Unknown users and wrong passwords get the same answer.
- Email links are single use and expire (verify 48h, reset 1h, change email 24h). Forgot-password does not reveal whether an email has an account.
- Inputs are checked against strict schemas (unknown fields are rejected) and all SQL is parameterised.

## Photos
Uploaded photos are decoded and re-encoded with `sharp` (so a file that is not really an image is rejected, and location data is removed) and saved to `UPLOAD_DIR` (default `./uploads`; keep it on a persistent disk, and back it up with the database). Photos that never get attached to a post are deleted after a day. Photo links are open but use a random 128-bit id, so only people who were shown a post can know them; for stricter privacy use expiring signed links from S3 or R2. To store photos in S3 or R2, write an adapter with `put(id, buffer)`, `stream(id)` and `remove(id)` and pass it as `createUserModule({ storage })`.

## Known limits
- Posts are friends-only and there are no public profiles or hashtags yet; stories, the map and places, and rewards are not built on this backend yet.
- Sign-up says when an email or username is taken (a usable form needs that), so someone can check whether an email has an account. Add CAPTCHA or stricter limits if that matters to you.
- Rate limits live in memory per process. With several server copies, move them to Redis (`rate-limit-redis`).
- Not included: group chats, photos or voice in chat messages, message editing or deleting, push notifications when the app is closed, Google/Apple login, two-factor login, profile pictures.
- Messages are stored as plain text and returned as-is. Your app must escape them when showing them (use `textContent`, not `innerHTML`).
- The audit log stores IP addresses. Decide how long to keep them to fit your privacy policy.
