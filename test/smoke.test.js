// Minimal smoke test — run with: node test/smoke.test.js
import { Acta } from "../src/index.js";
import assert from "node:assert";

let passed = 0;
const ok = (name, cond) => { assert.ok(cond, name); console.log("  ✓", name); passed++; };

const agent = Acta.register({
  name: "ShopPilot",
  owner: "Northwind Commerce",
  scopes: ["read:catalog", "write:cart", "charge:payments <= $500"],
});

// 1. passport minted
ok("passport has an id", /^AC-[0-9A-F]{6}$/.test(agent.passport.id));
ok("passport is publicly shareable without the key", !("privateKey" in agent.publicPassport));

// 2. in-scope action allowed
const a = agent.act("charge:payments", { amount: 420 });
ok("in-scope payment allowed", a.allowed === true && a.receipt.result === "allowed");

// 3. over-limit action blocked
const b = agent.act("charge:payments", { amount: 900 });
ok("over-limit payment blocked", b.allowed === false && /exceeds limit/.test(b.reason));

// 4. undeclared action blocked (deny-by-default)
const c = agent.act("delete:database", {});
ok("undeclared action blocked", c.allowed === false && /no scope/.test(c.reason));

// 5. wildcard scope
const reader = Acta.register({ name: "Reader", owner: "Acme", scopes: ["read:*"] });
ok("wildcard allows read:anything", reader.act("read:emails").allowed === true);
ok("wildcard denies write", reader.act("write:emails").allowed === false);

// 6. chain verifies intact
ok("chain verifies as intact", agent.verify().ok === true);

// 7. tampering is detected
const chain = agent.ledger.byPassport(agent.passport.id);
chain[0].params = { amount: 1 }; // forge the first receipt
const forged = Acta.verifyChain(chain, agent.passport);
ok("tampering is detected", forged.ok === false && forged.brokenAt === 0);

console.log(`\n${passed}/${passed} checks passed.`);
