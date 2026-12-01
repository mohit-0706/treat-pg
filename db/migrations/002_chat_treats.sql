-- Chat, treats and the coin wallet.

-- Treats people can send. Edit these rows to change names, emoji or prices.
create table treat_types (
  id      text primary key check (id ~ '^[a-z0-9_]{2,30}$'),
  name    text not null,
  emoji   text not null,
  cost    int  not null check (cost > 0),
  active  boolean not null default true,
  sort    int not null default 0
);
insert into treat_types (id, name, emoji, cost, sort) values
  ('chai',      'Chai',       '☕', 5,  1),
  ('ice_cream', 'Ice cream',  '🍦', 6,  2),
  ('coffee',    'Coffee',     '☕', 8,  3),
  ('cupcake',   'Cupcake',    '🧁', 10, 4),
  ('boba',      'Boba',       '🧋', 12, 5),
  ('pizza',     'Pizza slice','🍕', 15, 6);

create table treats (
  id            bigint generated always as identity primary key,
  sender_id     uuid not null references users(id) on delete cascade,
  recipient_id  uuid not null references users(id) on delete cascade,
  treat_type    text not null references treat_types(id),
  cost          int  not null check (cost > 0),
  note          text not null default '' check (char_length(note) <= 80),
  created_at    timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create index treats_sender_idx    on treats (sender_id, id desc);
create index treats_recipient_idx on treats (recipient_id, id desc);

-- Every coin movement is a row. A balance is the sum of a user's rows; nothing is ever edited.
create table coin_ledger (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references users(id) on delete cascade,
  delta       int  not null check (delta <> 0),
  reason      text not null check (reason in ('welcome_bonus', 'daily_sprinkle', 'treat_sent', 'treat_received', 'admin_adjustment')),
  treat_id    bigint references treats(id) on delete set null,
  day         date,
  note        text,
  created_at  timestamptz not null default now()
);
create index coin_ledger_user_idx on coin_ledger (user_id, id desc);
-- One daily claim per person per day, enforced by the database.
create unique index coin_ledger_daily_uq on coin_ledger (user_id, day) where reason = 'daily_sprinkle';
create unique index coin_ledger_welcome_uq on coin_ledger (user_id) where reason = 'welcome_bonus';

create table messages (
  id            bigint generated always as identity primary key,
  sender_id     uuid not null references users(id) on delete cascade,
  recipient_id  uuid not null references users(id) on delete cascade,
  kind          text not null default 'text' check (kind in ('text', 'treat')),
  body          text not null check (char_length(body) between 1 and 1000),
  treat_id      bigint references treats(id) on delete set null,
  created_at    timestamptz not null default now(),
  read_at       timestamptz,
  check (sender_id <> recipient_id)
);
create index messages_pair_idx   on messages (least(sender_id, recipient_id), greatest(sender_id, recipient_id), id desc);
create index messages_unread_idx on messages (recipient_id, sender_id) where read_at is null;

-- Everyone who already has an account gets the welcome bonus too.
insert into coin_ledger (user_id, delta, reason) select id, 60, 'welcome_bonus' from users where status <> 'deleted';
