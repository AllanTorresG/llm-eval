---
name: harness-onboard
description: Complete initial project onboarding after installing the harness—populate glossary, issue tracker config (MCP, CLI, or REST/HTTP), initial Feature Map, and verify Graphify and deterministic checks.
---

# Harness Onboard (Initial Setup)

Use this skill once after running `harness install` on a repository, or whenever onboarding context is incomplete.

## Steps

1. **Inspect current harness state and raw scan facts**
   - Read `.harness/config.json`, `.harness/scan.json`, `.harness/features/INDEX.md`, and `.harness/graphify-meta.json`.
   - Confirm invisibility by checking `git status` shows no `.harness/`, `AGENTS.md` (unless pre-tracked), `RTK.md`, or `CLAUDE.local.md`.

2. **Configure and verify issue tracker access (tool-agnostic)**
   - Check whether `tracker` is configured in `.harness/config.json` (`provider`, `interface`, scope such as `workspace`/`project`/`teams`, and—for non-MCP tools—`baseUrl`, `authEnv`, `operations`, `notes`).
   - Do **not** assume a specific tracker (repos may use Plane, Linear, Jira, GitHub Issues, YouTrack, etc.) or assume an MCP server exists.
   - If missing or incomplete, ask the human which issue tracker owns work in this repository (recent commit/branch prefixes are a good hint) and how the agent should access it:
     - **MCP (`interface: "mcp"`):** Confirm the MCP tools are reachable and record `provider`, `interface: "mcp"`, scope (`workspace`/`project`/`teams`), and any helpful `notes`.
     - **CLI / REST / HTTP / GraphQL (no MCP):** Record `provider`, `interface` (e.g. `"cli"`, `"rest"`, `"http"`, `"graphql"`), optional `baseUrl` and `authEnv` (env var names only—never raw secrets), and concrete `operations` (e.g. `read`, `comment`, `listStates`, `transition`) and/or `notes` telling the agent the exact commands or HTTP requests to run.
   - Verify read access against the configured tracker and save the configuration under `tracker` in `.harness/config.json`.

3. **Build the shared domain glossary**
   - Ask the human for 5–15 key business/domain terms whose meanings must stay consistent across code, tests, and tickets.
   - Save them under `glossary` in `.harness/config.json`.

4. **Discover and confirm the repo's real toolchain (Inverted Pyramid base)**
   - Do **not** assume any specific language, linter, compiler, test runner, or verification tool.
   - Read `.harness/scan.json` (`rootFiles`, `rootDirs`, `dotFiles`, `extensions`, `rootMarkdownFiles`) and inspect the actual build files, task runners, CI pipelines, git hooks, and existing repo docs found there.
   - Confirm with the human the repo's primary `languages`, the exact deterministic commands to record under `commands` (linting, formatting, typechecking, tests, builds, dev, etc.), and how runtime behavior is verified under `verification` (`commands`, `baseUrl`, `notes`) in `.harness/config.json`.
   - Run `harness refresh` so `AGENTS.md` embeds the confirmed languages, commands, verification flow, and glossary cleanly. Flag missing static checks to the human.

5. **Seed the Feature Map with the human**
   - Read `.harness/docs/feature-map-spec.md`.
   - Ask the human to list the core user-facing features of the repository.
   - For each agreed feature, create `.harness/features/<slug>.md` (using the spec sections: Business Purpose, Entry Points, Business Rules, Code Anchors, Verification Criteria) and register it in `.harness/features/INDEX.md`.

6. **Verify Graphify code graph**
   - Confirm `.harness/graphify-out/graph.json` exists.
   - If missing or stale, run `GRAPHIFY_OUT=.harness/graphify-out graphify extract . --code-only` (or `harness refresh --graphify`) and use it to populate Code Anchors in the initial Feature Map files.

7. **Run final health check**
   - Run `harness doctor` and report any remaining `WARN` or `FAIL` items concisely to the human.
