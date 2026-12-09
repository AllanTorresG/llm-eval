# Feature: {{FEATURE_NAME}}

- **Slug:** `{{FEATURE_SLUG}}`
- **Status:** Draft | Active | Deprecated
- **Tracker Reference:** *(link or ticket ID)*

## Business Purpose

Describe the user-facing problem this feature solves using domain glossary terms.

## Entry Points & Reachability

- Route / Command / API:
- Preconditions / Auth / Test Data:

## Business Rules & Invariants

- Rule 1:
- Edge case / Non-goal:

## Code Anchors (Graphify-verified)

- `path/to/file.ts` — brief responsibility

## Verification Criteria & Evidence

Each criterion gets a stable id (`AC-<n>`) that its test and its evidence must reference, **plus a declared evidence type** — `[exec]` (executable proof: test/command output), `[ui]` (visual proof: screenshot/recording), or `[both]`. The type is mechanical: `harness evidence capture` rejects executable-only captures for `[ui]`/`[both]` ACs, and `harness evidence gate` fails type mismatches.

- [ ] AC-1 `[exec]`: *(automated test / runtime behavior)*
- [ ] AC-2 `[ui]`: *(visual / UX check — how to reach the screen, which tool produces the screenshot)*

**Latest evidence:** `.harness/evidence/{{FEATURE_SLUG}}/manifest.json` (written by `harness evidence capture`)
