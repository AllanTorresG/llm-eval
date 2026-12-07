# Harness Operating Model

This file is copied into `.harness/docs/operating-model.md` as a managed reference.

## Sources of Truth

| Source | Owns | Never owns |
| --- | --- | --- |
| **Issue tracker** *(Plane, Linear, Jira, GitHub Issues, etc.)* | Scope, accepted decisions, priorities, dependencies, progress, next actions, proof of completed work | Implementation conventions |
| **Project documentation** | Architecture, engineering contracts, conventions, deployment procedures | Execution state or progress |
| **Project code** | Audited runtime truth | Priority or completion claims |
| **Deterministic checks** | Every accepted convention enforceable via lint, types, tests, or fixtures | Purely semantic limits |
| **Memory files (`AGENTS.md`, skills)** | Session routing and workflow entry points | Independent authority over project docs |
| **`.harness/` project home** | Local config, Feature Map, Graphify graph, verification evidence, managed docs/skills | Git-tracked project history |

## Non-Negotiable Rules

1. **One home per topic:** Link tracker issues to docs/features instead of duplicating prose or pasting raw transcripts.
2. **Evidence before status changes:** Record proof (test output, screenshots, videos) before moving a tracker issue to the next review/testing/done status. Visual evidence must also be **shown inline** in the conversation for the human (`harness evidence display` records the receipt; `harness doctor` fails without it).
3. **Checks over prose (Inverted Pyramid):** When a rule is violated repeatedly, encode it as a linter/type/test check with a prescriptive error message and remove existing bad copies from the codebase.
4. **Never edit managed output directly:** Update `.harness/config.json` (or templates in the harness tool repo) and run `harness refresh`.
5. **Invisibility:** Never stage, commit, or add `.harness/`, `AGENTS.md` (when unmanaged by repo Git), `RTK.md`, or `CLAUDE.local.md`.
6. **Tracker-agnostic access (MCP, CLI, or HTTP/REST):** Use the interface and instructions configured under `tracker` in `.harness/config.json` (rendered in `AGENTS.md`). When a tracker does not expose an MCP server—or MCP is unavailable—follow its configured CLI, REST/HTTP, or GraphQL commands instead of blocking on MCP setup.
