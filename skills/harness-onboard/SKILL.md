---
name: harness-onboard
description: Complete initial project onboarding after installing the harness—populate glossary, Plane config, initial Feature Map, and verify Graphify and deterministic checks.
---

# Harness Onboard (Initial Setup)

Use this skill once after running `harness install` on a repository, or whenever onboarding context is incomplete.

## Steps

1. **Inspect current harness state**
   - Read `.harness/config.json`, `.harness/features/INDEX.md`, and `.harness/graphify-meta.json`.
   - Confirm invisibility by checking `git status` shows no `.harness/`, `AGENTS.md` (unless pre-tracked), `RTK.md`, or `CLAUDE.local.md`.

2. **Verify Plane MCP connectivity**
   - Check whether `plane.workspace` and `plane.projectSlug` are set in `.harness/config.json`.
   - If missing, ask the human which Plane project owns this repository, verify access via the official Plane MCP, and record the identifiers in `.harness/config.json`.

3. **Build the shared domain glossary**
   - Ask the human for 5–15 key business/domain terms whose meanings must stay consistent across code, tests, and tickets.
   - Save them under `glossary` in `.harness/config.json` and run `harness refresh` so `AGENTS.md` embeds them cleanly.

4. **Confirm the base of the Inverted Pyramid**
   - Verify that `commands.lint`, `commands.typecheck`, `commands.test`, and `commands.dev` in `.harness/config.json` actually run and work.
   - For repos with a UI, confirm `verification.tool` (e.g., Playwright) and `verification.baseUrl`. Flag missing static checks to the human.

5. **Seed the Feature Map with the human**
   - Read `.harness/docs/feature-map-spec.md`.
   - Ask the human to list the core user-facing features of the repository.
   - For each agreed feature, create `.harness/features/<slug>.md` (using the spec sections: Business Purpose, Entry Points, Business Rules, Code Anchors, Verification Criteria) and register it in `.harness/features/INDEX.md`.

6. **Verify Graphify code graph**
   - Confirm `.harness/graphify-out/graph.json` exists.
   - If missing or stale, run `graphify extract . --code-only --out .harness` (or `harness refresh --graphify`) and use it to populate Code Anchors in the initial Feature Map files.

7. **Run final health check**
   - Run `harness doctor` and report any remaining `WARN` or `FAIL` items concisely to the human.
