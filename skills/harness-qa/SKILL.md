---
name: harness-qa
description: Exploratory QA, dogfooding, and bug-hunt stage—scope from the Feature Map, drive the configured runtime verification tool (e.g. agent-browser) inside the harness, capture findings as defect evidence under .harness/evidence/, and file a tracker issue per defect. Never a substitute for harness-verify.
---

# Harness QA (Exploration & Dogfooding)

The home for exploratory testing, dogfooding, coverage sweeps, and bug hunts. Use this stage **whenever you are exercising the product without a fixed change to build** — otherwise those sessions leak into ad-hoc tool use that skips the harness.

Read `.harness/docs/evidence-spec.md` and `.harness/docs/operating-model.md`; this skill says *when* and *where* to act. It never claims completion or verification — that belongs to `harness-verify`.

## The tool is not the workflow

A browser/automation tool such as `agent-browser` (or Playwright, a browser MCP, API/CLI smoke commands) is only the **instrument** configured under `verification` in `.harness/config.json`. Running it does **not** replace the harness. Every finding must flow through the harness CLI so evidence lands in `.harness/evidence/`, is shown inline, and is coupled to written scope. Never leave captures or notes in `%TEMP%`, OS temp, or chat only.

## Steps

1. **Scope from the Feature Map**
   - Read `.harness/features/INDEX.md` and the relevant `.harness/features/<slug>.md` entries (entry points, rules, declared AC evidence types).
   - Choose a QA session slug (`qa-<yyyy-mm-dd>` unless the human names it) and create `.harness/qa/<slug>.md` with a **coverage checklist**: one row per visited flow — `Q-<n> [exec|ui|both] · feature · entry point · status (pending/visited/ok/bug)`. Passing flows use `Q-<n>`; each defect gets a `D-<n>`.
   - If a feature in scope is unmapped, map it first via `harness-discovery`; do not test undocumented features from memory.
   - If a visited feature has a `- UI:` entry point but only `[exec]` ACs, consider adding a `[ui]/[both]` AC (or capture the flow as `Q-<n> [ui]`). `harness doctor` (`evidence.ui_criteria`) warns about UI features with no visual criterion; it is advisory, the gate still accepts executable-only ACs.

2. **Prepare disposable data and clean up**
   - Work against the local/test `baseUrl` from `verification`; use disposable test data only.
   - Record how you seeded and cleaned up in `.harness/qa/<slug>.md`. Do **not** leave a dirty local DB, duplicated/ghost tickets, or reusable production-looking accounts.

3. **Explore with the configured verification tooling**
   - Follow the **Runtime Verification** section of `AGENTS.md` / `.harness/config.json` and reach screens via the documented **Entry Points**. Use `agent-browser` only as that instrument.
   - One pass per checklist row; update its status as you go.

4. **Capture evidence for every visited flow — pass or fail**
   - A clean sweep is **not** "nothing to file": a passing flow is evidenced with a `Q-<n>` check, exactly like a defect is evidenced with `D-<n>`. Never claim a row "ok" from DOM snapshots, `eval` output, or memory alone.
   - Both QA evidence families are coupled to `.harness/qa/<slug>.md`:
     ```bash
     # Passing flow (coverage proof) — required even when zero defects were found
     harness evidence capture qa-2026-12-09 Q-1 --script check.sh --attach ok.png -- ./check.sh
     # Defect finding
     harness evidence capture qa-2026-12-09 D-1 --script repro.sh --attach bug.png -- ./repro.sh
     ```
   - Declare the type on the checklist row: `Q-<n> [ui]`/`[both]` captures **reject** executable-only proof (attach a screenshot/recording), just like ACs.
   - **Show, don't file:** inspect each visual with your native image tool, put the snippet the CLI prints on its own line in your reply (`::orca-visual{file="..."}` in Orca, `![...](file:///...)` elsewhere), then record the receipt with `harness evidence display qa-2026-12-09 Q-1` (or `D-1`). `harness doctor` fails on visual evidence without a receipt, and on any declared `Q-<n>` with no captured evidence.
   - Record the `Q-<n>`/`D-<n>` id next to the checklist row it belongs to.

5. **File or update a tracker issue per defect**
   - Use the **Issue Tracker Access** section of `AGENTS.md` (MCP, CLI, or HTTP/REST). The tracker is the source of truth for defects — a screenshot in chat is not.
   - One issue per defect with a reproducible summary, the evidence path, and labels: `severity:high` / `severity:medium` / `severity:low` plus `status:queued`. Create missing labels if the tracker requires it. Link the issue id in `.harness/qa/<slug>.md` and in the tracker cross-reference.
   - If no tracker is configured, state that explicitly to the human instead of posting nowhere.

6. **Recap the coverage matrix — rendered from the session file, not memory**
   - Present one row per scoped flow: `Q-<n> · flow · visited? · outcome · evidence` and, for defects, `D-<n> → issue`. Call out unvisited rows and blocked environments explicitly. Never describe an unvisited flow as "verified", and never present a passing flow without its `Q-<n>` capture + display receipt.

7. **Hand off**
   - Defects to fix: hand off to `harness-prework` (lock rules + AC types) → `harness-work`. Re-testing a fixed defect can capture new `D-<n>` evidence or the feature's `AC-<n>` in `harness-verify`.
   - QA never edits production code and never emits a completion/verification verdict.

## Hard rules

- Exploratory/dogfood/bug-hunt work runs **here**, not as standalone tool calls.
- Captures go through `harness evidence capture` into `.harness/evidence/<slug>/`; never `%TEMP%` or chat-only.
- **A clean sweep still needs evidence:** every visited flow gets a `Q-<n>` capture (shown inline, receipted). "No defects found" is a result that must be proven, not a reason to file nothing.
- Every defect (`D-<n>`) becomes a tracker issue with a severity label and `status:queued`.
- Do not pollute local data or the tracker with duplicates; document seeding/cleanup.
