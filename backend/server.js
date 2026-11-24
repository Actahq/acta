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
import { createStore } from "./store/index.js";
import { checkReceipt, verifyChain } from "./verify.js";
import { seedStore } from "./seed-data.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 4000;

// MVP auth: comma-separated keys in API_KEYS (default "devkey" for local runs).
const API_KEYS = new Set((process.env.API_KEYS || "devkey").split(",").map((s) => s.trim()).filter(Boolean));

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

function requireKey(req, res, next) {
  const auth = req.get("authorization") || "";
  const key = auth.replace(/^Bearer\s+/i, "").trim();
  if (!API_KEYS.has(key)) return res.status(401).json({ error: "missing or invalid API key" });
  next();
}

app.get("/healthz", (_req, res) => res.json({ ok: true, store: store.kind }));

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
  await store.putPassport({
    id: p.id, name: p.name, owner: p.owner, scopes: p.scopes,
    publicKey: p.publicKey, createdAt: p.createdAt || new Date().toISOString(),
  });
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

  const last = await store.lastReceipt(r.passportId);
  const check = checkReceipt(r, passport, last);
  if (!check.ok) return res.status(check.code).json({ error: check.reason });

  await store.appendReceipt(r);
  await store.bumpUsage(r.passportId, r.result);
  res.status(201).json({ ok: true, seq: r.seq, hash: r.hash });
});

// Public: an agent's passport + full log.
app.get("/a/:id", async (req, res) => {
  const passport = await store.getPassport(req.params.id);
  if (!passport) return res.status(404).json({ error: "passport not found" });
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
  console.log(`API key(s): ${[...API_KEYS].join(", ")}`);
});
