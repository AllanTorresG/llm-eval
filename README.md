# llm-eval

A lean, invisible **agent harness** designed to orient AI coding agents deterministically so that code quality and architecture improve over time while bugs and regressions decrease.

## Objective

AI coding agents are inherently non-deterministic and tend to replicate existing codebase patterns—even bad ones—over written prose rules. This project provides a portable harness and minimal skill set to constrain and guide agentic software development through deterministic mechanisms instead of relying on agent memory.

## Core Principles

- **Checks over prose (Inverted Pyramid):** Accepted conventions are encoded as deterministic static checks (linters, types, tests) and runtime verification (screenshots, videos, and execution evidence) rather than relying on markdown rules alone.
- **Explicit sources of truth:** Every concern has one authoritative home—Plane MCP for scope, progress, and decisions; project documentation for contracts; code as audited truth; deterministic checks for enforced conventions; and generated memory files (`AGENTS.md`) strictly as session entry points.
- **Invisible installation:** The harness installs into target repositories under `.harness/` (alongside `AGENTS.md`, `RTK.md`, and `CLAUDE.local.md`) and excludes itself via `.git/info/exclude`, never modifying or polluting tracked Git history.
- **Business + code context:** Combines a human-guided **Feature Map** (business behavior and verification criteria) with **Graphify** (deterministic code knowledge graph) and a small set of lean skills covering pre-work, in-work (TDD, Plane traceability, evidence), and post-work session audits.

## Documentation

| Document | Purpose |
| --- | --- |
| [WHAT.md](WHAT.md) | Authoritative harness operating model, sources of truth, and invisibility contract. |
| [HOW.md](HOW.md) | Architecture layers, inverted pyramid philosophy, Feature Map & Graphify workflow, and SDLC stages. |
| [INVENTORY.md](INVENTORY.md) | Minimal inventory of core components an agent requires to operate. |
