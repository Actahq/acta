# @actahq/ledger — backend

Receives signed receipts from agents, **verifies the hash chain before storing** (rejects anything forged, replayed, or out of order), and serves the public ledger.

## Run it — two ways

### 1. Local, zero database (fastest for dev)
```bash
cd backend
npm install
npm start          # -> http://localhost:4000  (in-memory store)
```
Open http://localhost:4000 to browse the ledger UI.

### 2. Production-like, with Postgres (one command, from repo root)
```bash
docker compose up        # starts Postgres + the API, schema auto-applied
```
The API comes up on :4000 using Postgres. Data persists in the `pgdata` volume.

To point the API at your own Postgres instead, set `DATABASE_URL` and run `npm start`.

## Prove it works
With the server running:
```bash
npm run e2e        # publishes a passport, submits a chain, and confirms
                   # forged / replayed / wrong-signature receipts are REJECTED
```

## Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/v1/passports` | API key | Publish an agent's public passport |
| POST | `/v1/receipts` | API key | Submit a signed receipt (chain-verified) |
| GET | `/a/:passportId` | public | Passport + full action log (JSON) |
| GET | `/v1/passports/:id/verify` | public | Chain integrity check |
| GET | `/healthz` | public | Liveness |
| GET | `/` | public | Browsable ledger UI |

Auth is a bearer API key for MVP (`API_KEYS` env, default `devkey`). Real per-account key management is the next step — the `accounts`/keys model goes in `schema.sql`.

## Connect the SDK to it
```js
import { Acta, LocalLedger } from "@actahq/agent";

const agent = Acta.register({
  name: "ShopPilot",
  owner: "Northwind Commerce",
  scopes: ["read:catalog", "charge:payments <= $500"],
  ledger: new LocalLedger({
    endpoint: "http://localhost:4000",   // the ledger API
    apiKey: "devkey",
  }),
});
// The passport is published automatically; every agent.act(...) mirrors to the ledger.
```

## What a dev should build next
1. **Accounts + API keys** (replace the env-key MVP) — tables already sketched in `schema.sql`.
2. **Billing**: meter from the `usage` table into Stripe (per active agent + per action).
3. **Merkle checkpoints**: periodically publish a signed root so integrity is provable without trusting the server.
4. **Rate limiting / ingest queue** once write volume climbs (Redis or a managed queue).
