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

    async putPassport(p) {
      await pool.query(
        `insert into passports (id, name, owner, scopes, public_key, created_at, raw)
         values ($1,$2,$3,$4,$5,$6,$7)
         on conflict (id) do update set name=$2, owner=$3, scopes=$4, public_key=$5, raw=$7`,
        [p.id, p.name, p.owner, JSON.stringify(p.scopes), p.publicKey, p.createdAt, JSON.stringify(p)]
      );
      return p;
    },

    async getPassport(id) {
      const { rows } = await pool.query(`select raw from passports where id=$1`, [id]);
      return rows[0] ? JSON.parse(rows[0].raw) : null;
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
