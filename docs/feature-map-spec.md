# Feature Map Specification

The **Feature Map** lives in `.harness/features/` and gives coding agents a human-validated model of **business behavior** (complementing Graphify, which models **code structure**).

## Layout

```text
.harness/features/
├── INDEX.md            # Registry of all user-facing features and their status
└── <feature-slug>.md   # One concise file per feature
```

## Required Sections per Feature File

1. **Business Purpose:** What user problem this feature solves in plain domain language (using glossary terms from `.harness/config.json`).
2. **Entry Points & Reachability:** Exact URLs, CLI commands, API routes, or UI navigation steps to reach the feature.
3. **Business Rules & Invariants:** Domain rules that must always hold, edge cases, and explicit non-goals.
4. **Code Anchors:** Key files/symbols (verified with Graphify) so the agent avoids guessing where logic lives.
5. **Verification Criteria & Evidence:** Concrete checks proving the feature works, plus relative links to latest screenshots/videos/logs under `.harness/evidence/<feature-slug>/`.

## Update Rules

- **Before implementing a new feature:** Discuss business rules with the human and create/update `.harness/features/<feature-slug>.md` first.
- **After implementing or modifying a feature:** Update rules, code anchors, and link fresh evidence in the same session.
- **Keep it lean:** Bullet points and tables only—no raw chat transcripts or speculative plans.
