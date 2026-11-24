// seed.js — populate a live Acta ledger over HTTP (the manual alternative to
// boot-seeding). Most people won't need this: set SEED=true on the server and
// it fills itself. Use this to seed a server you don't control the env of.
//
//   API=https://acta-ledger.onrender.com KEY=your_api_key node backend/seed.js

import { Acta } from "../src/index.js";
import { fixtures } from "./seed-data.js";

const API = process.env.API || process.argv[2];
const KEY = process.env.KEY || process.argv[3];
if (!API || !KEY) {
  console.error("Usage: API=<url> KEY=<api_key> node backend/seed.js");
  process.exit(1);
}
const H = { "content-type": "application/json", authorization: "Bearer " + KEY };
const post = (path, body) => fetch(API + path, { method: "POST", headers: H, body: JSON.stringify(body) });

let published = 0, receipts = 0;
for (const f of fixtures) {
  const agent = Acta.register({ name: f.name, owner: f.owner, scopes: f.scopes });
  const pub = await post("/v1/passports", agent.publicPassport);
  if (pub.status !== 201) { console.error(`! passport ${f.name}:`, await pub.text()); continue; }
  published++;
  for (const [action, params] of f.acts) {
    const res = await post("/v1/receipts", agent.act(action, params).receipt);
    if (res.status === 201) receipts++;
  }
  console.log(`  ✓ ${agent.passport.id}  ${f.name.padEnd(13)} → ${API}/a/${agent.passport.id}`);
}
console.log(`\nSeeded ${published} passports, ${receipts} receipts. Feed: ${API}/v1/recent`);
