#!/usr/bin/env node
// Acta MCP server.
//
// Drop this into any MCP-capable agent host (Claude Desktop, Cursor, your own
// runtime) and the agent can mint a passport and record every action it takes
// through Acta — scope-enforced and tamper-evident.
//
// Config example (Claude Desktop / Cursor mcpServers):
//   {
//     "mcpServers": {
//       "acta": { "command": "npx", "args": ["-y", "@actahq/mcp"] }
//     }
//   }
//
// In the monorepo this imports the SDK by relative path; when published it
// imports "@actahq/agent".

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { Acta } from "../src/index.js";

// One registry of agents for the life of this server process.
const agents = new Map(); // passportId -> Agent

const server = new McpServer({ name: "acta", version: "0.1.0" });

const text = (obj) => ({ content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }] });

// 1. Mint a passport for an agent.
server.tool(
  "acta_register",
  {
    name: z.string().describe("The agent's name, e.g. ShopPilot"),
    owner: z.string().describe("Who is accountable for the agent"),
    scopes: z.array(z.string()).describe('Allowed actions, e.g. ["read:catalog","charge:payments <= $500"]'),
  },
  async ({ name, owner, scopes }) => {
    const agent = Acta.register({ name, owner, scopes });
    agents.set(agent.passport.id, agent);
    return text({
      passportId: agent.passport.id,
      message: `Passport minted for ${name}. Record actions with acta_act using this passportId.`,
      passport: agent.publicPassport,
    });
  }
);

// 2. Record (and enforce) an action.
server.tool(
  "acta_act",
  {
    passportId: z.string().describe("The passport id returned by acta_register"),
    action: z.string().describe('The action, e.g. "charge:payments"'),
    params: z.record(z.any()).optional().describe('Action parameters, e.g. { "amount": 420 }'),
  },
  async ({ passportId, action, params }) => {
    const agent = agents.get(passportId);
    if (!agent) return text({ error: `No agent registered for ${passportId}. Call acta_register first.` });
    const { allowed, reason, receipt } = agent.act(action, params || {});
    return text({
      allowed,
      result: receipt.result,
      reason,
      receipt: { seq: receipt.seq, hash: receipt.hash, ts: receipt.ts },
      note: allowed ? "Action permitted. Proceed." : "Action BLOCKED by scope. Do not proceed.",
    });
  }
);

// 3. Look up a passport and its public ledger.
server.tool(
  "acta_lookup",
  { passportId: z.string() },
  async ({ passportId }) => {
    const agent = agents.get(passportId);
    if (!agent) return text({ error: `No agent registered for ${passportId}.` });
    const log = agent.ledger.byPassport(passportId).map((r) => ({
      seq: r.seq, action: r.action, result: r.result, reason: r.reason, ts: r.ts, hash: r.hash.slice(0, 16) + "…",
    }));
    return text({ passport: agent.publicPassport, actions: log });
  }
);

// 4. Verify the chain is intact and signed.
server.tool(
  "acta_verify",
  { passportId: z.string() },
  async ({ passportId }) => {
    const agent = agents.get(passportId);
    if (!agent) return text({ error: `No agent registered for ${passportId}.` });
    return text(agent.verify());
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("Acta MCP server running on stdio.");
