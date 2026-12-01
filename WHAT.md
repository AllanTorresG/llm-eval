# Harness Model

This document is the authoritative reference for how the harness orients AI coding agents. Every project home, bound `AGENTS.md`, and agent session defers to it whenever a question of authority comes up. It captures the operating model extracted from the Taos reference repository and adapted to the invisible binding contract.

## Purpose

The harness guides coding agents deterministically so code quality and structure improve over time and bugs decrease. That determinism comes from three things: one home per topic, clear authority between sources, and conventions enforced by executable checks instead of agent memory.

## Sources of Truth

Each source owns a specific kind of information. No single source is the universal truth.

| Source | Owns | Never owns |
| --- | --- | --- |
| **Plane (official MCP)** | Scope, accepted decisions, priorities, dependencies, progress, next actions, and proof of completed work | Implementation contracts or conventions (the "how") |
| **Project documentation** | Implementation contracts, engineering requirements, architecture, conventions, source maps, and deployment procedures | Execution state or progress |
| **Project code** | The final audited truth | Priority or completion claims (never infer completion just because code or a doc exists) |
| **Deterministic checks** | Every accepted convention that a rule, test, or fixture can enforce | Semantic limits that no automated check can express |
| **Memory files (`AGENTS.md`, `CLAUDE.md`, skills)** | Session entry points that route agents to the right sources | Independent authority (they always defer to project documentation for project conventions) |
| **Harness generic layer (`docs/`, `templates/`, `profiles/`)** | Operating contracts, record formats, and capability contracts shared across all bound projects | Project-specific facts, decisions, or generated per-project profiles (which live in the project home) |

### Operating Rules

- **One home per topic:** Plane work items link to the versioned documentation they govern. Never paste raw conversation transcripts into any source.
- **Evidence before status changes:** Record proof first. A work item is only complete once its acceptance criteria are demonstrated.
- **Checks over memory:** Whenever a convention can be enforced deterministically, encode it in a check with tests in the same change. Document only the residual semantic limits that checks cannot cover.
- **Generic vs. project-specific:** The generic layer lives at the harness root and is referenced by absolute path through the binding. Per-project files live in the project home. Each repo's `profiles/` directory is generated via `profiles/GENERATING.md` and is never copied across projects. [docs/traceability.md](docs/traceability.md) owns the content-class rule and the extraction record.
- **Never edit bound output:** A bound `AGENTS.md` is generated from `AGENTS.template.md` in the binding home and is disposable. To update working agreements in any bound repo, edit the source in the binding home (the template, `RTK.md`, or `llm/`) and rebind with `scaffold/llm/tools/install.ts`. Edits made directly to the bound copy are drift and will be overwritten on the next rebind.

## Invisibility Contract

The harness lives inside bound repositories, but never inside their Git history. Every bound repo has exactly four untracked entries, hidden via `.git/info/exclude`:

- `AGENTS.md` — generated entry point that embeds `RTK.md`, so pi, Claude Code, and opencode all share the same shell discipline from one file.
- `RTK.md` — shell discipline source.
- `CLAUDE.local.md` — symlink for Claude Code.
- `.harness/` — the full local install, containing docs, templates, profiles, binding docs, canonical tools, rendered per-repo configs, the knowledge graph, Graphify, the feature map, and `MANIFEST.json` (which tracks every installed file).

Because this install is rendered output from the generic layer and the curated project home, refreshing it resets any drift byte-for-byte without touching files outside `MANIFEST.json`. The harness never commits, stages, or modifies tracked project files.
