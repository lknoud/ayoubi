# Graph Report - ayoubi  (2026-12-05)

## Corpus Check
- Corpus is ~129 words - fits in a single context window. You may not need a graph.

## Summary
- 13 nodes · 15 edges · 4 communities
- Extraction: 93% EXTRACTED · 7% INFERRED · 0% AMBIGUOUS · INFERRED: 1 edges (avg confidence: 0.65)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Project Root and Playwright
- Firecrawl MCP Server
- Perplexity MCP Server
- Context7 MCP Config

## God Nodes (most connected - your core abstractions)
1. `npx` - 4 edges
2. `firecrawl` - 4 edges
3. `perplexity` - 4 edges
4. `playwright` - 3 edges
5. `context7` - 3 edges
6. `@playwright/mcp` - 1 edges
7. `@upstash/context7-mcp` - 1 edges
8. `firecrawl-mcp` - 1 edges
9. `FIRECRAWL_API_KEY` - 1 edges
10. `@perplexity-ai/mcp-server` - 1 edges

## Surprising Connections (you probably didn't know these)
- `playwright` --references--> `npx`  [EXTRACTED]
  .mcp.json → .mcp.json  _Bridges community 0 → community 3_
- `firecrawl` --references--> `npx`  [EXTRACTED]
  .mcp.json → .mcp.json  _Bridges community 3 → community 1_
- `perplexity` --references--> `npx`  [EXTRACTED]
  .mcp.json → .mcp.json  _Bridges community 3 → community 2_

## Import Cycles
- None detected.

## Communities (4 total, 0 thin omitted)

### Community 0 - "Project Root and Playwright"
Cohesion: 0.50
Nodes (3): playwright, @playwright/mcp, ayoubi (project README)

### Community 1 - "Firecrawl MCP Server"
Cohesion: 0.67
Nodes (3): FIRECRAWL_API_KEY, firecrawl, firecrawl-mcp

### Community 2 - "Perplexity MCP Server"
Cohesion: 0.67
Nodes (3): PERPLEXITY_API_KEY, perplexity, @perplexity-ai/mcp-server

### Community 3 - "Context7 MCP Config"
Cohesion: 0.67
Nodes (3): npx, context7, @upstash/context7-mcp

## Knowledge Gaps
- **7 isolated node(s):** `@playwright/mcp`, `@upstash/context7-mcp`, `firecrawl-mcp`, `FIRECRAWL_API_KEY`, `@perplexity-ai/mcp-server` (+2 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 7 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `firecrawl` connect `Firecrawl MCP Server` to `Project Root and Playwright`, `Context7 MCP Config`?**
  _High betweenness centrality (0.326) - this node is a cross-community bridge._
- **What connects `@playwright/mcp`, `@upstash/context7-mcp`, `firecrawl-mcp` to the rest of the system?**
  _7 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Why does `perplexity` connect `Perplexity MCP Server` to `Project Root and Playwright`, `Context7 MCP Config`?**
  _High betweenness centrality (0.326) - this node is a cross-community bridge._
- **Why does `npx` connect `Context7 MCP Config` to `Project Root and Playwright`, `Firecrawl MCP Server`, `Perplexity MCP Server`?**
  _High betweenness centrality (0.280) - this node is a cross-community bridge._