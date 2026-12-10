---
name: harness-prework
description: Pre-work gate before writing code—verify Feature Map and Graphify freshness, and capture business rules for new features before implementation starts.
---

# Harness Pre-work

Run this stage **before** modifying any production or test code. Assumes the harness is already installed.

## Steps

1. **Check Graphify freshness**
   - Read `.harness/graphify-meta.json` and compare `headCommit` against current `git rev-parse --short HEAD` (do **not** load `.harness/graphify-out/graph.json` raw via `cat` or `python`).
   - If `.harness/graphify-out/graph.json` is missing or `headCommit` is behind recent code changes, refresh it deterministically (always with `GRAPHIFY_OUT=.harness/graphify-out`, never `--out .harness` which leaks a root `graphify-out/`):
     ```bash
     GRAPHIFY_OUT=.harness/graphify-out graphify extract . --code-only
     ```
     (or run `harness refresh --graphify`).

2. **Check Feature Map coverage**
   - Open `.harness/features/INDEX.md` and locate any related feature(s) touched by the upcoming task.
   - Confirm existing `.harness/features/<slug>.md` entries reflect current behavior and code anchors.
   - Keep Pre-work lean: do **not** read production source files broadly during this gate. If you need light code orientation to ask sharper business questions, use targeted `graphify query "<question>" --graph .harness/graphify-out/graph.json --budget 1500` calls instead of `find`/`grep`; deep code inspection belongs to `harness-work`.

3. **Handle new or changed business behavior first**
   - If the task introduces a **new feature** or changes business rules:
     - Ask the human to explain the business logic, user entry points, invariants, edge cases, and what visual or executable proof demonstrates completion.
     - Draft or update `.harness/features/<slug>.md` and `.harness/features/INDEX.md` using `.harness/docs/feature-map-spec.md`.
     - Give each acceptance criterion a **stable id** (`AC-1`, `AC-2`, …) and a **declared evidence type** (`[exec]`, `[ui]`, or `[both]`) written right next to the id in the feature file: its future test and its future evidence capture both reference that id and type, which is how `harness evidence capture`, `harness evidence gate`, and `harness doctor` later verify the coupling mechanically.
     - Confirm the updated feature entry with the human before starting implementation.

4. **Gate check before moving to `harness-work`**
   - Graphify graph is present and current.
   - Feature Map entry exists and reflects agreed business behavior.
   - Every acceptance criterion (`AC-<n>`) the task touches has its **evidence type declared** in the feature file (`AC-<n> [exec]` / `[ui]` / `[both]`) and its capture path known (how to reach the screen, which command exercises it) — the capture tool and gate enforce the declared type mechanically, so an undeclared or wrong type surfaces as failure, not as a silent downgrade. The evidence plan is agreed with the human **before** writing code, not discovered at the end.
   - For `[ui]`/`[both]` features, the exact **entry points to visit** and a **coverage checklist** (feature → flow → evidence type) are agreed up front. Exploratory sweeps or bug-hunts belong to `harness-qa` (defects `D-<n>` → tracker issues), never ad-hoc browser use.
   - Any feature that documents a UI entry point (`- UI: ...`) should declare at least one `[ui]` or `[both]` AC. `harness doctor` (`evidence.ui_criteria`) warns when it doesn't (advisory; `harness evidence gate` still passes executable-only ACs) so UI proof is not forgotten.
   - No harness files appear in `git status`.
