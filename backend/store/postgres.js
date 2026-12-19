// store/postgres.js — production store. Used when DATABASE_URL is set.
// Schema lives in schema.sql and is applied on init().
//
// Integrity note: a receipt's hash is computed over its EXACT bytes. jsonb and
// timestamptz do not round-trip byte-for-byte, so we keep the original signed
// receipt verbatim in `raw` and reconstruct from it. The typed columns exist
// only for indexing and querying.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));

export function createPostgresStore(connectionString) {
  const pool = new pg.Pool({ connectionString });

  return {
    kind: "postgres",

    async init() {
      const sql = readFileSync(join(__dirname, "..", "schema.sql"), "utf8");
      await pool.query(sql);
    },

    async createAccount(acct) {
      await pool.query(
        `insert into accounts (id, name, created_at) values ($1,$2,$3) on conflict (id) do nothing`,
        [acct.id, acct.name, acct.createdAt]
      );
      return acct;
    },
    async getAccount(id) {
      const { rows } = await pool.query(`select id, name from accounts where id=$1`, [id]);
      return rows[0] || null;
    },
    async createUser(u) {
      await pool.query(
        `insert into users (id, email, account_id) values ($1,$2,$3) on conflict (id) do nothing`,
        [u.id, u.email ?? null, u.accountId]
      );
      return { id: u.id, email: u.email ?? null, account_id: u.accountId };
    },
    async getUserBySub(sub) {
      const { rows } = await pool.query(`select id, email, account_id from users where id=$1`, [sub]);
      return rows[0] || null;
    },
    async addKey(accountId, keyHash, meta = {}) {
      await pool.query(
        `insert into api_keys (key_hash, account_id, id, name, prefix) values ($1,$2,$3,$4,$5)
         on conflict (key_hash) do nothing`,
        [keyHash, accountId, meta.id || keyHash.slice(0, 12), meta.name || "default", meta.prefix || null]
      );
    },
    async getAccountByKeyHash(keyHash) {
      const { rows } = await pool.query(
        `select a.id, a.name from accounts a join api_keys k on k.account_id = a.id
         where k.key_hash = $1 and k.revoked_at is null`,
        [keyHash]
      );
      return rows[0] || null;
    },
    async listKeys(accountId) {
      const { rows } = await pool.query(
        `select id, name, prefix, created_at, revoked_at from api_keys where account_id=$1 order by created_at asc`,
        [accountId]
      );
      return rows.map((r) => ({ id: r.id, name: r.name, prefix: r.prefix, createdAt: r.created_at, revokedAt: r.revoked_at }));
    },
    async revokeKey(accountId, keyId) {
      const { rowCount } = await pool.query(
        `update api_keys set revoked_at = now() where account_id=$1 and id=$2 and revoked_at is null`,
        [accountId, keyId]
      );
      return rowCount > 0;
    },
    async listAgents(accountId) {
      const { rows } = await pool.query(`select raw from passports where account_id=$1 order by published_at desc`, [accountId]);
      return rows.map((row) => {
        const p = JSON.parse(row.raw);
        return { id: p.id, name: p.name, owner: p.owner, scopes: p.scopes, createdAt: p.createdAt };
      });
    },

    async putPassport(p, accountId = null) {
      await pool.query(
        `insert into passports (id, name, owner, scopes, public_key, created_at, raw, account_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict (id) do update set name=$2, owner=$3, scopes=$4, public_key=$5, raw=$7,
           account_id = coalesce(passports.account_id, $8)`,
        [p.id, p.name, p.owner, JSON.stringify(p.scopes), p.publicKey, p.createdAt, JSON.stringify(p), accountId]
      );
      return p;
    },

    async getPassport(id) {
      const { rows } = await pool.query(`select raw, account_id from passports where id=$1`, [id]);
      if (!rows[0]) return null;
      return { ...JSON.parse(rows[0].raw), account_id: rows[0].account_id };
    },

    async lastReceipt(passportId) {
      const { rows } = await pool.query(
        `select raw from receipts where passport_id=$1 order by seq desc limit 1`, [passportId]
      );
      return rows[0] ? JSON.parse(rows[0].raw) : null;
    },

    async appendReceipt(r) {
      await pool.query(
        `insert into receipts (passport_id, seq, action, result, prev_hash, hash, ts, raw)
         values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [r.passportId, r.seq, r.action, r.result, r.prevHash, r.hash, r.ts, JSON.stringify(r)]
      );
      return r;
    },

    async getReceipts(passportId) {
      const { rows } = await pool.query(
        `select raw from receipts where passport_id=$1 order by seq asc`, [passportId]
      );
      return rows.map((row) => JSON.parse(row.raw));
    },

    async recent(limit = 20) {
      const { rows } = await pool.query(
        `select r.raw, p.name from receipts r join passports p on p.id = r.passport_id
         order by r.received_at desc limit $1`, [limit]
      );
      return rows.map((row) => ({ ...JSON.parse(row.raw), agent: row.name }));
    },

    async bumpUsage(passportId, result) {
      const col = result === "allowed" ? "allowed_count" : "blocked_count";
      await pool.query(
        `insert into usage (day, passport_id, ${col}) values (current_date, $1, 1)
         on conflict (day, passport_id) do update set ${col} = usage.${col} + 1`,
        [passportId]
      );
    },

    async getUsage(passportId) {
      const { rows } = await pool.query(
        `select coalesce(sum(allowed_count),0) a, coalesce(sum(blocked_count),0) b
         from usage where passport_id=$1`, [passportId]
      );
      const allowed = Number(rows[0].a), blocked = Number(rows[0].b);
      return { allowed, blocked, total: allowed + blocked };
    },
  };
}
