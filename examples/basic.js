// examples/basic.js — what a developer sees. Run: node examples/basic.js
import { Acta } from "../src/index.js";

// 1. Register the agent — this mints its public passport.
const agent = Acta.register({
  name: "ShopPilot",
  owner: "Northwind Commerce",
  scopes: ["read:catalog", "write:cart", "charge:payments <= $500"],
});

console.log("Passport minted:", agent.passport.id, "—", agent.passport.name);
console.log("Allowed to:", agent.passport.scopes.join(", "), "\n");

// 2. The agent goes about its work. Every action is logged + checked.
agent.act("read:catalog", { query: "headphones" });
agent.act("write:cart", { sku: "SKU-8831", qty: 1 });
agent.act("charge:payments", { amount: 420, cart: "c_8831" });   // allowed
agent.act("charge:payments", { amount: 900 });                    // blocked: over limit
agent.act("export:customers", { count: 5000 });                   // blocked: not in scope

// 3. Anyone can read the public ledger for this passport.
console.log("Public ledger for", agent.passport.id + ":");
for (const r of agent.ledger.byPassport(agent.passport.id)) {
  const mark = r.result === "allowed" ? "✓" : "✗";
  console.log(`  ${mark} #${r.seq} ${r.action.padEnd(18)} ${r.result.padEnd(8)} ${r.reason}`);
  console.log(`      receipt ${r.hash.slice(0, 16)}…  prev ${r.prevHash.slice(0, 8)}…`);
}

// 4. And verify nobody edited it.
const v = agent.verify();
console.log("\nChain integrity:", v.ok ? "✓ intact and signed" : `✗ ${v.reason} at #${v.brokenAt}`);
