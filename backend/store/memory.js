// store/memory.js — zero-config store so the backend runs with no database.
// Great for local dev and demos; swap to Postgres (DATABASE_URL) for production.

export function createMemoryStore() {
  const passports = new Map();      // id -> passport (public view)
  const receipts = new Map();       // id -> receipt[]
  const usage = new Map();          // `${day}:${id}` -> {allowed, blocked}

  return {
    kind: "memory",
    async init() {},

    async putPassport(p) {
      passports.set(p.id, p);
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
  };
}
