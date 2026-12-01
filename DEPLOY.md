# Put Treat online so friends can use it together

Two ways: everything on Render (below, "Option A"), or the frontend on **Vercel**, the database on **Supabase** and the backend on **Render** (next section).

## Vercel + Supabase + Render
How the parts fit: friends open the Vercel address (the frontend). It calls the Render server (the backend), and the server stores everything in the Supabase database.

**1. Supabase (database)**
1. Create a project at supabase.com and save the database password.
2. Click **Connect** and copy the **Session pooler** connection string (port 5432). Put your password where it says `[YOUR-PASSWORD]`. Do not use the "Transaction pooler" (port 6543): Treat's live updates and table setup need a normal session. Render's free servers use IPv4, and Supabase's direct connection may be IPv6 only, so use the session pooler.
3. You use Supabase only as the database. Treat does its own login, so you do not need Supabase Auth or its API keys.

**2. Render (backend)**
1. Put the backend folder on GitHub and use **New > Blueprint** (`render.yaml`), or create a **Web Service** with Docker.
2. Set `DATABASE_URL` to the Supabase string, `DATABASE_SSL=true`, `NODE_ENV=production`, `TRUST_PROXY=1`, and a long random `JWT_SECRET`.
3. After it deploys, open `https://YOUR-SERVICE.onrender.com/api/v1/health`. You should see `{"ok":true}`. The tables are created in Supabase on the first start.
4. **Lock the tables (do this once).** Supabase publishes tables in the `public` schema through its own web API. Treat does not use that API, so switch it off for these tables. In Supabase open **SQL Editor** and run:

```sql
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop; end $$;
```
   Treat connects with the database owner, which is not affected. Run this again after you add new tables later.

**3. Vercel (frontend)**
1. In the frontend folder, open `config.js` and set `window.TREAT_API = 'https://YOUR-SERVICE.onrender.com/api/v1';`.
2. Put the frontend folder on GitHub (or use the Vercel CLI) and import it on vercel.com. It is plain files, so choose **Other** as the framework and leave the build command empty. `vercel.json` is included so email links work.
3. Copy your Vercel address (for example `https://treat-abc.vercel.app`).

**4. Connect them**
Back in Render, set `CORS_ORIGIN` and `APP_URL` to the Vercel address, with no slash at the end, and save. Then open the Vercel address on two devices, sign up two accounts, add each other and chat.

Photos: they are saved on the Render server (see "Photos" below). Supabase Storage is not used.

## Option A: Render (no server skills needed)
1. Put this folder on GitHub: create a new repository on github.com, then upload the files (the `node_modules` folder is not needed).
2. On render.com, sign up, click **New > Blueprint**, choose that repository and click **Apply**. `render.yaml` creates the web server and the PostgreSQL database and connects them.
3. Wait for the first deploy to finish (a few minutes). Render shows your address, such as `https://treat-abcd.onrender.com`. Open it: you get the login page.
4. In Render, open the `treat` service > **Environment**, set `APP_URL` to that address and save (it redeploys).
5. Open the address on two devices (or one normal and one private window), sign up two accounts, search for the other person under **Friends** and send a request, accept it, then chat. You should see messages arrive live.
6. Make yourself admin: in the Render service open **Shell** and run `node scripts/make-admin.js you@example.com`.

Check Render's current plans before relying on the free tier. Free web servers go to sleep when idle, so the first visit can take a minute, and free databases may expire after a while. A paid plan removes both limits.

## Photos
Photos are saved to `UPLOAD_DIR`. On a free Render server that folder is erased on every deploy, so old photos disappear (their posts stay). To keep photos, add a paid **Disk** to the service mounted at `/var/data`, or move photos to S3 or Cloudflare R2 (see "Photos" in README.md).

## Email
Without `SMTP_URL`, verification and password-reset links are only printed in the server log, so password reset does not work for real users yet. Create an account with an email service (Brevo, Resend, SendGrid, Amazon SES), copy its SMTP address into `SMTP_URL` and set `MAIL_FROM`. Until then keep `REQUIRE_EMAIL_VERIFICATION` off (the default).

## Other hosts
Any host that runs Docker or Node 18+ and gives you a PostgreSQL address works: set `DATABASE_URL`, `JWT_SECRET` (long random text), `NODE_ENV=production`, `APP_URL`, and `TRUST_PROXY=1` if a proxy is in front. If the database requires SSL (Neon, Supabase, Railway public address), also set `DATABASE_SSL=true`. The server creates its tables on start.
