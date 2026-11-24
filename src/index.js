// @actahq/agent — the guardrail layer for AI agents.
//
// Quickstart:
//
//   import { Acta } from "@actahq/agent";
//
//   const agent = Acta.register({
//     name: "ShopPilot",
//     owner: "Northwind Commerce",
//     scopes: ["read:catalog", "write:cart", "charge:payments <= $500"],
//   });
//
//   await agent.act("charge:payments", { amount: 420 }); // -> allowed, receipt on the ledger
//   await agent.act("charge:payments", { amount: 900 }); // -> blocked (exceeds limit)
//
//   agent.verify(); // -> { ok: true } : the chain is intact and signed

export { Acta, Agent, ScopeError } from "./agent.js";
export { LocalLedger } from "./ledger.js";
export { verifyChain, hashReceipt } from "./receipt.js";
export { evaluate, parseScope } from "./policy.js";
export { mintPassport, publicKeyOf, publicView } from "./passport.js";
