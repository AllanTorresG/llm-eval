---
name: harness-work
description: In-work execution loop—read the issue from the configured tracker, cross-reference Feature Map and Graphify, align on what and how, develop with TDD, and capture interim evidence per AC as it lands. Hands off to harness-verify; never claims completion.
---

# Harness Work (In-work Execution)

Build the change. This skill ends when the implementation is done and interim evidence is captured — it **never claims completion**; that belongs to `harness-verify`. Evidence rules live in `.harness/docs/evidence-spec.md` and are enforced by the CLI, so this skill only says *when* to act, not *what* the rules are.

## Steps

1. **Read the issue from the configured tracker**
   - Use the **Issue Tracker Access** section of `AGENTS.md` (interface: MCP, CLI, or HTTP/REST per `.harness/config.json`) to fetch the issue: description, acceptance criteria, relations/dependencies, comments, and attached screenshots. The tracker owns scope and status — never assume scope from code or docs alone.
   - No issue (`NOTICKET` work)? Confirm scope with the human and record it in the feature file instead.

2. **Cross-reference business and code context**
   - Read `.harness/features/<slug>.md`: business rules, code anchors, and each AC's **declared evidence type** (`[exec]`/`[ui]`/`[both]`) — it decides what proof the AC will demand.
   - Query Graphify to trace impacted modules before editing (`graphify query "<q>" --graph .harness/graphify-out/graph.json --budget 1500`, plus `explain`/`affected` as needed) — never load raw `graph.json` with `cat`/`python`.

3. **Align on *what* and *how*, then agree on a change plan**
   - Ask pointed, concrete questions about ambiguities, edge cases, API shape, or architectural trade-offs until both sides agree on **what** to build and **how**.
   - Before writing any code, share a **brief change plan** (files, order, approach) and proceed only after a quick human ok.
   - If decisions or requirements shift during alignment or implementation, post a concise decision comment on the tracker issue (never raw conversation transcripts).

4. **Develop using TDD with intermediate checkpoints**
   - Write or update failing tests **first** so API design, invariants, and assumptions surface where changes are cheapest.
   - **Checkpoint (red):** share the failing tests with the human for review — the cheapest point to change direction — and continue to implementation only after their review.
   - **Role rotation:** the human may take the driver at any point ("I write, you review"); stop editing and switch to reviewing. Default remains agent-drives.
   - Implement the minimal, clean change matching healthy codebase patterns, then run the deterministic checks configured under `commands` in `.harness/config.json`.
   - **Surface rule violations immediately** (by existing code or during the session) so the human can decide whether to convert them into checks during `harness-audit`.

5. **Capture interim evidence as each AC lands**
   - Capture per acceptance criterion **as you implement it** — never batch proof at the end. Respect each AC's declared type; the CLI rejects executable-only captures for `[ui]`/`[both]` ACs:
     ```bash
     harness evidence capture <slug> AC-<n> -- <command>                                       # [exec]
     harness evidence capture <slug> AC-<n> --script verify.sh --attach shot.png -- ./verify.sh  # [ui]/[both]
     ```
   - **Attach screenshots even on `[exec]` ACs:** attachments are type-independent. If you exercise the real UI while proving an `[exec]` AC, add `--attach shot.png` to that capture (or record a `Q-<n> [ui]` QA check) so the screenshot enters the manifest and must be shown inline — never write "captura arriba" without a registered artifact.
   - **Show, don't file:** inspect each visual attachment with your native image tool, then put the snippet the CLI prints on its own line in your reply (`::orca-visual{file="..."}` in Orca, `![...](file:///...)` elsewhere), then record the receipt: `harness evidence display <slug> <AC-n>`.
   - Interim captures made before a later commit may go stale by design — `harness-close` re-captures at the final HEAD. Stale ≠ wrong; it means "prove it again at the end".

6. **Hand off**
   - Implementation done + interim evidence captured → move to `harness-verify`. Do not present a completion claim, a delivery recap, or "done" from this skill.
