-- Treat user management schema (PostgreSQL 13+)

create table users (
  id                 uuid primary key default gen_random_uuid(),
  email              text not null,
  handle             text not null check (handle ~ '^[A-Za-z0-9_]{3,20}$'),
  name               text not null check (char_length(name) between 1 and 40),
  bio                text not null default '' check (char_length(bio) <= 160),
  color              smallint not null default 0 check (color between 0 and 7),
  password_hash      text not null,
  role               text not null default 'user' check (role in ('user', 'admin')),
  status             text not null default 'active' check (status in ('active', 'suspended', 'deleted')),
  suspended_reason   text,
  email_verified_at  timestamptz,
  failed_logins      int not null default 0,
  locked_until       timestamptz,
  last_login_at      timestamptz,
  password_changed_at timestamptz not null default now(),
  ghost_mode         boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz
);
-- Case-insensitive uniqueness without needing the citext extension.
create unique index users_email_uq  on users (lower(email));
create unique index users_handle_uq on users (lower(handle));
create index users_name_idx   on users (lower(name) text_pattern_ops);
create index users_handle_pfx on users (lower(handle) text_pattern_ops);
create index users_status_idx on users (status, created_at desc);

create function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger users_updated before update on users
  for each row execute function set_updated_at();

-- One row per issued refresh token. A login creates a "family" (a session);
-- every refresh rotates the token inside the same family.
create table refresh_tokens (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  family_id    uuid not null,
  token_hash   text not null unique,
  user_agent   text,
  ip           text,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  replaced_by  uuid
);
create index refresh_family_idx on refresh_tokens (family_id);
create index refresh_user_idx   on refresh_tokens (user_id);

-- Single-use tokens sent by email.
create table user_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  type        text not null check (type in ('verify_email', 'reset_password', 'change_email')),
  token_hash  text not null unique,
  new_email   text,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index user_tokens_user_idx on user_tokens (user_id, type);

create table friendships (
  id            bigint generated always as identity primary key,
  requester_id  uuid not null references users(id) on delete cascade,
  addressee_id  uuid not null references users(id) on delete cascade,
  status        text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at    timestamptz not null default now(),
  responded_at  timestamptz,
  check (requester_id <> addressee_id)
);
create unique index friendships_pair_uq
  on friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index friendships_addressee_idx on friendships (addressee_id, status);
create index friendships_requester_idx on friendships (requester_id, status);

create table blocks (
  blocker_id  uuid not null references users(id) on delete cascade,
  blocked_id  uuid not null references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_idx on blocks (blocked_id);

create table audit_log (
  id         bigint generated always as identity primary key,
  actor_id   uuid references users(id) on delete set null,
  action     text not null,
  target_id  uuid references users(id) on delete set null,
  ip         text,
  meta       jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_created_idx on audit_log (created_at desc);
create index audit_target_idx  on audit_log (target_id, created_at desc);
