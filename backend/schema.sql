-- Acta ledger schema (Postgres). Applied automatically on server boot.

create table if not exists accounts (
  id          text primary key,
  name        text,
  created_at  text not null
);

-- Billing plan: 'free' | 'pro' | 'team'. Stripe flips this on checkout.
alter table accounts add column if not exists plan text default 'free';

create table if not exists api_keys (
  key_hash    text primary key,          -- sha256 of the API key (never the key itself)
  account_id  text not null references accounts(id),
  created_at  timestamptz not null default now()
);

-- Phase 1: identifiable, nameable, revocable keys.
alter table api_keys add column if not exists id text;
alter table api_keys add column if not exists name text;
alter table api_keys add column if not exists prefix text;       -- first chars, for display
alter table api_keys add column if not exists revoked_at timestamptz;
create index if not exists api_keys_by_account on api_keys (account_id);

-- Real users. One account = one org; users belong to it. id is Acta-minted.
create table if not exists users (
  id          text primary key,
  email       text,
  account_id  text not null references accounts(id),
  created_at  timestamptz not null default now()
);
create index if not exists users_by_email on users (lower(email));

-- Short-lived email login codes (our own passwordless auth).
create table if not exists login_codes (
  email       text primary key,
  code_hash   text not null,
  expires_at  timestamptz not null,
  attempts    int not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists passports (
  id          text primary key,
  name        text not null,
  owner       text not null,
  scopes      jsonb not null,
  public_key  text not null,
  created_at  text not null,
  raw         text not null,              -- exact published passport (for fidelity)
  account_id  text,                       -- the account that owns this passport
  published_at timestamptz not null default now()
);

-- The API key a passport was registered with, so the dashboard can show each
-- minted passport next to its key.
alter table passports add column if not exists key_id text;

-- for a DB created before accounts existed:
alter table passports add column if not exists account_id text;

create table if not exists receipts (
  passport_id text not null references passports(id),
  seq         int  not null,
  action      text not null,
  result      text not null,              -- 'allowed' | 'blocked'
  prev_hash   text not null,
  hash        text not null,
  ts          text not null,              -- exact signed timestamp (string)
  raw         text not null,              -- exact signed receipt bytes
  received_at timestamptz not null default now(),
  primary key (passport_id, seq)
);

create index if not exists receipts_by_passport on receipts (passport_id, seq);
create index if not exists receipts_by_action on receipts (action);
create index if not exists receipts_by_ts on receipts (ts);

create table if not exists usage (
  day           date not null,
  passport_id   text not null,
  allowed_count int not null default 0,
  blocked_count int not null default 0,
  primary key (day, passport_id)
);
