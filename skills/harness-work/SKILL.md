---
name: harness-work
description: Standard In-work execution loop—read Plane ticket, cross-reference Feature Map and Graphify, align on what and how, develop with TDD, capture evidence, update Plane, and commit only with approval.
---

# Harness Work (In-work Execution)

Follow this exact sequence for features, bug fixes, and refactors to minimize variance between sessions.

## Steps

1. **Read the ticket from Plane**
   - Fetch the work item, acceptance criteria, dependencies, and recent comments via the official Plane MCP.
   - Never assume scope from code or docs alone—Plane owns scope and status.

2. **Cross-reference business and code context**
   - Read the matching `.harness/features/<slug>.md` entry to confirm business rules and verification criteria.
   - Query `.harness/graphify-out/graph.json` via the CLI (`graphify query "<q>" --graph .harness/graphify-out/graph.json --budget 1500`, `graphify explain "<node>" --graph ...`, `graphify affected "<node>" --graph ...`) to trace impacted modules before editing files—never load raw `graph.json` with `cat`/`python`.

3. **Align on *what* and *how***
   - Ask the human pointed, concrete questions about ambiguities, edge cases, API shape, or architectural trade-offs until both sides agree on **what** to build and **how**.
   - If decisions or requirements shift during alignment or implementation, post a concise decision comment on the Plane ticket (never paste raw conversation transcripts).

4. **Develop using TDD**
   - Write or update failing tests **first** so API design, invariants, and assumptions surface where changes are cheapest.
   - Implement the minimal, clean change that makes the tests pass, matching healthy codebase patterns.
   - Run all relevant deterministic checks configured under `commands` in `.harness/config.json`.

5. **Surface rule violations immediately**
   - Follow the same process every time. If a convention or rule gets broken (by existing code or during the session), inform the human explicitly so they can decide whether to convert it into a deterministic check during `harness-audit`.

6. **Capture verification evidence**
   - Follow `.harness/docs/evidence-spec.md`.
   - Use the runtime verification commands/tools configured under `verification` in `.harness/config.json` to prove the behavior works (screenshots/videos for UI changes, command/response/test logs for API, CLI, or library changes).
   - Store evidence under `.harness/evidence/<slug>/`.

7. **Record proof before Plane status changes**
   - Update `.harness/features/<slug>.md` (and `INDEX.md`) with any updated rules, code anchors, and relative paths to the new evidence.
   - Post a concise summary of tests run and evidence captured on the Plane ticket **before** moving the ticket across Plane states (`In Review`, `Testing`, `Done`).

8. **Commit only with human approval**
   - Inspect `git status` and `git diff --stat` to confirm commits are small, focused, easy to roll back, and contain **zero** harness artifacts.
   - Present the proposed commit scope and message to the human and commit **only after explicit approval**.

9. **Flag post-work audit if warranted**
   - If rules were broken or repeated friction occurred during the session, recommend running `harness-audit` and wait for human approval.
