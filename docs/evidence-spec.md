# Verification Evidence Specification

Deterministic static checks prove forbidden patterns are absent, **not** that user-facing behavior works. Runtime verification closes that gap.

## Storage Layout

Store session evidence inside `.harness/evidence/<feature-or-ticket-slug>/`:

```text
.harness/evidence/
└── <slug>/
    ├── manifest.json             # Machine-written evidence registry (capture tool only)
    ├── AC-1.log                  # Captured command output per acceptance criterion
    ├── AC-2.png                  # UI screenshot attached to a criterion
    └── YYYY-MM-DD-<label>.webm   # Short recordings for interactions/animations
```

## Acceptance-Criterion Coupling (TDD for evidence)

Just as TDD couples every design decision to a test, evidence couples every
**acceptance criterion** (a stable `AC-<n>` id declared in the feature file) to a
captured artifact. The coupling key is the AC id:

```text
AC-2 "only pending transitions → 409"
  ├── test:     a named test that fails first (red checkpoint) and passes after implementation
  └── evidence: harness evidence capture <slug> AC-2 -- <command>
```

Capture with the CLI so the manifest is written by the tool, never narrated by the agent:

```bash
# Executable proof (API, CLI, library): runs the command and records output + exit code
harness evidence capture time-off AC-2 -- curl -s -w '\nHTTP %{http_code}' -X POST localhost:4311/api/time-off/2/reject

# UI proof: attach a screenshot/record produced by a browser tool
harness evidence capture time-off AC-4 --attach shot.png -- echo "visual check pending-buttons"
```

Each capture writes `.harness/evidence/<slug>/<AC-n>.log` (command, exit code, timestamp,
`headCommit`, SHA-256) and updates `manifest.json`. `harness doctor` then verifies, without
reading any prose: every declared `AC-<n>` has a passing entry, every referenced artifact
exists on disk (phantom-evidence detection), evidence is not stale relative to HEAD, and
every visual artifact was **displayed** (see below).

## Display Receipt (show, don't file)

Capturing an artifact is not proof if the human never sees it. After capturing visual
evidence (images or videos), the agent must:

1. **Render each visual attachment inline in the conversation** using its harness-native
   file/image reading tool (Claude Code `Read`, pi `read`, opencode `read`, …). This works
   in every supported harness — no per-harness detection needed.
2. **Record the receipt** so the manifest knows the human saw it:

```bash
harness evidence display time-off AC-4
```

`harness doctor` **fails** on any visual evidence captured without a display receipt.
Re-capturing an AC replaces its entry and clears the receipt, so new screenshots must be
shown again. Receipts are only required for entries with image/video attachments.

The session closing recap is **rendered from the manifest**, not written from memory:
list each AC with its test and evidence status exactly as `doctor` reports them.

## Evidence Rules

1. **Evidence before status transitions:** Capture and verify proof *before* moving a work item to `In Review`, `Testing`, or `Done`, and before claiming completion.
2. **UI changes require visual proof:** Use the runtime verification commands or tools configured in `.harness/config.json` to exercise the real flow and save screenshots/videos.
3. **API / CLI / library changes require executable proof:** Record passing test runs and representative command/response outputs.
4. **Link, never bloat:** Reference exact evidence file paths (only paths the capture tool wrote or `--attach` registered) in the tracker issue comment and the corresponding `.harness/features/<slug>.md` entry. Never reference an artifact you have not verified exists.
5. **Show, don't file:** Visual evidence must be rendered inline in the conversation for the human **before** any status change, and acknowledged with `harness evidence display <slug> <AC-n>`. `harness doctor` fails on visual evidence without a receipt.
6. **Stay invisible:** All evidence stays under `.harness/evidence/` (excluded from Git via `info/exclude`).
