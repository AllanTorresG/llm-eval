---
name: harness-onboard
description: Complete initial project onboarding after installing the harness—populate glossary, Linear config, initial Feature Map, and verify Graphify and deterministic checks.
---

# Harness Onboard (Initial Setup)

Use this skill once after running `harness install` on a repository, or whenever onboarding context is incomplete.

## Steps

1. **Inspect current harness state and raw scan facts**
   - Read `.harness/config.json`, `.harness/scan.json`, `.harness/features/INDEX.md`, and `.harness/graphify-meta.json`.
   - Confirm invisibility by checking `git status` shows no `.harness/`, `AGENTS.md` (unless pre-tracked), `RTK.md`, or `CLAUDE.local.md`.

2. **Verify Linear connectivity**
   - Check whether `linear.teams` (team keys) and optionally `linear.project` are set in `.harness/config.json`.
   - If missing, ask the human which Linear teams (and project, if any) own work in this repository—recent commit/branch prefixes like `WFM2-123` are a good hint—verify access via the official Linear MCP (`list_teams`, `get_team`)—or via Linear's CLI / REST (GraphQL) API if the MCP cannot be installed—and record the team keys in `.harness/config.json`.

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
