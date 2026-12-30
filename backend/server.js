// server.js — the Acta ledger API.
//
//   Writes (need an API key):
//     POST /v1/passports   publish an agent's public passport
//     POST /v1/receipts    submit a signed receipt (server verifies the chain)
//   Public reads (no auth):
//     GET  /a/:passportId         passport + full action log (JSON)
//     GET  /v1/passports/:id/verify   chain integrity check
//     GET  /healthz
//     GET  /                       browsable public ledger (HTML)
//
// Runs with no database by default (in-memory). Set DATABASE_URL for Postgres.

import express from "express";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { createStore } from "./store/index.js";
import { checkReceipt, verifyChain, hashReceipt, GENESIS } from "./verify.js";
import { seedStore } from "./seed-data.js";
import { evaluate } from "./policy.js";
import { signHashHex, SERVER_PUBLIC_KEY_PEM } from "./signer.js";
import { issueSession, verifySession } from "./auth.js";
import { sendLoginCode } from "./mailer.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 4000;

// Admin keys (ours, for seeding/ops): comma-separated in API_KEYS. Separate from
// the per-account keys that real users sign up for below.
const ADMIN_KEYS = new Set((process.env.API_KEYS || "devkey").split(",").map((s) => s.trim()).filter(Boolean));

const genId = (prefix) => prefix + "_" + randomBytes(9).toString("hex");
const newApiKey = () => "acta_sk_" + randomBytes(24).toString("hex");
const hashKey = (raw) => createHash("sha256").update(raw).digest("hex");
const mintAgentId = () => "AC-" + randomBytes(3).toString("hex").toUpperCase();

const store = createStore();
await store.init();

// One-click demo data: set SEED=true and the ledger fills itself on first boot
// (only if it's empty, so it never duplicates).
if (process.env.SEED === "true") {
  const existing = await store.recent(1);
  if (existing.length === 0) {
    const { passports, receipts } = await seedStore(store);
    console.log(`Seeded demo data: ${passports} passports, ${receipts} receipts.`);
  }
}

const app = express();
app.use(express.json({ limit: "256kb" }));

// CORS: the public ledger is readable from anywhere (it's public data).
// Writes still require an API key, so allowing any origin here is safe.
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use(express.static(join(__dirname, "public")));

// Resolve the caller from their API key. An admin key acts as account "admin"
// (can write for any passport — used for seeding/ops). Otherwise the key is
// looked up among per-account keys, and the account is attached to the request.
async function requireKey(req, res, next) {
  const key = (req.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!key) return res.status(401).json({ error: "missing API key" });
  if (ADMIN_KEYS.has(key)) { req.account = { id: "admin", admin: true }; req.keyId = null; return next(); }
  const account = await store.getAccountByKeyHash(hashKey(key));
  if (!account) return res.status(401).json({ error: "invalid API key" });
  req.account = { id: account.id, name: account.name, admin: false };
  req.keyId = account.keyId || null;
  next();
}

// Resolve the logged-in user from an Acta session token (the dashboard
// credential, distinct from machine API keys). Issued by the OTP flow below.
async function requireUser(req, res, next) {
  try {
    const token = (req.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return res.status(401).json({ error: "missing session token" });
    const claims = verifySession(token);
    const user = await store.getUserById(claims.sub);
    if (!user) return res.status(401).json({ error: "unknown session" });
    const account = await store.getAccount(user.account_id);
    req.user = { id: user.id, email: user.email };
    req.account = { id: account.id, name: account.name, plan: account.plan || "free" };
    next();
  } catch (e) {
    return res.status(401).json({ error: "auth failed: " + e.message });
  }
}

// --- Passwordless email login (our own auth, no third party) ---
const genCode = () => String(Math.floor(100000 + Math.random() * 900000));
const CODE_TTL_MS = 10 * 60 * 1000;
const validEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

// Step 1: request a code. Always answers ok (don't leak which emails exist).
app.post("/v1/auth/request", async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!validEmail(email)) return res.status(400).json({ error: "a valid email is required" });
  const code = genCode();
  await store.putLoginCode(email, hashKey(code), new Date(Date.now() + CODE_TTL_MS).toISOString());
  try { await sendLoginCode(email, code); } catch (e) { console.error("[auth] mail send failed:", e.message); }
  res.json({ ok: true });
});

// Step 2: verify the code → mint a session. First login creates the org.
app.post("/v1/auth/verify", async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const code = String(req.body?.code || "").trim();
  if (!validEmail(email) || !code) return res.status(400).json({ error: "email and code are required" });
  const rec = await store.getLoginCode(email);
  if (!rec) return res.status(400).json({ error: "request a code first" });
  if (new Date(rec.expires_at).getTime() < Date.now()) { await store.clearLoginCode(email); return res.status(400).json({ error: "that code expired — request a new one" }); }
  const attempts = await store.bumpLoginAttempt(email);
  if (attempts > 6) { await store.clearLoginCode(email); return res.status(429).json({ error: "too many attempts — request a new code" }); }
  if (rec.code_hash !== hashKey(code)) return res.status(401).json({ error: "wrong code" });
  await store.clearLoginCode(email);

  let user = await store.getUserByEmail(email);
  if (!user) {
    const acct = { id: genId("org"), name: email, createdAt: new Date().toISOString() };
    await store.createAccount(acct);
    const id = genId("usr");
    await store.createUser({ id, email, accountId: acct.id });
    user = { id, email, account_id: acct.id };
  }
  res.json({ token: issueSession({ id: user.id, email }), email });
});

app.get("/healthz", (_req, res) => res.json({ ok: true, store: store.kind }));

// Free-tier metering. The cap is always shown in the dashboard; enforcement on
// the write path is a switch (ENFORCE_FREE_CAP) so we can turn the paywall on
// deliberately without surprising live integrations.
const FREE_MONTHLY_CAP = Number(process.env.FREE_MONTHLY_CAP || 1000);
const ENFORCE_FREE_CAP = process.env.ENFORCE_FREE_CAP === "true";

// --- Dashboard endpoints (logged-in user via Acta session token) ---
app.get("/v1/me", requireUser, (req, res) => {
  res.json({
    user: { email: req.user.email },
    org: { id: req.account.id, name: req.account.name, plan: req.account.plan || "free" },
  });
});

// Org usage + plan + where they stand against the free cap (the metering surface).
app.get("/v1/usage", requireUser, async (req, res) => {
  const u = await store.accountUsage(req.account.id);
  const plan = req.account.plan || "free";
  const cap = plan === "free" ? FREE_MONTHLY_CAP : null;
  res.json({
    plan,
    agents: u.agents,
    usage: { allowed: u.allowed, blocked: u.blocked, total: u.total },
    month: {
      actions: u.monthActions,
      cap,
      remaining: cap == null ? null : Math.max(0, cap - u.monthActions),
      enforced: ENFORCE_FREE_CAP,
    },
  });
});

// Account-scoped compliance log: every receipt across the org's agents, filterable
// by agent / result / date. Powers the dashboard audit trail and CSV/JSON export.
app.get("/v1/logs", requireUser, async (req, res) => {
  const receipts = await store.accountReceipts(req.account.id, {
    agent: req.query.agent ? String(req.query.agent) : null,
    result: req.query.result ? String(req.query.result) : null,
    from: req.query.from ? String(req.query.from) : null,
    to: req.query.to ? String(req.query.to) : null,
    limit: req.query.limit ? Number(req.query.limit) : 500,
  });
  res.json({ receipts });
});

// Mint a named API key for the user's org (the raw key is shown only once).
app.post("/v1/keys", requireUser, async (req, res) => {
  const name = (req.body && req.body.name ? String(req.body.name) : "").slice(0, 80) || "default";
  const raw = newApiKey();
  const id = genId("key");
  await store.addKey(req.account.id, hashKey(raw), { id, name, prefix: raw.slice(0, 16) });
  res.status(201).json({ id, name, prefix: raw.slice(0, 16), key: raw, note: "Save this key now — it is shown only once." });
});

app.get("/v1/keys", requireUser, async (req, res) => {
  res.json({ keys: await store.listKeys(req.account.id) });
});

app.post("/v1/keys/:id/revoke", requireUser, async (req, res) => {
  const ok = await store.revokeKey(req.account.id, req.params.id);
  if (!ok) return res.status(404).json({ error: "key not found or already revoked" });
  res.json({ ok: true });
});

// List the org's agents (for the dashboard). Creating agents stays on key auth below.
app.get("/v1/agents", requireUser, async (req, res) => {
  res.json({ agents: await store.listAgents(req.account.id) });
});

// Self-serve: create an account and get an API key (shown once). This is the
// write credential an agent/developer uses to publish passports and receipts.
app.post("/v1/accounts", async (req, res) => {
  const name = (req.body && req.body.name ? String(req.body.name) : "").slice(0, 120) || "unnamed";
  const account = { id: genId("acct"), name, createdAt: new Date().toISOString() };
  await store.createAccount(account);
  const apiKey = newApiKey();
  await store.addKey(account.id, hashKey(apiKey), { id: genId("key"), name: "default", prefix: apiKey.slice(0, 16) });
  res.status(201).json({
    accountId: account.id,
    apiKey,
    note: "Save this key now — it is shown only once. Use it as a Bearer token for writes.",
  });
});

// Public: the most recent activity across all agents (for a live ledger feed).
app.get("/v1/recent", async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 100);
  res.json({ receipts: await store.recent(limit) });
});

// Publish a passport.
app.post("/v1/passports", requireKey, async (req, res) => {
  const p = req.body;
  if (!p || !p.id || !p.publicKey || !Array.isArray(p.scopes)) {
    return res.status(400).json({ error: "passport must include id, publicKey, scopes[]" });
  }
  const existing = await store.getPassport(p.id);
  if (existing && !req.account.admin && existing.account_id && existing.account_id !== req.account.id) {
    return res.status(403).json({ error: "that passport id belongs to another account" });
  }
  await store.putPassport({
    id: p.id, name: p.name, owner: p.owner, scopes: p.scopes,
    publicKey: p.publicKey, createdAt: p.createdAt || new Date().toISOString(),
  }, req.account.id);
  res.status(201).json({ ok: true, url: `/a/${p.id}` });
});

// Ingest a receipt — the integrity gate.
app.post("/v1/receipts", requireKey, async (req, res) => {
  const r = req.body;
  if (!r || !r.passportId || typeof r.seq !== "number") {
    return res.status(400).json({ error: "receipt must include passportId and seq" });
  }
  const passport = await store.getPassport(r.passportId);
  if (!passport) return res.status(404).json({ error: `unknown passport ${r.passportId} — publish it first` });

  // Ownership: a non-admin account may only write receipts for its own passports.
  if (!req.account.admin && passport.account_id && passport.account_id !== req.account.id) {
    return res.status(403).json({ error: "this passport belongs to another account" });
  }

  const last = await store.lastReceipt(r.passportId);
  const check = checkReceipt(r, passport, last);
  if (!check.ok) return res.status(check.code).json({ error: check.reason });

  await store.appendReceipt(r);
  await store.bumpUsage(r.passportId, r.result);
  res.status(201).json({ ok: true, seq: r.seq, hash: r.hash });
});

// ---- Managed mode (no client keys) ----
// Register an agent. The server will sign this agent's actions, so no keypair
// is minted client-side; the agent's publicKey is the server's signing key.
app.post("/v1/agents", requireKey, async (req, res) => {
  const b = req.body || {};
  if (!b.name || !Array.isArray(b.scopes)) {
    return res.status(400).json({ error: "agent must include name and scopes[]" });
  }
  const id = mintAgentId();
  await store.putPassport({
    id,
    name: String(b.name).slice(0, 120),
    owner: b.owner ? String(b.owner).slice(0, 120) : (req.account.name || "unknown"),
    scopes: b.scopes.map(String),
    publicKey: SERVER_PUBLIC_KEY_PEM,
    createdAt: new Date().toISOString(),
  }, req.account.id, req.keyId);
  res.status(201).json({ id, url: `/a/${id}`, scopes: b.scopes.map(String) });
});

// Log one action — the single integration point. The server scope-checks the
// action, signs the receipt, and chains it. One HTTP call, no client crypto.
const _idem = new Map(); // best-effort in-memory idempotency (Phase 2: durable)
app.post("/v1/log", requireKey, async (req, res) => {
  const b = req.body || {};
  const agentId = b.agent_id || b.agentId;
  if (!agentId || !b.action) {
    return res.status(400).json({ error: "log must include agent_id and action" });
  }
  const passport = await store.getPassport(agentId);
  if (!passport) {
    return res.status(404).json({ error: `unknown agent ${agentId} — register it with POST /v1/agents` });
  }
  if (!req.account.admin && passport.account_id && passport.account_id !== req.account.id) {
    return res.status(403).json({ error: "this agent belongs to another account" });
  }

  // Free-tier cap: block writes once a free org exceeds its monthly action
  // allowance (admin keys and non-free plans are exempt). This is the paywall.
  if (ENFORCE_FREE_CAP && !req.account.admin) {
    const acct = await store.getAccount(req.account.id);
    if (acct && (acct.plan || "free") === "free") {
      const used = await store.accountMonthActions(req.account.id);
      if (used >= FREE_MONTHLY_CAP) {
        return res.status(402).json({
          error: "free monthly limit reached",
          limit: FREE_MONTHLY_CAP,
          used,
          upgrade: "https://acta-1.vercel.app/pricing",
        });
      }
    }
  }

  const idemKey = req.get("idempotency-key");
  const ik = idemKey ? `${agentId}:${idemKey}` : null;
  if (ik && _idem.has(ik)) return res.status(200).json(_idem.get(ik));

  const params = b.params && typeof b.params === "object" ? b.params : {};
  const decision = evaluate(passport.scopes, String(b.action), params);
  const result = decision.allowed ? "allowed" : "blocked";

  const last = await store.lastReceipt(agentId);
  const core = {
    seq: last ? last.seq + 1 : 0,
    passportId: agentId,
    action: String(b.action),
    params: Object.keys(params).length ? params : null,
    result,
    reason: decision.reason,
    prevHash: last ? last.hash : GENESIS,
    ts: new Date().toISOString(),
  };
  const hash = hashReceipt(core);
  const receipt = { ...core, hash, sig: signHashHex(hash) };

  await store.appendReceipt(receipt);
  await store.bumpUsage(agentId, result);

  const out = { ok: true, seq: receipt.seq, hash: receipt.hash, result, reason: decision.reason };
  if (ik) { _idem.set(ik, out); if (_idem.size > 5000) _idem.delete(_idem.keys().next().value); }
  res.status(201).json(out);
});

// Public: an agent's passport + full log.
app.get("/a/:id", async (req, res) => {
  const stored = await store.getPassport(req.params.id);
  if (!stored) return res.status(404).json({ error: "passport not found" });
  const { account_id, ...passport } = stored; // never expose the owning account
  const receipts = await store.getReceipts(req.params.id);
  const usage = await store.getUsage(req.params.id);
  res.json({ passport, usage, receipts });
});

// Public: verify the chain.
app.get("/v1/passports/:id/verify", async (req, res) => {
  const passport = await store.getPassport(req.params.id);
  if (!passport) return res.status(404).json({ error: "passport not found" });
  const receipts = await store.getReceipts(req.params.id);
  res.json(verifyChain(receipts, passport));
});

app.listen(PORT, () => {
  console.log(`Acta ledger on :${PORT} (store: ${store.kind})`);
  console.log(`Admin key(s): ${[...ADMIN_KEYS].join(", ")}`);
});
