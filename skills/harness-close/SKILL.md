---
name: harness-close
description: Session close—commit code with human approval, update the Feature Map, capture final evidence at the final HEAD, and render the delivery recap from harness doctor and the evidence manifest.
---

# Harness Close (Delivery)

Close the session in an order that keeps "evidence at HEAD" well-defined: **commit first, then capture at the final HEAD, then render the recap from tool output** — never from memory.

## Steps

1. **Commit the code with human approval**
   - Inspect `git status` and `git diff --stat`; commits stay small, focused, easy to roll back, and contain **zero** harness artifacts (`.harness/`, `AGENTS.md`, `RTK.md`, `CLAUDE.local.md`, `.claude/skills/harness-*`, `.agents/skills/harness-*`).
   - Present the proposed scope and message and commit **only after explicit approval**. Nothing uncommitted → proceed.

2. **Update the Feature Map**
   - Update `.harness/features/<slug>.md` (and `INDEX.md`): changed rules, code anchors, and evidence links — only paths the capture tool wrote or registered. Phantom links fail `harness doctor`; never reference an artifact you have not verified exists.

3. **Capture final evidence at the final HEAD**
   - Re-capture every entry the gate reports stale; inspect visuals, put the snippet the CLI prints on its own line in your reply (`::orca-visual{file="..."}` in Orca, `![...](file:///...)` elsewhere), and record display receipts. The Feature Map and evidence live in git-excluded `.harness/`, so HEAD is now stable — captures made here stay valid through the recap.

4. **Verify and render the recap**
   - `harness evidence gate <slug>` must pass at the final HEAD.
   - Run `harness doctor` and present the closing summary **rendered from its output and the evidence manifest**: the evidence matrix — one row per AC with criterion, declared type, test status, evidence status, display receipt, and freshness.
   - Every ✔ must trace to a mechanical check, never to your own narration. The human audits the table, not the prose.

5. **Tracker is optional and human-decided**
   - Evidence links or status moves on the tracker issue happen only with explicit approval.

6. **Flag post-work audit if warranted**
   - If rules were broken or friction recurred during the session, recommend `harness-audit` and wait for human approval.
