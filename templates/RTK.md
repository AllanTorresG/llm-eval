## Shell Discipline (RTK)

Keep shell usage tight, deterministic, and low-noise:

- Prefer `rtk` (when installed on PATH) for verbose commands such as `git status`, `git diff`, test runners, and linters to keep context compact.
- Run targeted checks (single test file, scoped lint, focused `git diff --stat`) before full-suite runs; avoid dumping raw logs or multi-thousand-line outputs into context.
- Never run destructive Git commands (`reset --hard`, `push --force`, `clean -fd`) without explicit human approval.
- Never stage or commit harness-managed invisible files (`AGENTS.md`, `RTK.md`, `CLAUDE.local.md`, `.harness/`, `.claude/skills/harness-*`).
