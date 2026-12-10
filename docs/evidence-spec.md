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

## Evidence-Type Coupling

Every AC also declares the **kind of proof** it requires, right next to its id in
the feature file:

| Marker | Proof required |
| --- | --- |
| `[exec]` | Executable proof: test/command output with a passing exit code. |
| `[ui]` | Visual proof: a screenshot/recording attachment of the real flow, rendered inline and receipted (`harness evidence display`). |
| `[both]` | Both: a passing command **and** a visual attachment. |

The declaration is mechanical, enforced by the tools — not by the agent's memory:

- `harness evidence capture` **refuses** an executable-only capture for an AC declared
  `[ui]`/`[both]`: the capture fails at capture time with instructions to attach the
  screenshot/recording the verification produced. Mocked unit tests and logs can never
  stand in for a UI criterion.
- `harness evidence gate` reports a `wrong-type` row (a hard failure) when captured
  evidence does not match the declared type.
- `harness doctor` fails on type mismatches (`evidence.type_coupling`) and surfaces ACs
  with **no declared type** as declaration debt (warning; failure under `--strict`).

Declare the type when the AC is written (pre-work), agree it with the human, and never
weaken it afterwards to make a capture pass — weakening a declaration to dodge a failing
check is a rule violation: surface it to the human.

Capture with the CLI so the manifest is written by the tool, never narrated by the agent:

```bash
# Executable proof (API, CLI, library): runs the command and records output + exit code
harness evidence capture time-off AC-2 -- curl -s -w '\nHTTP %{http_code}' -X POST localhost:4311/api/time-off/2/reject

# UI proof: attach a screenshot/record produced by a browser tool.
# --script (optional but preferred for [ui]/[both]) copies the verification script
# into the evidence folder and checksums it, so the manifest records *what* ran.
harness evidence capture time-off AC-4 --script verify-pending-buttons.sh --attach shot.png -- ./verify-pending-buttons.sh
```

For ACs declared `[ui]`/`[both]`, `--attach <visual file>` is **mandatory**: a capture
without an image/video attachment is rejected before the command even runs.

Each capture writes `.harness/evidence/<slug>/<AC-n>.log` (command, exit code, timestamp,
`headCommit`, SHA-256) and updates `manifest.json`. `harness doctor` then verifies, without
reading any prose: every declared `AC-<n>` has a passing entry, every referenced artifact
exists on disk (phantom-evidence detection), evidence is not stale relative to HEAD, and
every visual artifact was **displayed** (see below).

## Display Receipt (show, don't file)

Capturing an artifact is not proof if the human never sees it — and calling a file-reading
tool alone is not enough in GUI chat clients (e.g. Orca) that collapse tool-call outputs
into dropdowns outside the assistant's message. After capturing visual evidence (images or
videos), the agent must do **all three**:

1. **Inspect each visual attachment** with its harness-native file/image reading tool
   (Claude Code `Read`, pi `read`, opencode `read`, …) so the agent verifies the real
   pixels rather than narrating blind.
2. **Show each visual attachment inline in the reply to the human** by pasting the
   ready-to-paste snippet printed by `harness evidence capture` / `harness evidence display`
   on its own line:
   - **Orca:** when `ORCA_CHAT_SCRATCH_DIR` is set, the CLI writes a self-contained HTML
     page into that folder and prints a `::orca-visual{file="..."}` directive. Orca does
     **not** render Markdown `file://` images, so this directive is the only way to show
     screenshots inline. Paste it verbatim on its own line.
   - **Other clients:** the CLI prints `![AC-<n> — <file>](file:///...)` for images, or
     `[AC-<n> — <file>](file:///...)` for videos, using `file:///` URLs with `%20`-encoded
     spaces and forward slashes (formatted with `pathToFileURL`).
3. **Record the receipt** so the manifest knows the human saw it:

```bash
harness evidence display time-off AC-4
```

`harness doctor` **fails** on any visual evidence captured without a display receipt.
Re-capturing an AC replaces its entry and clears the receipt, so new screenshots must be
shown again. Receipts are only required for entries with image/video attachments.

Attachments are **type-independent**: an `[exec]` AC may still carry a supplementary
screenshot/recording via `--attach`. Once attached, it is visual evidence and `harness
doctor` fails until it is shown inline and receipted. So when a session exercises the real
UI while proving an `[exec]` AC, attach the screenshot to that capture (or record a
`Q-<n> [ui]` QA check) — never reference a capture (e.g. "captura arriba") that did not go
through the tool.

The session closing recap is **rendered from the manifest**, not written from memory:
list each AC with its test and evidence status exactly as `doctor` reports them.

## QA & Defect Evidence

Exploratory QA, dogfooding, and bug-hunts run under `harness-qa` and use the same
capture tool with **QA ids** instead of acceptance criteria:

- `Q-<n>` — a visited flow that **passed** (passing coverage proof). A clean sweep
  still needs `Q-<n>` evidence: "no defects found" is a result to prove, not a
  reason to file nothing.
- `D-<n>` — a **defect** finding. It carries no declared evidence type and never
  gates completion.

```bash
# Passing flow — required even when zero defects are found
harness evidence capture qa-2026-12-09 Q-1 --script check.sh --attach ok.png -- ./check.sh
harness evidence display qa-2026-12-09 Q-1
# Defect
harness evidence capture qa-2026-12-09 D-1 --script repro.sh --attach bug.png -- ./repro.sh
harness evidence display qa-2026-12-09 D-1
```

- QA evidence is coupled to a QA session doc at `.harness/qa/<slug>.md`, which must
  exist first; captures land in `.harness/evidence/<slug>/` like any other.
- `Q-<n>` checks may declare `[exec]`/`[ui]`/`[both]`; `[ui]`/`[both]` reject
  executable-only captures exactly like ACs. `harness doctor` (`evidence.qa_coverage`)
  **fails** on any declared `Q-<n>` without passing evidence at HEAD or a display
  receipt for its visuals, and warns on QA docs that declare no `Q-<n>` at all.
- `harness evidence gate` ignores `Q-<n>`/`D-<n>` ids (they are not ACs), but
  `harness doctor` still requires a display receipt for their visual attachments.
- Every defect must be filed as a tracker issue with a `severity:high|medium|low`
  label and `status:queued`; the QA recap renders a feature→status coverage matrix.
- Never leave QA captures in `%TEMP%`/OS temp or in chat only — the runtime tool
  (e.g. `agent-browser`) is the instrument, not the evidence store. `harness doctor`
  **fails** (`evidence.location`) when feature/QA files reference OS-temp paths.

## Blocked Evidence Protocol

When proof **cannot** be captured (environment unreachable, missing credentials, external
service down, …), the gap must be explicit and auditable — never improvised downgraded
into a passing log:

```bash
harness evidence block <slug> <AC-n> --reason "staging DB unreachable from dev machine"
```

This writes a `blocked` entry (with reason, timestamp, HEAD) to the manifest. Blocked
entries satisfy `harness evidence gate` but `harness doctor` keeps them visible with their
reason, and the session recap must state them as blocked — not as passing. Later, capturing
real evidence for the same AC replaces the blocked entry. If a block reason is not a real
environmental constraint, it is a rule violation: surface it to the human.

## Evidence Gate (session completion)

Before **claiming completion** in the conversation (before the closing recap is presented
as done), run:

```bash
harness evidence gate <slug>
```

It fails mechanically when any declared `AC-<n>` lacks passing evidence at HEAD or an
explicit block, when the captured evidence does not match the AC's declared `[exec]`/`[ui]`/`[both]`
type (`wrong-type`), or when visual evidence was never displayed in the session. Evidence is
**provided by the agent in the session** (captured, rendered inline, recap rendered from
the manifest) — that is the proof, and the gate is its checklist. The issue tracker is out
of scope: commenting there or moving ticket states is **optional** and human-decided; never
post a completion/closing comment without human approval.

## Evidence Rules

1. **Evidence delivered in the session, before completion claims:** Deliver proof in the conversation — captured, rendered, recapped — before claiming completion. `harness evidence gate <slug>` enforces this mechanically. Tracker state moves are downstream and human-decided.
2. **UI changes require visual proof:** Use the runtime verification commands or tools configured in `.harness/config.json` to exercise the real flow and save screenshots/videos. ACs covering user-facing behavior must be declared `[ui]` or `[both]`; the capture tool rejects executable-only proof for them. A feature that documents a `- UI:` entry point should declare at least one `[ui]/[both]` AC — `harness doctor` (`evidence.ui_criteria`) warns when it doesn't (advisory; `harness evidence gate` still accepts executable-only ACs).
3. **API / CLI / library changes require executable proof:** Record passing test runs and representative command/response outputs.
4. **Link, never bloat:** Reference exact evidence file paths (only paths the capture tool wrote or `--attach` registered) in the corresponding `.harness/features/<slug>.md` entry. Never reference an artifact you have not verified exists. Referencing them in a tracker comment is optional and human-decided.
5. **Show, don't file:** Visual evidence must be inspected with your native image tool **and** shown inline in your reply for the human (paste the snippet the CLI prints on its own line — `::orca-visual{file="..."}` under Orca, `![AC-<n> — <file>](file:///...)` elsewhere; link videos) **before** claiming completion, then acknowledged with `harness evidence display <slug> <AC-n>`. `harness doctor` fails on visual evidence without a receipt.
6. **Blocked is a state, not an excuse:** If proof cannot be captured, record it with `harness evidence block` and state it explicitly. Never substitute a weaker artifact and present it as proof.
7. **Stay invisible:** All evidence stays under `.harness/evidence/` (excluded from Git via `info/exclude`).
