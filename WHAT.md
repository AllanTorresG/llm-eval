# Harness Model

This document is the authoritative reference for how the harness orients AI coding agents. Every project home, bound `AGENTS.md`, and agent session defers to it whenever a question of authority comes up. It captures the operating model extracted from the Taos reference repository and adapted to the invisible binding contract.

## Purpose

The harness guides coding agents deterministically so code quality and structure improve over time and bugs decrease. That determinism comes from three things: one home per topic, clear authority between sources, and conventions enforced by executable checks instead of agent memory.

## Sources of Truth

Each source owns a specific kind of information. No single source is the universal truth.

| Source | Owns | Never owns |
| --- | --- | --- |
| **Issue tracker** *(Plane, Linear, Jira, GitHub Issues, etc.)* | Scope, accepted decisions, priorities, dependencies, progress, next actions, and proof of completed work | Implementation contracts or conventions (the "how") |
| **Project documentation** | Implementation contracts, engineering requirements, architecture, conventions, source maps, and deployment procedures | Execution state or progress |
| **Project code** | The final audited truth | Priority or completion claims (never infer completion just because code or a doc exists) |
| **Deterministic checks** | Every accepted convention that a rule, test, or fixture can enforce | Semantic limits that no automated check can express |
| **Memory files (`AGENTS.md`, `CLAUDE.md`, skills)** | Session entry points that route agents to the right sources | Independent authority (they always defer to project documentation for project conventions) |
| **Harness generic layer (`docs/`, `templates/`, `profiles/`)** | Operating contracts, record formats, and capability contracts shared across all bound projects | Project-specific facts, decisions, or generated per-project profiles (which live in the project home) |

### Operating Rules

- **One home per topic:** Tracker issues link to the versioned documentation they govern. Never paste raw conversation transcripts into any source.
- **Evidence before status changes:** Record proof first. A work item is only complete once its acceptance criteria are demonstrated.
- **Checks over memory:** Whenever a convention can be enforced deterministically, encode it in a check with tests in the same change. Document only the residual semantic limits that checks cannot cover.
- **Generic vs. project-specific:** The generic layer lives in the harness tool repository (`docs/`, `templates/`, `skills/`, and future `profiles/`) and is copied or rendered into each target repo's `.harness/` directory during install/refresh. Project-specific state lives directly inside `<target-repo>/.harness/` (`config.json`, `features/`, `evidence/`, `graphify-out/`)—no external binding home is required.
- **Never edit managed output:** Generated files tracked as `managed` in `.harness/MANIFEST.json` (such as bound `AGENTS.md`, `RTK.md`, `CLAUDE.local.md`, `.harness/docs/`, and `.harness/skills/`) are disposable rendered output. To update working agreements for a repo, edit `.harness/config.json` (project-specific) or the templates in the harness repo (generic) and run `harness refresh`. Direct edits to managed files are drift and will be overwritten byte-for-byte on the next refresh, while `owned` project files (`config.json`, `features/`, `evidence/`, `graphify-out/`) are always preserved.
- **Tracker-agnostic access (MCP, CLI, or HTTP/REST):** The harness never hardcodes a single issue tracker or assumes an MCP server exists. Each repository declares its tracker (`provider`, `interface`, scope, `baseUrl`, `authEnv`, `operations`, `notes`) under `tracker` in `.harness/config.json` so `AGENTS.md` tells the agent deterministically how to read, comment on, and transition issues—whether via MCP, CLI, REST/HTTP, or GraphQL.

## Invisibility Contract

The harness lives inside bound repositories, but never inside their Git history. Every bound repo has at most six kinds of untracked entries, hidden via its Git exclude file (`git rev-parse --git-path info/exclude`, which supports both standard repositories and Git worktrees):

- `AGENTS.md` — generated entry point that embeds `RTK.md`, so pi, Claude Code, and opencode all share the same shell discipline and workflow pointers from one file. *(If a target repo already tracks `AGENTS.md` in Git, the harness never modifies the tracked file; it renders `.harness/AGENTS.md` instead and points `CLAUDE.local.md` to it.)*
- `RTK.md` — shell discipline source (likewise never overwritten if already tracked in Git).
- `CLAUDE.local.md` — symlink for Claude Code pointing to the generated `AGENTS.md`.
- `.claude/skills/<harness-skill>` and `.agents/skills/<harness-skill>` — one symlink per harness skill per discovery dir (e.g. `.claude/skills/harness-work -> ../../.harness/skills/harness-work`) so Claude Code can invoke them as `/harness-*` and Agent Skills spec agents (pi, opencode) discover them natively. Each link is a `managed` manifest entry with its own line in the exclude block; a skill path the repo already tracks, or that holds anything other than the harness's own link, is skipped and never touched. `uninstall` removes the links and any `.claude/` or `.agents/` directories it leaves empty.
- `.harness/` — the local project home, containing `MANIFEST.json` (tracking every `managed` and `owned` file with SHA-256 checksums), `config.json`, managed `docs/` and `skills/`, the Feature Map (`features/`), runtime verification `evidence/`, and the deterministic Graphify output (`graphify-out/`).

Because managed files are deterministically rendered from the generic layer and `.harness/config.json`, running `harness refresh` resets any drift byte-for-byte without touching `owned` files or anything outside `MANIFEST.json`. The harness never commits, stages, or modifies tracked project files.
