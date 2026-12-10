---
name: harness-verify
description: Mechanical proof loop—run the evidence gate first, close every failing row (capture, display, or explicit block), run the deterministic checks, and surface the rendered matrix to the human. The only path to a completion claim.
---

# Harness Verify (Mechanical Verification)

Prove the work mechanically. This skill is a loop against the CLI: the gate is the checklist, and a completion claim may only follow a **passing gate**. No prose substitutes for a passing row, and no row is satisfied by narrating it.

## Steps

1. **Run the gate first**
   - `harness evidence gate <slug>` — before anything else, before claiming anything. Its output is the matrix: one row per declared AC with its declared type (`[exec]`/`[ui]`/`[both]`) and state.

2. **Close every failing row**
   - `missing` → capture the evidence (respecting the declared type), or record a genuine environmental gap with `harness evidence block <slug> <AC-n> --reason "..."`.
   - `wrong-type` → re-capture exercising the real flow with the visual attachment (`--script` + `--attach`); executable-only logs never satisfy a `[ui]`/`[both]` criterion.
   - `undisplayed` → inspect each attachment with your native image tool, put the snippet the gate/CLI prints on its own line in your reply (`::orca-visual{file="..."}` in Orca, `![...](file:///...)` elsewhere), then `harness evidence display <slug> <AC-n>`. Visual attachments are enforced regardless of the AC's declared type — a screenshot attached to an `[exec]` AC must still be shown.
   - `failed` / `stale` → fix the underlying problem or re-capture against the current HEAD.
   - Re-run the gate until every row is `captured` or `blocked`. **Never weaken an AC's declared type to make a row pass** — that is a rule violation: surface it to the human.

3. **Run the deterministic checks**
   - Run the `commands` configured in `.harness/config.json` (lint, types, tests). A passing gate with failing checks is not proof.

4. **Surface the matrix to the human**
   - Present the gate rows as rendered — state + detail per AC — including every `blocked` row with its reason. Blocked rows satisfy the gate but must be stated as blocked in any recap, never as passing.

5. **Tracker is out of scope**
   - Commenting on or moving the tracker issue is optional and human-decided; never post completion/closing comments without explicit approval. Statuses are per-project — inspect the tracker's actual status list rather than assuming names.

6. **Hand off**
   - Gate passing (blocks stated) + checks green → move to `harness-close`.
