---
name: harness-discovery
description: Explore and explain how any platform feature works from a product perspective with verified code anchors—combining the Feature Map and Graphify, and mapping unmapped features first under harness Feature Map rules.
---

# Harness Discovery (Feature & Code Orientation)

The bridge between engineer and agent for understanding how any feature works in the platform: **product behavior first, backed by Graphify-verified code references**.

Discovery is **read-only on product code**—it never edits production or test code and never claims work is verified or complete. The only files it may create or update (always with human confirmation) are `.harness/features/<slug>.md`, `.harness/features/INDEX.md`, optionally new domain terms in `.harness/config.json` (`glossary`), and—only if the engineer explicitly asks for a baseline capture—tool-written entries under `.harness/evidence/<slug>/`.

## Steps

1. **Frame the question and load harness context**
   - Identify what the engineer wants to understand: a specific feature, a user flow, a business rule, or a broader area of the platform.
   - Read `.harness/features/INDEX.md`, the `glossary` in `.harness/config.json`, and `.harness/graphify-meta.json` (never load raw `.harness/graphify-out/graph.json` via `cat` or `python`).
   - Check Graphify freshness: compare `headCommit` in `.harness/graphify-meta.json` against `git rev-parse --short HEAD`. If `.harness/graphify-out/graph.json` is missing or behind HEAD, refresh it deterministically (always via `GRAPHIFY_OUT`, never bare `graphify extract` or `--out .harness`):
     ```bash
     GRAPHIFY_OUT=.harness/graphify-out graphify extract . --code-only
     ```
     (or run `harness refresh --graphify`).
   - If the engineer asks a broad orientation question ("what exists around X?"), list matching features from `.harness/features/INDEX.md` alongside unmapped areas surfaced with `graphify query "<topic>" --graph .harness/graphify-out/graph.json --budget 1500`, then confirm which feature to inspect first.

2. **Check Feature Map coverage — map first if unmapped**
   - Look up the feature in `.harness/features/INDEX.md`.
   - **If already mapped:**
     - Read `.harness/features/<slug>.md` and cross-check its Code Anchors against Graphify (`graphify explain` / `graphify query`) and targeted reads of the anchored files to detect drift between the Feature Map and current code.
     - If code and Feature Map diverge, surface the exact delta and propose updating `.harness/features/<slug>.md` with human confirmation rather than silently trusting stale prose.
   - **If NOT mapped (mandatory map-first gate):**
     - Do **not** leave feature understanding ephemeral in chat—map the feature first following `.harness/docs/feature-map-spec.md`:
       1. **Orient in code via Graphify first** (avoid blind `find`/`grep`):
          - `graphify query "<feature or flow>" --graph .harness/graphify-out/graph.json --budget 1500` (add `--dfs` to trace a linear call chain)
          - `graphify explain "<symbol-or-file>" --graph .harness/graphify-out/graph.json`
          - `graphify path "<entry-symbol>" "<core-symbol>" --graph .harness/graphify-out/graph.json`
          - `graphify affected "<symbol-or-file>" --graph .harness/graphify-out/graph.json`
          - Read only the targeted source files and existing tests Graphify points to, confirming real entry points, domain rules, edge cases, and runtime contracts (code is audited truth).
       2. **Draft `.harness/features/<slug>.md` per `.harness/docs/feature-map-spec.md`** (lean bullets and tables only, using domain glossary terms):
          - **Business Purpose:** What user problem it solves in plain domain language.
          - **Entry Points & Reachability:** Exact routes, UI navigation steps, CLI commands, API endpoints, and preconditions/auth/test data.
          - **Business Rules & Invariants:** Domain rules enforced in code, edge cases, and explicit non-goals.
          - **Code Anchors:** Graphify-verified files and key symbols with brief responsibilities.
          - **Verification Criteria & Evidence:** Concrete criteria, each with a stable id (`AC-1`, `AC-2`, …) and a declared evidence type (`[exec]`, `[ui]`, or `[both]`) plus how to exercise it. Leave evidence pending until captured via `harness evidence capture`—never invent or link phantom evidence artifacts.
       3. **Validate with the human before writing:**
          - Share the draft and explicitly flag anything inferred from code that needs product confirmation (intended behavior vs. accidental edge cases, non-goals, and each AC's declared `[exec]`/`[ui]`/`[both]` type).
          - Once confirmed, write `.harness/features/<slug>.md` and register it in `.harness/features/INDEX.md` (`Active` for live behavior, `Draft` if rules are still open). If new domain terms surfaced, offer to add them to `glossary` in `.harness/config.json` and run `harness refresh`.

3. **Deliver a product-first walkthrough with verified code anchors**
   - Explain the feature from **product behavior down to code**, never as a raw file dump:
     1. **Product summary:** What the feature does, who uses it, and how it fits into the platform (in glossary terms).
     2. **User journey & entry points:** How a user or caller reaches it (routes, screens, API/CLI), required auth/state, happy path, and key states or transitions.
     3. **Business rules, invariants & edge cases:** Rules that always hold, failure/rejection paths, and explicit non-goals or caveats.
     4. **Code orientation (verified anchors):** Concise table or flow tracing the Graphify-verified files and symbols (`file` / `symbol` → role in the feature), plus key upstream/downstream dependencies or blast radius (`graphify affected` / `path`) so the engineer knows exactly where to open the editor.
     5. **Verification & evidence status:** Declared `AC-<n>` criteria and their `[exec]`/`[ui]`/`[both]` proof paths, noting whether fresh evidence exists in `.harness/evidence/<slug>/manifest.json` or is not yet captured (never claim "verified" from code existence alone).
     6. **Drift or ambiguities (if any):** Gaps between Feature Map, project docs, and live code.

4. **Show the feature live via configured `verification` tooling (opt-in)**
   - Run this step **only when the engineer asks to see the feature in action** (or accepts an explicit offer)—never run live browsers or servers by default during a quick orientation.
   - Follow the **Runtime Verification** configuration in `AGENTS.md` / `.harness/config.json` (`verification.commands`, `verification.baseUrl`, `verification.notes`)—tool-agnostic: use whatever the repo configures (e.g. `agent-browser`, Playwright, a browser MCP, or API/CLI smoke commands) and reach the feature using its documented **Entry Points & Reachability**.
   - Stay observational and invisible: target only the configured local/test `baseUrl`, ask before any action that mutates non-disposable data, store temporary captures in OS temp or inside `.harness/` (never in the tracked repo tree), and if the app/environment is not running, report it cleanly without blocking discovery.
   - Choose the mode matching what the engineer asked for:
     - **Live walkthrough (default):** Navigate the flow, capture screenshots or representative output, **inspect every visual** with your native image-reading tool, **and show them inline in your reply** (put the snippet the CLI prints on its own line — `::orca-visual{file="..."}` in Orca, `![<label>](file:///...)` elsewhere; link videos as `[<label>](file:///...)`) (*show, don't file*). Do **not** modify `.harness/evidence/<slug>/manifest.json` or claim the feature passed verification.
     - **Baseline capture (only when explicitly requested):** If the engineer wants to record baseline evidence for declared `AC-<n>` criteria (e.g. right after mapping an unmapped feature), run `harness evidence capture <slug> <AC-n> ...` (respecting `[exec]`/`[ui]`/`[both]`), inspect visual attachments, put the CLI's snippet on its own line in your reply (`::orca-visual{file="..."}` in Orca, `![...](file:///...)` elsewhere), and record the receipt with `harness evidence display <slug> <AC-n>`.
   - Discovery only demonstrates **current behavior as-is**—never run the completion gate or emit a completion verdict (that belongs exclusively to `harness-verify`).

5. **Guide interactive exploration**
   - End with 2–3 concrete, graph-grounded next directions so the engineer can steer the session:
     - See the feature live (capture screenshots/output of the current screen or flow using the repo's configured `verification` tooling).
     - Trace a specific rule, branch, or integration deeper (`graphify explain` / `path` + targeted file read).
     - Inspect blast radius and neighboring features (`graphify affected`) before scoping a change.
     - Check related historical context or open tickets in the configured issue tracker (per **Issue Tracker Access** in `AGENTS.md`, if configured and helpful).
     - Refine `.harness/features/<slug>.md` if the walkthrough exposed outdated rules or missing edge cases.

6. **Hand off cleanly if exploration becomes work**
   - Discovery never crosses into editing production code. If the engineer decides to build, fix, or refactor based on what was found, hand off to **`harness-prework`** (to lock down changed rules and AC evidence types) → **`harness-work`**.
   - Keep the harness invisible: confirm `git status` shows zero harness artifacts.
