# Harness Operating Model

This file is copied into `.harness/docs/operating-model.md` as a managed reference.

## Sources of Truth

| Source | Owns | Never owns |
| --- | --- | --- |
| **Issue tracker** *(Plane, Linear, Jira, GitHub Issues, etc.)* | Scope, accepted decisions, priorities, dependencies, progress, next actions | Implementation conventions, verification evidence (that lives in the session + `.harness/evidence/`; linking it in the tracker is optional and human-decided) |
| **Project documentation** | Architecture, engineering contracts, conventions, deployment procedures | Execution state or progress |
| **Project code** | Audited runtime truth | Priority or completion claims |
| **Deterministic checks** | Every accepted convention enforceable via lint, types, tests, or fixtures | Purely semantic limits |
| **Memory files (`AGENTS.md`, skills)** | Session routing and workflow entry points | Independent authority over project docs |
| **`.harness/` project home** | Local config, Feature Map, Graphify graph, verification evidence, managed docs/skills | Git-tracked project history |

## Non-Negotiable Rules

1. **One home per topic:** Link tracker issues to docs/features instead of duplicating prose or pasting raw transcripts.
2. **Evidence delivered in the session:** Record proof (test output, screenshots, videos) and deliver it **in the conversation** — captured, rendered inline for the human (`harness evidence display` records the receipt), recapped from the manifest — before claiming completion; `harness evidence gate <slug>` enforces this mechanically. Proof that cannot be captured is recorded as an explicit block (`harness evidence block --reason`), never improvised. Tracker comments and state moves are optional and human-decided.
3. **Checks over prose (Inverted Pyramid):** When a rule is violated repeatedly, encode it as a linter/type/test check with a prescriptive error message and remove existing bad copies from the codebase.
4. **Never edit managed output directly:** Update `.harness/config.json` (or templates in the harness tool repo) and run `harness refresh`.
5. **Invisibility:** Never stage, commit, or add `.harness/`, `AGENTS.md` (when unmanaged by repo Git), `RTK.md`, or `CLAUDE.local.md`.
6. **Tracker-agnostic access (MCP, CLI, or HTTP/REST):** Use the interface and instructions configured under `tracker` in `.harness/config.json` (rendered in `AGENTS.md`). When a tracker does not expose an MCP server—or MCP is unavailable—follow its configured CLI, REST/HTTP, or GraphQL commands instead of blocking on MCP setup.
7. **QA / exploration has a home (`harness-qa`):** Exploratory testing, dogfooding, bug-hunts, and coverage sweeps run under `harness-qa`, not as ad-hoc tool use. The runtime verification tool (e.g. `agent-browser`) is the instrument inside the harness, never a replacement. Every visited flow is evidenced with a passing `Q-<n>` check (a clean sweep still needs proof — "no defects" is not "nothing to file") or a defect `D-<n>`; both are captured through `harness evidence capture` into `.harness/evidence/<slug>/` (never `%TEMP%`/OS temp), shown inline with a display receipt, defects are filed as tracker issues with a severity label, and the sweep is recapped as a feature→status coverage matrix. Session scope and cleanup live in `.harness/qa/<slug>.md`.
