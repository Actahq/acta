// store/memory.js — zero-config store so the backend runs with no database.
// Great for local dev and demos; swap to Postgres (DATABASE_URL) for production.

export function createMemoryStore() {
  const passports = new Map();      // id -> { ...passport, account_id }
  const receipts = new Map();       // id -> receipt[]
  const usage = new Map();          // `${day}:${id}` -> {allowed, blocked}
  const accounts = new Map();       // id -> { id, name, createdAt }
  const keys = new Map();           // keyHash -> { id, account_id, name, prefix, key_hash, created_at, revoked_at }
  const users = new Map();          // id -> { id, email, account_id, created_at }
  const loginCodes = new Map();     // email -> { code_hash, expires_at, attempts }

  return {
    kind: "memory",
    async init() {},

    async createAccount(acct) {
      accounts.set(acct.id, { plan: "free", ...acct });
      return acct;
    },
    async getAccount(id) {
      return accounts.get(id) || null;
    },
    async setPlan(accountId, plan) {
      const a = accounts.get(accountId);
      if (!a) return false;
      a.plan = plan;
      return true;
    },
    async createUser(u) {
      const rec = { id: u.id, email: u.email ?? null, account_id: u.accountId, created_at: new Date().toISOString() };
      users.set(u.id, rec);
      return rec;
    },
    async getUserById(id) {
      return users.get(id) || null;
    },
    async getUserByEmail(email) {
      const e = String(email).toLowerCase();
      for (const u of users.values()) if ((u.email || "").toLowerCase() === e) return u;
      return null;
    },

    // --- passwordless login codes ---
    async putLoginCode(email, codeHash, expiresAt) {
      loginCodes.set(String(email).toLowerCase(), { code_hash: codeHash, expires_at: expiresAt, attempts: 0 });
    },
    async getLoginCode(email) {
      return loginCodes.get(String(email).toLowerCase()) || null;
    },
    async bumpLoginAttempt(email) {
      const rec = loginCodes.get(String(email).toLowerCase());
      if (!rec) return 0;
      rec.attempts += 1;
      return rec.attempts;
    },
    async clearLoginCode(email) {
      loginCodes.delete(String(email).toLowerCase());
    },
    async addKey(accountId, keyHash, meta = {}) {
      keys.set(keyHash, {
        id: meta.id || keyHash.slice(0, 12), account_id: accountId,
        name: meta.name || "default", prefix: meta.prefix || null,
        key_hash: keyHash, created_at: new Date().toISOString(), revoked_at: null,
      });
    },
    async getAccountByKeyHash(keyHash) {
      const k = keys.get(keyHash);
      if (!k || k.revoked_at) return null;
      const acct = accounts.get(k.account_id);
      return acct ? { ...acct, keyId: k.id } : null;
    },
    async listKeys(accountId) {
      return [...keys.values()].filter((k) => k.account_id === accountId)
        .map((k) => ({ id: k.id, name: k.name, prefix: k.prefix, createdAt: k.created_at, revokedAt: k.revoked_at }));
    },
    async revokeKey(accountId, keyId) {
      for (const k of keys.values()) {
        if (k.account_id === accountId && k.id === keyId && !k.revoked_at) { k.revoked_at = new Date().toISOString(); return true; }
      }
      return false;
    },
    async listAgents(accountId) {
      return [...passports.values()].filter((p) => p.account_id === accountId)
        .map((p) => ({ id: p.id, name: p.name, owner: p.owner, scopes: p.scopes, createdAt: p.createdAt, keyId: p.key_id || null }));
    },

    async putPassport(p, accountId = null, keyId = null) {
      const prev = passports.get(p.id);
      passports.set(p.id, { ...p, account_id: accountId, key_id: keyId || (prev && prev.key_id) || null });
      if (!receipts.has(p.id)) receipts.set(p.id, []);
      return p;
    },

    async getPassport(id) {
      return passports.get(id) || null;
    },

    async lastReceipt(passportId) {
      const list = receipts.get(passportId);
      return list && list.length ? list[list.length - 1] : null;
    },

    async appendReceipt(r) {
      if (!receipts.has(r.passportId)) receipts.set(r.passportId, []);
      receipts.get(r.passportId).push(r);
      return r;
    },

    async getReceipts(passportId) {
      return [...(receipts.get(passportId) || [])];
    },

    async recent(limit = 20) {
      const all = [];
      for (const list of receipts.values()) for (const r of list) all.push(r);
      all.sort((a, b) => (a.ts < b.ts ? 1 : -1));
      return all.slice(0, limit).map((r) => ({ ...r, agent: (passports.get(r.passportId) || {}).name || null }));
    },

    async bumpUsage(passportId, result) {
      const day = new Date().toISOString().slice(0, 10);
      const key = `${day}:${passportId}`;
      const u = usage.get(key) || { allowed: 0, blocked: 0 };
      u[result === "allowed" ? "allowed" : "blocked"]++;
      usage.set(key, u);
    },

    async getUsage(passportId) {
      let allowed = 0, blocked = 0;
      for (const [key, u] of usage) {
        if (key.endsWith(":" + passportId)) { allowed += u.allowed; blocked += u.blocked; }
      }
      return { allowed, blocked, total: allowed + blocked };
    },

    // Org-level rollup across all of an account's agents (for the dashboard).
    async accountUsage(accountId) {
      const ids = new Set([...passports.values()].filter((p) => p.account_id === accountId).map((p) => p.id));
      const month = new Date().toISOString().slice(0, 7); // YYYY-MM
      let allowed = 0, blocked = 0, monthActions = 0;
      for (const [key, u] of usage) {
        const day = key.slice(0, 10), pid = key.slice(11);
        if (!ids.has(pid)) continue;
        allowed += u.allowed; blocked += u.blocked;
        if (day.startsWith(month)) monthActions += u.allowed + u.blocked;
      }
      return { agents: ids.size, allowed, blocked, total: allowed + blocked, monthActions };
    },

    // Actions this month only (used by the free-cap gate on the write path).
    async accountMonthActions(accountId) {
      return (await this.accountUsage(accountId)).monthActions;
    },

    // Account-scoped receipt feed for the compliance log + export.
    async accountReceipts(accountId, opts = {}) {
      const byId = new Map([...passports.values()].filter((p) => p.account_id === accountId).map((p) => [p.id, p]));
      const limit = Math.min(Number(opts.limit) || 500, 5000);
      let out = [];
      for (const [pid, p] of byId) {
        for (const r of receipts.get(pid) || []) {
          if (opts.agent && r.passportId !== opts.agent) continue;
          if (opts.result && r.result !== opts.result) continue;
          if (opts.from && r.ts < opts.from) continue;
          if (opts.to && r.ts > opts.to) continue;
          out.push({ ...r, agent: p.name });
        }
      }
      out.sort((a, b) => (a.ts < b.ts ? 1 : -1));
      return out.slice(0, limit);
    },
  };
}
