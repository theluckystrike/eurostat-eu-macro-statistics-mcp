# eurostat-eu-macro-statistics-mcp

Live European Union and Euro Area macroeconomic statistics including HICP inflation, quarterly real GDP growth, monthly unemployment rates, general government gross debt, and custom Eurostat dataset queries over Model Context Protocol (MCP). European macro analysts, treasury teams, and FinTech engineers can query `ec.europa.eu/eurostat` directly with zero API keys and zero sign-up. It works right out of the box.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://eurostat-eu-macro-statistics-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `get_eu_inflation_hicp` | Fetch monthly HICP annual inflation rates (`prc_hicp_manr`) by geography and COICOP category |
| `get_eu_gdp_growth` | Retrieve quarterly seasonally adjusted real GDP growth (`namq_10_gdp`) QoQ or YoY |
| `get_eu_unemployment` | Query monthly seasonally adjusted unemployment rates (`une_rt_m`) by geography, sex, and age group |
| `get_eu_government_debt` | Retrieve annual general government gross debt as percent of GDP (`gov_10dd_edpt1`) |
| `query_eurostat_dataset` | Run a custom query against any public Eurostat Statistics 1.0 dataset with automatic JSON-stat decoding |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "eurostat-eu-macro-statistics": {
      "url": "https://eurostat-eu-macro-statistics-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream request to `ec.europa.eu` sends a clear `User-Agent` header (`McpStamp-Eurostat/1.0 (hello@mcpstamp.com)`). Cloudflare edge caching applies only to HTTP 2xx responses, so upstream errors don't stick in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` cleanly to `2025-11-25`.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.eurostat-eu-macro-statistics-mcp) with hosted commercial servers and priority endpoints.
