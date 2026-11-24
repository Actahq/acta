# @actahq/mcp

Acta as an **MCP server**. Any MCP-capable agent host can mint a passport and record scope-enforced, tamper-evident actions through Acta.

## Add it to your agent host

Claude Desktop / Cursor (`mcpServers` config):

```json
{
  "mcpServers": {
    "acta": {
      "command": "npx",
      "args": ["-y", "@actahq/mcp"]
    }
  }
}
```

Or run it directly from this repo:

```bash
node mcp/server.js
```

## Tools it exposes

| Tool | Purpose |
|---|---|
| `acta_register` | Mint a passport for an agent (name, owner, scopes). |
| `acta_act` | Record and enforce one action. Returns `allowed` / `blocked`. |
| `acta_lookup` | Read a passport and its public ledger. |
| `acta_verify` | Check the chain is intact and signed. |

A typical loop: the agent calls `acta_register` once, then calls `acta_act` before each real action and only proceeds when `allowed` is `true`.
