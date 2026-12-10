# llm-eval

A lean, invisible **agent harness** designed to orient AI coding agents deterministically so that code quality and architecture improve over time while bugs and regressions decrease.

## Objective

AI coding agents are inherently non-deterministic and tend to replicate existing codebase patterns—even bad ones—over written prose rules. This project provides a portable harness and minimal skill set to constrain and guide agentic software development through deterministic mechanisms instead of relying on agent memory.

## Pair Programming Model

This harness treats the human and the AI agent as **a single pair programming pair** sharing one workstation. Every skill is a protocol of that pair, built on three rules:

- **Driver / navigator roles:** One side drives (writes code), the other navigates (reviews, asks questions, thinks strategy). The default is agent-drives, but the human can take the wheel at any point—"I write, you review"—and the agent switches to reviewer-only mode.
- **Plan before code:** After aligning on *what* and *how*, the agent shares a brief change plan (files, order, approach) and gets a quick human ok before writing any code.
- **Intermediate checkpoints:** Work is never a black box between alignment and commit. The agent surfaces failing tests for review before implementing, keeping the human in the loop at the cheapest point to change direction.
- **Evidence coupling (TDD for evidence):** Just as TDD couples design decisions to tests, every acceptance criterion gets a stable id (`AC-<n>`) and a declared evidence type (`[exec]`/`[ui]`/`[both]`) that both its test and its captured evidence reference. Evidence is recorded by the tool (`harness evidence capture`), never narrated by the agent, and the closing recap is rendered from the evidence manifest and `harness doctor`—so every ✔ traces to a mechanical check, phantom evidence fails the audit, and executable-only logs can never stand in for a declared `[ui]` criterion.

## Core Principles

- **Checks over prose (Inverted Pyramid):** Accepted conventions are encoded as deterministic static checks (linters, types, tests) and runtime verification (screenshots, videos, and execution evidence) rather than relying on markdown rules alone.
- **Explicit sources of truth (tracker-agnostic):** Every concern has one authoritative home—the repo's configured **issue tracker** (Plane, Linear, Jira, GitHub Issues, etc.) for scope, progress, and decisions; project documentation for contracts; code as audited truth; deterministic checks for enforced conventions; and generated memory files (`AGENTS.md`) strictly as session entry points. If a tracker does not expose an MCP server, `.harness/config.json` (`tracker`) explicitly instructs the agent how to operate it via CLI, HTTP/REST, or GraphQL.
- **Invisible installation:** The harness installs into target repositories under `.harness/` (alongside `AGENTS.md`, `RTK.md`, and `CLAUDE.local.md`) and excludes itself via `.git/info/exclude`, never modifying or polluting tracked Git history.
- **Business + code context:** Combines a human-guided **Feature Map** (business behavior and verification criteria) with **Graphify** (deterministic code knowledge graph) and a small set of lean skills covering pre-work, in-work (TDD, tracker traceability, evidence), and post-work session audits.

## Usage

Requires [Bun](https://bun.sh) (and optionally [`graphify`](#installing-graphify-optional) on `PATH` for deterministic code graphs).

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
bun run src/cli.ts evidence capture <feature-slug> AC-4 /path/to/target-repo --script verify-flow.sh --attach shot.png -- ./verify-flow.sh
# ACs declared [ui]/[both] in the feature file REQUIRE a visual --attach;
bun run src/cli.ts doctor /path/to/target-repo  # full evidence matrix: AC, declared type, state, freshness

# Remove managed files (add --purge to also remove .harness/ owned files)
bun run src/cli.ts uninstall /path/to/target-repo [--purge]
```

### Releasing

Versions are git-derived (`git describe --tags --always --dirty`), so projects can detect stale
installs without any manual bump discipline. To cut a release, run the agentic release script —
it analyzes commits since the last tag, derives the semver bump from conventional-commit types
(`feat!`/`BREAKING CHANGE` → major, `feat` → minor, else patch), updates `CHANGELOG.md` and
`package.json`, commits, and tags. No npm publish: the harness ships by git clone.

```bash
bun run release --dry-run        # preview the plan (bump, version, changelog)
bun run release --yes --push     # cut and publish the tag
```

After releasing, run `harness refresh` in every project with the harness installed —
`harness doctor` now warns ("Harness version") on projects left on the previous version.

### Installing Graphify (optional)

The harness uses [Graphify](https://github.com/Graphify-Labs/graphify) for deterministic code knowledge graphs. The official PyPI package is **`graphifyy`** (double-y — other `graphify*` packages on PyPI are not affiliated); the CLI command is `graphify`. Requires Python 3.11.5–3.14 and either [uv](https://docs.astral.sh/uv/) or pipx:

```bash
# Windows (install uv first with: winget install astral-sh.uv)
uv tool install graphifyy

# Or with pipx (pip install pipx, then pipx ensurepath)
pipx install graphifyy

# Verify the CLI is on PATH
graphify --version
```

After installation the harness detects it automatically (`Bun.which("graphify")`) during `install`/`refresh` and extracts into `<target-repo>/.harness/graphify-out/` with `GRAPHIFY_OUT=.harness/graphify-out graphify extract . --code-only`. Full CLI reference: [docs.graphify.com](https://docs.graphify.com).

## Issue Tracker Configuration (Agnostic)

The harness does not tie you to a single issue tracker or require an MCP server. Configure whatever tracker the repository uses (Plane, Linear, Jira, GitHub Issues, etc.) under `tracker` in `.harness/config.json`, then run `harness refresh` to render the access instructions into `AGENTS.md`:

```json
{
  "tracker": {
    "provider": "plane",
    "interface": "rest",
    "workspace": "acme",
    "project": "WFM",
    "baseUrl": "https://plane.example.com/api/v1",
    "authEnv": ["PLANE_API_KEY"],
    "operations": {
      "read": "curl -sH \"X-API-Key: $PLANE_API_KEY\" $BASE/workspaces/acme/projects/$PROJECT/work-items/<id>/",
      "comment": "curl -sX POST -H \"X-API-Key: $PLANE_API_KEY\" -H \"Content-Type: application/json\" -d '{\"comment_html\":\"...\"}' $BASE/workspaces/acme/projects/$PROJECT/work-items/<id>/comments/"
    },
    "notes": "Inspect project states before transitioning issues."
  }
}
```

- When `interface` is `"mcp"`, the agent uses the tracker's MCP server tools.
- When `interface` is non-MCP (`"cli"`, `"rest"`, `"http"`, `"graphql"`, etc.), `harness doctor` verifies that `tracker.operations` or `tracker.notes` is present so the agent always receives explicit commands or HTTP instructions.

## Workflow

The lifecycle follows a fixed flow: install once, onboard once, and gate every work session.

```text
install  →  harness-onboard  →  harness-prework  →  harness-work  →  harness-verify  →  harness-close  →  (optional) harness-audit
                                       ▲
                                       ├── (on-demand) harness-discovery
                                       └── (on-demand) harness-qa  (exploration → defect issues → prework)
```

1. **Install** (human, once per repo) — Install the harness invisibly into the target repository with `bun run src/cli.ts install /path/to/target-repo`. This creates `.harness/`, the skill symlinks, and the Git exclusions.
2. **`harness-onboard`** (agent, once) — Initial onboarding: build the glossary, configure the repo's issue tracker (Plane, Linear, Jira, GitHub Issues, etc., via MCP, CLI, or HTTP/REST), create the initial Feature Map, and verify Graphify and deterministic checks. Can be re-run if onboarding context is incomplete.
3. **`harness-discovery`** (agent, on-demand) — Engineer–agent orientation glue: explore and explain how any platform feature works from a product perspective with Graphify-verified code anchors. If the feature is not yet in the Feature Map, maps it first (with human validation) following `.harness/docs/feature-map-spec.md`. Can optionally demonstrate live UI/flows using the repo's configured `verification` tooling (and record baseline evidence if requested). Read-only on product code; hands off to `harness-prework` when exploration turns into work.
4. **`harness-prework`** (agent, before any code changes) — Pre-work gate: verify the Feature Map and Graphify are fresh, and capture business rules for new features before implementation starts.
5. **`harness-work`** (agent, per task) — In-work build loop for features, bugs, and refactors: read the issue from the configured tracker, cross-reference the Feature Map and Graphify, align on what and how, develop with TDD, and capture interim evidence per AC as it lands. Hands off to `harness-verify`; never claims completion.
6. **`harness-verify`** (agent, per task) — Mechanical proof loop: run the evidence gate **first**, close every failing row (capture, display, or explicit block), run the deterministic checks, and surface the rendered matrix to the human. The only path to a completion claim.
7. **`harness-close`** (agent, per task) — Session close: commit code with human approval, update the Feature Map, capture final evidence at the final HEAD, and render the delivery recap from `harness doctor` and the evidence manifest.
8. **`harness-qa`** (agent, on-demand) — Exploratory QA, dogfooding, coverage sweeps, and bug-hunts. Drives the configured runtime verification tool (e.g. `agent-browser`) **inside** the harness, captures a passing `Q-<n>` check for every visited flow (a clean sweep still needs evidence — "no defects" is not "nothing to file") and a `D-<n>` per defect, coupled to `.harness/qa/<slug>.md`, shows them inline, files a tracker issue per defect with a severity label, and recaps a feature→status coverage matrix. Never claims completion; hands defects off to `harness-prework`.
9. **`harness-audit`** (agent, optional) — Post-work session audit. Not part of the normal flow: run **only** when the session surfaced broken rules, hacks, or recurring mistakes, and **only with explicit human approval**. Encode those failures into deterministic lint/type/test checks and remove bad copies from the codebase.

## Skills

The harness ships eight skills covering the full session lifecycle: one-time onboarding, on-demand feature discovery, a pre-work gate, a three-skill in-work pipeline (**build → prove → close**), an exploratory QA/dogfood stage, and the optional post-work audit. They are installed as real files under `.harness/skills/` and exposed via managed symlinks to both Claude Code (`.claude/skills/`) and Agent Skills spec agents like pi and opencode (`.agents/skills/`):

| Skill | Description |
| --- | --- |
| `harness-onboard` | Complete initial project onboarding after installing the harness—populate glossary, issue tracker config (MCP, CLI, or HTTP/REST), initial Feature Map, and verify Graphify and deterministic checks. |
| `harness-discovery` | Explore and explain how any platform feature works from a product perspective with verified code anchors—combining the Feature Map and Graphify, and mapping unmapped features first under harness Feature Map rules. |
| `harness-prework` | Pre-work gate before writing code—verify Feature Map and Graphify freshness, and capture business rules (including each AC's declared evidence type) for new features before implementation starts. |
| `harness-work` | In-work build loop—read the issue from the configured tracker, cross-reference Feature Map and Graphify, align on what and how, develop with TDD, and capture interim `AC-<n>`-coupled evidence via the CLI as it lands. Hands off to `harness-verify`; never claims completion. |
| `harness-verify` | Mechanical proof loop—run the evidence gate first, close every failing row (capture, display, or explicit block), run the deterministic checks, and surface the rendered matrix. The only path to a completion claim. |
| `harness-close` | Session close—commit code with human approval, update the Feature Map, capture final evidence at the final HEAD, and render the delivery recap from `harness doctor` and the evidence manifest. |
| `harness-qa` | Exploratory QA/dogfood/bug-hunt—scope from the Feature Map, drive the configured runtime verification tool (e.g. `agent-browser`) inside the harness, capture a passing `Q-<n>` per visited flow (clean sweeps still need evidence) and a `D-<n>` per defect under `.harness/evidence/`, show them inline, file a tracker issue per defect with a severity label, and recap a coverage matrix. Never claims completion. |
| `harness-audit` | Optional Post-work session audit—review broken rules or recurring agent mistakes and encode them into deterministic lint/type/test checks while removing bad codebase copies. |

## Documentation

| Document | Purpose |
| --- | --- |
| [WHAT.md](WHAT.md) | Authoritative harness operating model, sources of truth, and invisibility contract. |
| [HOW.md](HOW.md) | Architecture layers, inverted pyramid philosophy, Feature Map & Graphify workflow, and SDLC stages. |
| [INVENTORY.md](INVENTORY.md) | Minimal inventory of core components an agent requires to operate. |
| [PLAN.md](PLAN.md) | Phased implementation plan and architectural decisions. |
