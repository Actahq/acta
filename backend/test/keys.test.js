// keys.test.js — per-account API keys + passport ownership. Run against a
// running server:  PORT=4200 node server.js  then  API=http://localhost:4200 node test/keys.test.js
import { Acta } from "../../src/index.js";

const API = process.env.API || "http://localhost:4200";
let pass = 0, fail = 0;
const check = (n, c) => { console.log((c ? "  ✓ " : "  ✗ ") + n); c ? pass++ : fail++; };
const j = (r) => r.json();
const post = (path, body, key) => fetch(API + path, {
  method: "POST",
  headers: { "content-type": "application/json", ...(key ? { authorization: "Bearer " + key } : {}) },
  body: JSON.stringify(body || {}),
});

// two self-serve accounts
const a = await post("/v1/accounts", { name: "Alice" }).then(j);
const b = await post("/v1/accounts", { name: "Bob" }).then(j);
check("account creation returns an apiKey", !!a.apiKey && a.apiKey.startsWith("acta_sk_"));
check("two accounts get different keys", a.apiKey !== b.apiKey);

// Alice publishes a passport with her key
const alice = Acta.register({ name: "AlicePilot", owner: "Alice Co", scopes: ["read:x", "do:y"] });
check("publish with account key (201)", (await post("/v1/passports", alice.publicPassport, a.apiKey)).status === 201);

// auth is enforced
check("publish with no key rejected (401)", (await post("/v1/passports", alice.publicPassport, null)).status === 401);
check("publish with bad key rejected (401)", (await post("/v1/passports", alice.publicPassport, "acta_sk_bogus")).status === 401);

// Alice posts her first receipt
alice.act("read:x", {});
const c0 = alice.ledger.byPassport(alice.passport.id)[0];
check("owner posts own receipt (201)", (await post("/v1/receipts", c0, a.apiKey)).status === 201);

// Bob cannot write to Alice's passport (ownership)
alice.act("do:y", {});
const c1 = alice.ledger.byPassport(alice.passport.id)[1];
check("other account blocked from writing (403)", (await post("/v1/receipts", c1, b.apiKey)).status === 403);

// Alice can
check("owner posts next receipt (201)", (await post("/v1/receipts", c1, a.apiKey)).status === 201);

// public view never leaks the owning account
const look = await fetch(API + "/a/" + alice.passport.id).then(j);
check("public passport hides account_id", !!look.passport && !("account_id" in look.passport));

// admin key still works (for seeding/ops)
const adminAgent = Acta.register({ name: "AdminPilot", owner: "Ops", scopes: ["*"] });
check("admin key can publish (201)", (await post("/v1/passports", adminAgent.publicPassport, "devkey")).status === 201);

console.log(`\n${pass} passed, ${fail} failed.`);
process.exit(fail ? 1 : 0);
