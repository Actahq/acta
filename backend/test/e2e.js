// e2e.js — exercises the live ledger over HTTP. Start the server first:
//   node server.js   (in another shell)   then:   node test/e2e.js
import { Acta } from "../../src/index.js";

const API = process.env.API || "http://localhost:4000";
const KEY = process.env.KEY || "devkey";
const H = { "content-type": "application/json", authorization: "Bearer " + KEY };
let pass = 0, fail = 0;
const check = (name, cond) => { console.log((cond ? "  ✓ " : "  ✗ ") + name); cond ? pass++ : fail++; };
const post = (path, body, key = KEY) =>
  fetch(API + path, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + key }, body: JSON.stringify(body) });

// Build an agent locally (keys stay client-side).
const agent = Acta.register({
  name: "ShopPilot",
  owner: "Northwind Commerce",
  scopes: ["read:catalog", "write:cart", "charge:payments <= $500"],
});
const id = agent.passport.id;
console.log("Agent:", id);

// 0. auth is enforced
const noauth = await post("/v1/passports", agent.publicPassport, "wrongkey");
check("writes require a valid API key", noauth.status === 401);

// 1. publish the passport
const pub = await post("/v1/passports", agent.publicPassport);
check("passport published (201)", pub.status === 201);

// 2. generate a chain locally, then submit each receipt in order
agent.act("read:catalog", { q: "headphones" });
agent.act("write:cart", { sku: "SKU-8831" });
agent.act("charge:payments", { amount: 420 });   // allowed
agent.act("charge:payments", { amount: 900 });    // blocked (logged)
agent.act("export:customers", {});                 // blocked (logged)
const chain = agent.ledger.byPassport(id);

let allAccepted = true;
for (const r of chain) {
  const res = await post("/v1/receipts", r);
  if (res.status !== 201) allAccepted = false;
}
check("all 5 receipts accepted in order", allAccepted);

// 3. a forged receipt (contents changed after signing) is rejected
const forged = { ...chain[2], action: "charge:payments", params: { amount: 5 } };
const fRes = await post("/v1/receipts", forged);
check("tampered receipt rejected (400)", fRes.status === 400);

// 4. an out-of-order / replayed receipt is rejected
const replay = await post("/v1/receipts", chain[2]);
check("replayed/out-of-order receipt rejected (409)", replay.status === 409);

// 5. a receipt signed by a DIFFERENT passport's key is rejected
const intruder = Acta.register({ name: "x", owner: "x", scopes: ["*"] });
intruder.act("charge:payments", { amount: 1 });
const stolen = { ...intruder.ledger.byPassport(intruder.passport.id)[0], passportId: id, seq: chain.length, prevHash: chain[chain.length - 1].hash };
const sRes = await post("/v1/receipts", stolen);
check("receipt with wrong signature rejected (400)", sRes.status === 400);

// 6. public lookup shows exactly the 5 stored actions
const look = await fetch(API + "/a/" + id).then((r) => r.json());
check("public lookup returns 5 receipts", look.receipts.length === 5);
check("usage counted 3 allowed / 2 blocked", look.usage.allowed === 3 && look.usage.blocked === 2);

// 7. public verify says the chain is intact
const v = await fetch(API + "/v1/passports/" + id + "/verify").then((r) => r.json());
check("public verify: chain intact", v.ok === true);

console.log(`\n${pass} passed, ${fail} failed.`);
process.exit(fail ? 1 : 0);
