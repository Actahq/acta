// seed-data.js — demo fixtures + a helper to populate a store with real,
// signed, chain-verified passports and receipts. Shared by the boot-time
// seeder (server.js, when SEED=true) and the HTTP seeder (seed.js).

import { Acta } from "../src/index.js";

export const fixtures = [
  { name: "ShopPilot",    owner: "Northwind Commerce", scopes: ["read:catalog", "write:cart", "charge:payments <= $500"],
    acts: [["read:catalog",{q:"headphones"}], ["write:cart",{sku:"SKU-8831"}], ["charge:payments",{amount:420}], ["charge:payments",{amount:900}]] },
  { name: "InboxZero",    owner: "Flowmail Inc.", scopes: ["read:email", "send:email", "label:email"],
    acts: [["read:email",{box:"primary"}], ["label:email",{n:38}], ["send:email",{to:1}], ["delete:email",{all:true}]] },
  { name: "DeployBot",    owner: "Forge Labs", scopes: ["read:repo", "write:repo", "deploy:staging"],
    acts: [["read:repo",{}], ["deploy:staging",{build:4471}], ["deploy:production",{build:4471}]] },
  { name: "LedgerClerk",  owner: "Abacus Fintech", scopes: ["read:ledger", "post:journal-entry"],
    acts: [["read:ledger",{}], ["post:journal-entry",{je:"JE-20481"}]] },
  { name: "ScrapeDaemon", owner: "(unclaimed)", scopes: ["web:fetch", "web:crawl"],
    acts: [["web:fetch",{url:"example.com"}], ["write:database",{}], ["charge:payments",{amount:50}]] },
];

// Write fixtures straight into a store (used at boot). Receipts are minted and
// signed by the SDK, so the chain is valid just as if agents had posted them.
export async function seedStore(store) {
  let passports = 0, receipts = 0;
  for (const f of fixtures) {
    const agent = Acta.register({ name: f.name, owner: f.owner, scopes: f.scopes });
    await store.putPassport(agent.publicPassport);
    passports++;
    for (const [action, params] of f.acts) {
      const { receipt } = agent.act(action, params);
      await store.appendReceipt(receipt);
      await store.bumpUsage(receipt.passportId, receipt.result);
      receipts++;
    }
  }
  return { passports, receipts };
}
