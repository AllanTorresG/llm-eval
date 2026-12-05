---
name: harness-work
description: Standard In-work execution loop—read the Linear issue, cross-reference Feature Map and Graphify, align on what and how, develop with TDD, capture evidence, update Linear, and commit only with approval.
---

# Harness Work (In-work Execution)

Follow this exact sequence for features, bug fixes, and refactors to minimize variance between sessions.

## Steps

1. **Read the issue from Linear**
   - Fetch the issue (e.g. `WFM2-123`), its description and acceptance criteria, relations/dependencies, and comments via the official Linear MCP (`get_issue` + `list_comments`; `extract_images` for embedded screenshots)—or fall back to the Linear CLI or REST/GraphQL API if the MCP cannot be installed.
   - Never assume scope from code or docs alone—Linear owns scope and status.
   - If there is no issue (`NOTICKET` work), confirm scope with the human and record it in the feature file instead.

2. **Cross-reference business and code context**
   - Read the matching `.harness/features/<slug>.md` entry to confirm business rules and verification criteria.
   - Query `.harness/graphify-out/graph.json` via the CLI (`graphify query "<q>" --graph .harness/graphify-out/graph.json --budget 1500`, `graphify explain "<node>" --graph ...`, `graphify affected "<node>" --graph ...`) to trace impacted modules before editing files—never load raw `graph.json` with `cat`/`python`.

3. **Align on *what* and *how*, then agree on a change plan**
   - Ask the human pointed, concrete questions about ambiguities, edge cases, API shape, or architectural trade-offs until both sides agree on **what** to build and **how**.
   - Before writing any code, share a **brief change plan** with the human: files to touch, order of changes, and approach. Proceed only after a quick human ok.
   - If decisions or requirements shift during alignment or implementation, post a concise decision comment on the Linear issue (`save_comment`) (never paste raw conversation transcripts).

4. **Develop using TDD with intermediate checkpoints**
   - Write or update failing tests **first** so API design, invariants, and assumptions surface where changes are cheapest.
   - **Checkpoint (red):** Share the failing tests with the human for review—this is the cheapest point to change direction—and continue to implementation only after their review.
   - **Role rotation:** The human may take the driver role at any point ("I write, you review"): stop editing and switch to reviewing, suggesting, and running checks. Default mode remains agent-drives.
   - Implement the minimal, clean change that makes the tests pass, matching healthy codebase patterns.
   - Run all relevant deterministic checks configured under `commands` in `.harness/config.json`.

5. **Surface rule violations immediately**
   - Follow the same process every time. If a convention or rule gets broken (by existing code or during the session), inform the human explicitly so they can decide whether to convert it into a deterministic check during `harness-audit`.

6. **Capture verification evidence**
   - Follow `.harness/docs/evidence-spec.md`.
   - Use the runtime verification commands/tools configured under `verification` in `.harness/config.json` to prove the behavior works (screenshots/videos for UI changes, command/response/test logs for API, CLI, or library changes).
   - Store evidence under `.harness/evidence/<slug>/`.

7. **Record proof before Linear status changes**
   - Update `.harness/features/<slug>.md` (and `INDEX.md`) with any updated rules, code anchors, and relative paths to the new evidence.
   - Post a concise summary of tests run and evidence captured on the Linear issue **before** moving it to the next workflow status (`save_issue`). Statuses are per-team—check `list_issue_statuses` for the team rather than assuming names like `In Review` or `Done`.

8. **Commit only with human approval**
   - Inspect `git status` and `git diff --stat` to confirm commits are small, focused, easy to roll back, and contain **zero** harness artifacts.
   - Present the proposed commit scope and message to the human and commit **only after explicit approval**.

9. **Flag post-work audit if warranted**
   - If rules were broken or repeated friction occurred during the session, recommend running `harness-audit` and wait for human approval.
