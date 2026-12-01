# Inventory

The core pieces an agent needs to work in a bound repository:

- **Linear MCP & teams:** The Linear teams (and optional project) that track scope, decisions, and progress for the repo.
- **`.harness/` directory:** Local project context and documentation, including:
  - **Feature map:** User-facing features, business rules, and verification evidence.
  - **Graphify:** Deterministic code knowledge graph.
- **Linting rules:** Automated checks that enforce conventions instead of relying on prose.
- **`AGENTS.md` override:** Generated session entry point that routes the agent to the harness.
