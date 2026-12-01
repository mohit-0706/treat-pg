-- Photos, posts, likes, comments and notifications.

-- One row per uploaded photo. The file itself lives in object storage (disk by default, see src/services/media.js).
create table media (
  id          text primary key check (id ~ '^[a-f0-9]{32}$'),
  owner_id    uuid not null references users(id) on delete cascade,
  mime        text not null,
  bytes       int  not null,
  width       int  not null,
  height      int  not null,
  created_at  timestamptz not null default now()
);
create index media_owner_idx on media (owner_id, created_at desc);

create table posts (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references users(id) on delete cascade,
  body        text not null default '' check (char_length(body) <= 500),
  media_id    text references media(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (body <> '' or media_id is not null)
);
create index posts_user_idx on posts (user_id, id desc);

create table post_likes (
  post_id     bigint not null references posts(id) on delete cascade,
  user_id     uuid   not null references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index post_likes_user_idx on post_likes (user_id, created_at desc);

create table post_comments (
  id          bigint generated always as identity primary key,
  post_id     bigint not null references posts(id) on delete cascade,
  user_id     uuid   not null references users(id) on delete cascade,
  body        text   not null check (char_length(body) between 1 and 300),
  created_at  timestamptz not null default now()
);
create index post_comments_post_idx on post_comments (post_id, id);
create index post_comments_user_idx on post_comments (user_id, created_at desc);

-- Things that happened TO you: friend requests, accepted requests, treats, likes, comments.
create table notifications (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references users(id) on delete cascade,
  type        text not null check (type in ('friend_request','friend_accepted','treat_received','post_like','post_comment')),
  actor_id    uuid references users(id) on delete cascade,
  post_id     bigint references posts(id) on delete cascade,
  data        jsonb not null default '{}',
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_idx   on notifications (user_id, id desc);
create index notifications_unread_idx on notifications (user_id) where read_at is null;
