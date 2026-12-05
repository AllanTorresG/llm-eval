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

Each criterion gets a stable id (`AC-<n>`) that its test and its evidence must reference:

- [ ] AC-1: *(automated test / runtime behavior)*
- [ ] AC-2: *(visual / UX check)*

**Latest evidence:** `.harness/evidence/{{FEATURE_SLUG}}/manifest.json` (written by `harness evidence capture`)
