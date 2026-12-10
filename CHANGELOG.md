# Changelog

All notable changes to the harness tool. Versions are git-derived (`git describe`); see tags.

## Unreleased

### Features

- add `harness-qa` skill: exploratory QA, dogfooding, and bug-hunts run inside the harness (the runtime tool, e.g. `agent-browser`, is an instrument — not a substitute); findings use defect ids (`D-<n>`) coupled to `.harness/qa/<slug>.md`, are captured under `.harness/evidence/`, must be shown inline, and are filed as tracker issues with severity labels
- `harness evidence capture`/`block` accept QA ids `Q-<n>` (passing coverage proof) and `D-<n>` (defect) in addition to `AC-<n>`; both are coupled to `.harness/qa/<slug>.md`
- `harness doctor` (`evidence.qa_coverage`) fails when a QA session declares `Q-<n>` checks without captured/displayed evidence, so a clean sweep ("no defects") must still be evidenced and shown inline
- `harness doctor` (`evidence.ui_criteria`) warns (fail in `--strict`) when a feature documents a `- UI:` entry point but declares no `[ui]/[both]` AC — advisory only; `harness evidence gate` still accepts executable-only ACs

### Fixes

- screenshots attached to any AC (including `[exec]`) are treated as visual evidence and require an inline display receipt; guidance updated so real-UI walkthroughs attach (`--attach`) and show the screenshot, or record a `Q-<n> [ui]` QA check — never cite an unregistered "captura arriba"
- `harness doctor` fails (`evidence.location`) when feature/QA files reference screenshots from OS temp (`%TEMP%`, `/tmp`, …) instead of `.harness/evidence/`, so evidence cannot silently escape the harness; `scanEvidenceLinks` now also scans `.harness/qa/`
- render evidence screenshots inline in Orca by emitting a `::orca-visual{file="..."}` page into `ORCA_CHAT_SCRATCH_DIR` instead of Markdown `file:///` images (which Orca does not render); Markdown remains the fallback for other clients

## v0.5.0 — 2026-12-10

### Features

- require inline markdown embeds for visual evidence display

### Other

- Merge pull request #6 from deleonn/feat/inline-visual-display

All notable changes to the harness tool. Versions are git-derived (`git describe`); see tags.

## v0.4.0 — 2026-12-09

### Features

- add harness-discovery skill

### Fixes

- avoid extra trailing newline when release updates package.json

### Other

- Merge pull request #5 from deleonn/feat/harness-discovery

All notable changes to the harness tool. Versions are git-derived (`git describe`); see tags.

## v0.3.1 — 2026-12-09

### Fixes

- avoid double v prefix in verify version label

All notable changes to the harness tool. Versions are git-derived (`git describe`); see tags.

## v0.3.0 — 2026-12-09

### Features

- split harness-work into work → prove → close pipeline
- couple evidence type to AC declarations across capture, gate, and doctor

### Other

- Merge pull request #4 from deleonn/feat/evidence-type-coupling
- refactor: rename harness-prove skill to harness-verify

All notable changes to the harness tool. Versions are git-derived (`git describe`); see tags.

## v0.2.0 — 2026-12-08

### Features

- enforce in-session evidence delivery via evidence gate, blocked state, and strict doctor
- optional GitHub Release creation via --gh flag

### Other

- Merge pull request #3 from deleonn/feat/evidence-gate-in-session

All notable changes to the harness tool. Versions are git-derived (`git describe`); see tags.

## v0.1.0 — 2026-12-07

### Features

- git-derived versioning with stale-project detection and agentic release script
- enforce inline display of visual evidence via display receipts
- make issue tracker configuration agnostic with MCP, CLI, and HTTP/REST support
- couple evidence to acceptance criteria (TDD for evidence)
- expose harness skills to Agent Skills agents via .agents/skills symlinks
- make pair programming the base methodology with plan-first, checkpoints, and role rotation
- track work in Linear and expose skills to Claude Code as managed links
- implement invisible agent harness CLI, templates, and SDLC skills

### Fixes

- make harness Windows-compatible (cmd.exe evidence spawn, graphify spawn seam, symlink drift, CRLF frontmatter)
- use GRAPHIFY_OUT to keep Graphify output and cache inside .harness/
- preserve graphify-meta on skip and guide explicit Graphify CLI queries

### Other

- Merge pull request #2 from AllanTorresG/fix/windows-compatibility
- docs: document Graphify installation via the official graphifyy PyPI package
- Merge pull request #1 from deleonn/pair-programming-model
- docs: document evidence coupling in README pair programming model
- merge: sync main (agents skills support) into pair-programming-model
- docs: add workflow flow section to README
- docs: add skills table to README
- docs: add MCP fallback rule to use CLI or REST API when unavailable
- refactor: make scanner, config, and skills fully tool- and language-agnostic
- initial commit, docs without plan
