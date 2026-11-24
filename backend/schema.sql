-- Acta ledger schema (Postgres). Applied automatically on server boot.

create table if not exists accounts (
  id          text primary key,
  name        text,
  created_at  text not null
);

create table if not exists api_keys (
  key_hash    text primary key,          -- sha256 of the API key (never the key itself)
  account_id  text not null references accounts(id),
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

create table if not exists usage (
  day           date not null,
  passport_id   text not null,
  allowed_count int not null default 0,
  blocked_count int not null default 0,
  primary key (day, passport_id)
);
