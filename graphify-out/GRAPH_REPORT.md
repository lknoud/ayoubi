# Graph Report - ayoubi  (2026-12-05)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 12 nodes · 14 edges · 4 communities (3 shown, 1 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 38,881 input · 63 output

## Graph Freshness
- Built from commit: `914c587d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Firecrawl MCP Server
- Perplexity MCP Server
- Context7 MCP Config
- Playwright MCP Server

## God Nodes (most connected - your core abstractions)
1. `firecrawl` - 4 edges
2. `perplexity` - 4 edges
3. `npx` - 4 edges
4. `context7` - 3 edges
5. `playwright` - 3 edges
6. `FIRECRAWL_API_KEY` - 1 edges
7. `firecrawl-mcp` - 1 edges
8. `PERPLEXITY_API_KEY` - 1 edges
9. `@perplexity-ai/mcp-server` - 1 edges
10. `@upstash/context7-mcp` - 1 edges

## Surprising Connections (you probably didn't know these)
- `firecrawl` --references--> `npx`  [EXTRACTED]
  .mcp.json → .mcp.json  _Bridges community 0 → community 3_
- `perplexity` --references--> `npx`  [EXTRACTED]
  .mcp.json → .mcp.json  _Bridges community 1 → community 3_
- `context7` --references--> `npx`  [EXTRACTED]
  .mcp.json → .mcp.json  _Bridges community 2 → community 3_

## Import Cycles
- None detected.

## Communities (4 total, 1 thin omitted)

### Community 0 - "Firecrawl MCP Server"
Cohesion: 0.67
Nodes (3): FIRECRAWL_API_KEY, firecrawl, firecrawl-mcp

### Community 1 - "Perplexity MCP Server"
Cohesion: 0.67
Nodes (3): PERPLEXITY_API_KEY, perplexity, @perplexity-ai/mcp-server

### Community 3 - "Playwright MCP Server"
Cohesion: 0.67
Nodes (3): npx, playwright, @playwright/mcp

## Knowledge Gaps
- **6 isolated node(s):** `FIRECRAWL_API_KEY`, `firecrawl-mcp`, `PERPLEXITY_API_KEY`, `@perplexity-ai/mcp-server`, `@upstash/context7-mcp` (+1 more)
  These have ≤1 connection - possible missing edges. (Counts symbols only; 6 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `firecrawl` connect `Firecrawl MCP Server` to `Context7 MCP Config`, `Playwright MCP Server`?**
  _High betweenness centrality (0.350) - this node is a cross-community bridge._
- **What connects `FIRECRAWL_API_KEY`, `firecrawl-mcp`, `PERPLEXITY_API_KEY` to the rest of the system?**
  _6 weakly-connected nodes found - possible missing edges._
- **Why does `perplexity` connect `Perplexity MCP Server` to `Context7 MCP Config`, `Playwright MCP Server`?**
  _High betweenness centrality (0.350) - this node is a cross-community bridge._
- **Why does `npx` connect `Playwright MCP Server` to `Firecrawl MCP Server`, `Perplexity MCP Server`, `Context7 MCP Config`?**
  _High betweenness centrality (0.336) - this node is a cross-community bridge._