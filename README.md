# Acta

**Give every AI agent a verifiable passport and a tamper-evident, public action log.**

AI agents are already moving money, sending email, and shipping code on their own. Acta is the guardrail layer that sits at the chokepoint every agent action passes through: it checks the action against what the agent is *allowed* to do, blocks what's out of scope, and writes a signed, hash-chained receipt that anyone can audit.

> If an agent won't show its receipts, don't trust it.

---

## Install

```bash
npm install @actahq/agent
```

## Quickstart

```js
import { Acta } from "@actahq/agent";

// 1. Register the agent — mints its public passport.
const agent = Acta.register({
  name: "ShopPilot",
  owner: "Northwind Commerce",
  scopes: ["read:catalog", "write:cart", "charge:payments <= $500"],
});

// 2. Every action is scope-checked and logged.
agent.act("charge:payments", { amount: 420 }); // -> allowed
agent.act("charge:payments", { amount: 900 }); // -> blocked (over limit)
agent.act("export:customers", {});             // -> blocked (not in scope)

// 3. Verify nobody edited the log.
agent.verify(); // -> { ok: true, reason: "intact" }
```

Run the full example: `npm run example`. Run the tests: `npm test`.

---

## How it works

Three moving parts:

1. **Passport** — a signed identity for the agent: who owns it and exactly what it may do. Each passport carries an ed25519 keypair; the public key is shared openly so the log can be verified by anyone.
2. **Policy** — deny-by-default scope enforcement. Actions outside the declared scopes are blocked at the gate, in real time, not explained away later.
3. **Receipts** — every action (allowed *or* blocked) becomes a receipt that embeds the hash of the previous one. Edit or remove any past receipt and every hash after it stops matching, so tampering is detectable.

### Scope grammar

| Scope | Grants |
|---|---|
| `read:catalog` | exactly that action |
| `read:*` | any action beginning `read:` |
| `*` | any action |
| `charge:payments <= $500` | the action, with an upper limit on `params.amount` |

---

## Three ways to integrate

Acta meets your agent wherever it lives:

- **SDK** — `npm install @actahq/agent`, wrap your tool calls (this repo, `src/`).
- **MCP server** — drop it into any MCP host so the agent records actions through Acta (`mcp/`). See [`mcp/README.md`](./mcp/README.md).
- **Git** — clone and self-host the whole layer.

### Wrapping a tool

```js
const charge = agent.wrap("charge:payments", async ({ amount, cart }) => {
  return paymentProvider.charge(amount, cart); // only runs if in scope
});

await charge({ amount: 420, cart: "c_8831" }); // logged + allowed
await charge({ amount: 900 });                  // throws ScopeError, logged as blocked
```

---

## The public ledger

Point the ledger at your Acta service and every receipt is mirrored to the open ledger, where anyone can look up a passport and see the agent's full history:

```js
import { Acta, LocalLedger } from "@actahq/agent";

const ledger = new LocalLedger({
  file: "./ledger.jsonl",             // local, append-only
  endpoint: "https://acta.dev", // public ledger (mirror)
});

const agent = Acta.register({ name, owner, scopes, ledger });
```

The agent never blocks on the ledger — mirroring is fire-and-forget and offline-first.

---

## Repo layout

```
src/        core SDK (@actahq/agent) — passport, policy, receipts, ledger
mcp/        MCP server (@actahq/mcp) — plug into any agent host
backend/    ledger API (@actahq/ledger) — ingest + public lookup + verify
examples/   runnable basic example
test/       SDK smoke test
docker-compose.yml   Postgres + API, one command
```

## The backend

The hosted ledger lives in [`backend/`](./backend). It runs with **no database** by default (in-memory) so you can `npm start` and see it immediately, and switches to **Postgres** via `docker compose up`. It verifies every receipt's hash, signature, and chain position before storing — forged, replayed, or out-of-order receipts are rejected. See [`backend/README.md`](./backend/README.md).

```bash
cd backend && npm install && npm start   # http://localhost:4000
```

## Status

Early and open. The SDK, MCP server, and ledger backend all run today (the backend against in-memory or Postgres). Next up: per-account API keys, Stripe metering, Merkle checkpoints, and the hosted reputation feed. Contributions welcome.

## License

MIT — see [LICENSE](./LICENSE).
