---
name: harness-work
description: Standard In-work execution loop—read the issue from the configured tracker (MCP, CLI, or HTTP/REST), cross-reference Feature Map and Graphify, align on what and how, develop with TDD, capture evidence, update the tracker, and commit only with approval.
---

# Harness Work (In-work Execution)

Follow this exact sequence for features, bug fixes, and refactors to minimize variance between sessions.

## Steps

1. **Read the issue from the configured tracker**
   - Check the **Issue Tracker Access** section of `AGENTS.md` (backed by `tracker` in `.harness/config.json`) to see which tracker owns this repo (Plane, Linear, Jira, GitHub Issues, etc.) and which interface to use (`mcp`, `cli`, `rest`, `http`, `graphql`).
   - Fetch the issue (description, acceptance criteria, relations/dependencies, comments, and any attached screenshots) using the configured MCP tools—or, when the tracker does not expose an MCP (or MCP is unavailable), execute the configured CLI or HTTP/REST/GraphQL commands in `tracker.operations` / `tracker.notes`.
   - Never assume scope from code or docs alone—the issue tracker owns scope and status.
   - If there is no issue (`NOTICKET` work), confirm scope with the human and record it in the feature file instead.

2. **Cross-reference business and code context**
   - Read the matching `.harness/features/<slug>.md` entry to confirm business rules and verification criteria.
   - Query `.harness/graphify-out/graph.json` via the CLI (`graphify query "<q>" --graph .harness/graphify-out/graph.json --budget 1500`, `graphify explain "<node>" --graph ...`, `graphify affected "<node>" --graph ...`) to trace impacted modules before editing files—never load raw `graph.json` with `cat`/`python`.

3. **Align on *what* and *how*, then agree on a change plan**
   - Ask the human pointed, concrete questions about ambiguities, edge cases, API shape, or architectural trade-offs until both sides agree on **what** to build and **how**.
   - Before writing any code, share a **brief change plan** with the human: files to touch, order of changes, and approach. Proceed only after a quick human ok.
   - If decisions or requirements shift during alignment or implementation, post a concise decision comment on the tracker issue using the configured tracker interface (never paste raw conversation transcripts).

4. **Develop using TDD with intermediate checkpoints**
   - Write or update failing tests **first** so API design, invariants, and assumptions surface where changes are cheapest.
   - **Checkpoint (red):** Share the failing tests with the human for review—this is the cheapest point to change direction—and continue to implementation only after their review.
   - **Role rotation:** The human may take the driver role at any point ("I write, you review"): stop editing and switch to reviewing, suggesting, and running checks. Default mode remains agent-drives.
   - Implement the minimal, clean change that makes the tests pass, matching healthy codebase patterns.
   - Run all relevant deterministic checks configured under `commands` in `.harness/config.json`.

5. **Surface rule violations immediately**
   - Follow the same process every time. If a convention or rule gets broken (by existing code or during the session), inform the human explicitly so they can decide whether to convert it into a deterministic check during `harness-audit`.

6. **Capture verification evidence via the CLI (TDD for evidence)**
   - Follow `.harness/docs/evidence-spec.md`: every acceptance criterion (`AC-<n>` in the feature file) gets a test **and** a captured artifact, coupled by the AC id.
   - Capture with the harness CLI so the manifest is written by the tool, never narrated by you:
     ```bash
     harness evidence capture <slug> AC-<n> -- <command>            # executable proof (API/CLI/test)
     harness evidence capture <slug> AC-<n> --attach shot.png -- <command>  # UI proof with screenshot
     ```
   - Use the runtime verification commands/tools configured under `verification` in `.harness/config.json` to exercise the real flow. A capture whose command exits non-zero is recorded as failed evidence, not as proof.
   - **Show, don't file:** after capturing visual evidence (screenshots/recordings), render each attachment **inline in the conversation** with your native image-reading tool (e.g. `read` on the evidence path — works in Claude Code, pi, and opencode alike), then record the receipt: `harness evidence display <slug> AC-<n>`. `harness doctor` fails on visual evidence without a receipt.
   - Never reference in the feature file or tracker an artifact you have not verified exists (`harness doctor` fails on phantom links).

7. **Record proof before status changes**
   - Update `.harness/features/<slug>.md` (and `INDEX.md`) with updated rules, code anchors, and AC-id evidence links (only capture-written paths).
   - Post a concise summary of tests run and evidence captured on the tracker issue **before** moving it to the next workflow status (using the configured MCP, CLI, or HTTP/REST operation). Statuses are per-project/team—inspect the tracker's actual status list rather than assuming names like `In Review` or `Done`.

8. **Close with a rendered delivery manifest (not a prose recap)**
   - Run `harness doctor` and present the closing summary **rendered from its output and the evidence manifest**: one row per AC id — criterion, test status, evidence status (exit code, log path, freshness vs HEAD), and display receipt for visual evidence.
   - Every ✔ must trace to a mechanical check, never to your own narration. The human audits the table, not the prose.

9. **Commit only with human approval**
   - Inspect `git status` and `git diff --stat` to confirm commits are small, focused, easy to roll back, and contain **zero** harness artifacts.
   - Present the proposed commit scope and message to the human and commit **only after explicit approval**.

10. **Flag post-work audit if warranted**
   - If rules were broken or repeated friction occurred during the session, recommend running `harness-audit` and wait for human approval.
