# Verification Evidence Specification

Deterministic static checks prove forbidden patterns are absent, **not** that user-facing behavior works. Runtime verification closes that gap.

## Storage Layout

Store session evidence inside `.harness/evidence/<feature-or-ticket-slug>/`:

```text
.harness/evidence/
└── <slug>/
    ├── YYYY-MM-DD-<label>.png    # UI screenshots (browser/emulator capture)
    ├── YYYY-MM-DD-<label>.webm   # Short recordings for interactions/animations
    └── YYYY-MM-DD-<label>.log    # Command/test/API output snapshots when relevant
```

## Evidence Rules

1. **Evidence before Linear status transitions:** Capture and verify proof *before* moving a work item to `In Review`, `Testing`, or `Done`.
2. **UI changes require visual proof:** Use the runtime verification commands or tools configured in `.harness/config.json` to exercise the real flow and save screenshots/videos.
3. **API / CLI / library changes require executable proof:** Record passing test runs and representative command/response outputs.
4. **Link, never bloat:** Reference exact evidence file paths and concise summaries in the Linear issue comment and the corresponding `.harness/features/<slug>.md` entry.
5. **Stay invisible:** All evidence stays under `.harness/evidence/` (excluded from Git via `info/exclude`).
