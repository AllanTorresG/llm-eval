# llm-eval

A lean, invisible **agent harness** designed to orient AI coding agents deterministically so that code quality and architecture improve over time while bugs and regressions decrease.

## Objective

AI coding agents are inherently non-deterministic and tend to replicate existing codebase patterns—even bad ones—over written prose rules. This project provides a portable harness and minimal skill set to constrain and guide agentic software development through deterministic mechanisms instead of relying on agent memory.

## Pair Programming Model

This harness treats the human and the AI agent as **a single pair programming pair** sharing one workstation. Every skill is a protocol of that pair, built on three rules:

- **Driver / navigator roles:** One side drives (writes code), the other navigates (reviews, asks questions, thinks strategy). The default is agent-drives, but the human can take the wheel at any point—"I write, you review"—and the agent switches to reviewer-only mode.
- **Plan before code:** After aligning on *what* and *how*, the agent shares a brief change plan (files, order, approach) and gets a quick human ok before writing any code.
- **Intermediate checkpoints:** Work is never a black box between alignment and commit. The agent surfaces failing tests for review before implementing, keeping the human in the loop at the cheapest point to change direction.
- **Evidence coupling (TDD for evidence):** Just as TDD couples design decisions to tests, every acceptance criterion gets a stable id (`AC-<n>`) that both its test and its captured evidence reference. Evidence is recorded by the tool (`harness evidence capture`), never narrated by the agent, and the closing recap is rendered from the evidence manifest and `harness doctor`—so every ✔ traces to a mechanical check, and phantom evidence fails the audit.

## Core Principles

- **Checks over prose (Inverted Pyramid):** Accepted conventions are encoded as deterministic static checks (linters, types, tests) and runtime verification (screenshots, videos, and execution evidence) rather than relying on markdown rules alone.
- **Explicit sources of truth:** Every concern has one authoritative home—Linear MCP for scope, progress, and decisions; project documentation for contracts; code as audited truth; deterministic checks for enforced conventions; and generated memory files (`AGENTS.md`) strictly as session entry points.
- **Invisible installation:** The harness installs into target repositories under `.harness/` (alongside `AGENTS.md`, `RTK.md`, and `CLAUDE.local.md`) and excludes itself via `.git/info/exclude`, never modifying or polluting tracked Git history.
- **Business + code context:** Combines a human-guided **Feature Map** (business behavior and verification criteria) with **Graphify** (deterministic code knowledge graph) and a small set of lean skills covering pre-work, in-work (TDD, Linear traceability, evidence), and post-work session audits.

## Usage

Requires [Bun](https://bun.sh) (and optionally `graphify` on `PATH` for deterministic code graphs).

```bash
# Install dependencies for the harness tool repo
bun install

# Install the harness invisibly into any Git repository
bun run src/cli.ts install /path/to/target-repo

# Non-interactive install accepting scanned defaults
bun run src/cli.ts install /path/to/target-repo --yes

# Reset managed drift after editing .harness/config.json or templates
bun run src/cli.ts refresh /path/to/target-repo [--graphify]

# Verify Git invisibility, symlinks, and MANIFEST.json integrity
bun run src/cli.ts verify /path/to/target-repo

# Audit readiness against INVENTORY.md and the Inverted Pyramid
bun run src/cli.ts doctor /path/to/target-repo

# Capture acceptance-criterion evidence (tool-written manifest; doctor verifies coupling)
bun run src/cli.ts evidence capture <feature-slug> AC-2 /path/to/target-repo -- curl -s localhost:4311/api/x
bun run src/cli.ts evidence capture <feature-slug> AC-4 /path/to/target-repo --attach shot.png -- echo visual-check

# Remove managed files (add --purge to also remove .harness/ owned files)
bun run src/cli.ts uninstall /path/to/target-repo [--purge]
```

## Workflow

The lifecycle follows a fixed flow: install once, onboard once, and gate every work session.

```text
install  →  harness-onboard  →  harness-prework  →  harness-work  →  (optional) harness-audit
```

1. **Install** (human, once per repo) — Install the harness invisibly into the target repository with `bun run src/cli.ts install /path/to/target-repo`. This creates `.harness/`, the skill symlinks, and the Git exclusions.
2. **`harness-onboard`** (agent, once) — Initial onboarding: build the glossary, configure Linear, create the initial Feature Map, and verify Graphify and deterministic checks. Can be re-run if onboarding context is incomplete.
3. **`harness-prework`** (agent, before any code changes) — Pre-work gate: verify the Feature Map and Graphify are fresh, and capture business rules for new features before implementation starts.
4. **`harness-work`** (agent, per task) — In-work execution loop for features, bugs, and refactors: read the Linear issue, cross-reference the Feature Map and Graphify, align on what and how, develop with TDD, capture evidence, and commit only with human approval.
5. **`harness-audit`** (agent, optional) — Post-work session audit. Not part of the normal flow: run **only** when the session surfaced broken rules, hacks, or recurring mistakes, and **only with explicit human approval**. Encode those failures into deterministic lint/type/test checks and remove bad copies from the codebase.

## Skills

The harness ships four skills covering the full session lifecycle. They are installed as real files under `.harness/skills/` and exposed via managed symlinks to both Claude Code (`.claude/skills/`) and Agent Skills spec agents like pi and opencode (`.agents/skills/`):

| Skill | Description |
| --- | --- |
| `harness-onboard` | Complete initial project onboarding after installing the harness—populate glossary, Linear config, initial Feature Map, and verify Graphify and deterministic checks. |
| `harness-prework` | Pre-work gate before writing code—verify Feature Map and Graphify freshness, and capture business rules for new features before implementation starts. |
| `harness-work` | Standard In-work execution loop—read the issue from the tracker, cross-reference Feature Map and Graphify, align on what and how, develop with TDD, capture `AC-<n>`-coupled evidence via the CLI, close with a doctor-rendered delivery manifest, and commit only with approval. |
| `harness-audit` | Optional Post-work session audit—review broken rules or recurring agent mistakes and encode them into deterministic lint/type/test checks while removing bad codebase copies. |

## Documentation

| Document | Purpose |
| --- | --- |
| [WHAT.md](WHAT.md) | Authoritative harness operating model, sources of truth, and invisibility contract. |
| [HOW.md](HOW.md) | Architecture layers, inverted pyramid philosophy, Feature Map & Graphify workflow, and SDLC stages. |
| [INVENTORY.md](INVENTORY.md) | Minimal inventory of core components an agent requires to operate. |
| [PLAN.md](PLAN.md) | Phased implementation plan and architectural decisions. |
