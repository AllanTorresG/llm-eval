# Inventory

The core pieces an agent needs to work in a bound repository:

- **Issue tracker configuration:** The repo's ticket tracker (Plane, Linear, Jira, GitHub Issues, etc.) and how agents access it (MCP, CLI, or HTTP/REST operations/instructions) to track scope, decisions, and progress.
- **`.harness/` directory:** Local project context and documentation, including:
  - **Feature map:** User-facing features, business rules, and verification evidence.
  - **Graphify:** Deterministic code knowledge graph.
- **Linting rules:** Automated checks that enforce conventions instead of relying on prose.
- **`AGENTS.md` override:** Generated session entry point that routes the agent to the harness.
