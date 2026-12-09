# How the Harness Works

## Layers

The harness is split into three layers:

1. **Project layer (`.harness/`):** Lives inside each target repository and holds everything the agent needs to work on that specific project.
2. **Tool layer (this repo):** Holds the harness definition and tooling to install it into any repository.
3. **Skills:** The glue. A minimal set of skills that tie everything together into a repeatable agentic workflow.

## The Inverted Pyramid

The lower an AI mistake happens, the harder and more expensive it is to fix. From bottom to top:

1. **Codebase (API design, architecture):** Agents inherit patterns straight from existing code. If they see a bad pattern, they copy it—often ignoring written rules.
2. **Static analysis (linters, types, compiler, tests, CI):** Deterministic guardrails. Violated rules belong here as automated checks.
3. **Verification (run it, prove it):** Give the agent tools like Playwright to run the app and capture screenshots or videos proving the work behaves as expected.
4. **Prose (rules, skills, `AGENTS.md`):** Markdown guidance. Useful for orientation, weak for strict enforcement.
5. **Human review:** Manual review by a developer—the most expensive backstop.

### Why This Matters: An Example

Because coding agents copy existing patterns, deterministic checks belong near the base of the pyramid so humans do not have to catch the same mistakes repeatedly.

When an agent writes sloppy code, do not just add a rule to `CLAUDE.md` hoping it will be remembered. Turn it into a linter rule (ESLint, Biome, etc.) that bans the pattern and explains the right approach in its error message.

For example, suppose a React menu flickers when opened. An agent might patch around it with a `setTimeout` hack to force an extra render tick:

```tsx
// Menu.tsx
// wait a tick to fix menu flickering, but the real fix would be a bigger change
setTimeout(() => { toggleMenu() }, 0);
```

If you only add "Do not use `setTimeout` to fix flickering" to `AGENTS.md`, the next time a modal or popover flickers, the agent sees both the prose rule *and* the `setTimeout` already sitting in the codebase. Prose cannot reliably beat live code examples. Soon `setTimeout` spreads across dozens of components, and the agent treats it as the standard pattern.

The real fix takes two steps:

1. **Codebase layer:** Remove every existing `setTimeout` hack so the agent stops copying it.
2. **Static analysis layer:** Add a lint rule banning that `setTimeout` pattern, with an error message pointing to the proper fix.

A useful prompt for this:

> Turn this correction into a lint rule, write the error so it says what to do instead, and remove the existing copies.

Even then, static checks only prove `setTimeout` is gone—they cannot prove the menu stopped flickering. That is what the **verification layer** is for. Paired with a **feature map** (describing user-facing features, how to reach them, and what proves they work), the agent runs the app, opens and closes the menu, and records screenshots or video as visual proof.

## Installing the Harness

This repository should provide an install script that can be run against any project to:

1. Add the harness files to `.git/info/exclude` so the setup stays invisible to Git.
2. Scan the repo and run a short onboarding interview so the agent understands how the project is structured and run.
3. Initialize `.harness/` and its invisible artifacts (`AGENTS.md`, `docs/`, feature map, and Graphify).
4. Verify that everything is excluded from Git and that the agent uses the harness artifacts instead of pre-existing project instructions.

## Feature Map and Graphify

These two artifacts are the core of the workflow: **Graphify** helps the agent understand the code, while the **feature map** helps it understand the business.

- **Feature map:** Lives in `.harness/features/` and is built with human guidance for both new and existing projects. Pairing it with a glossary in `AGENTS.md` keeps human and agent speaking the same language. Once a feature is implemented or updated, its feature map entry is updated along with verification evidence (screenshots and videos).
- **Graphify:** Generated deterministically using Graphify's own tooling.
- **Discovery (`harness-discovery`):** The on-demand glue between engineer and agent built on top of both artifacts. When an engineer wants to understand how any platform feature works from a product perspective with verified code anchors, `harness-discovery` combines the Feature Map and Graphify—and if the feature is not mapped yet, maps it first (with human validation) following `.harness/docs/feature-map-spec.md`.

## Workflow Stages

The workflow is split into three stages so the agent always knows *what* to do and *when*.

### Pre-work

Assumes the harness is already installed. Before writing code, confirm the feature map and Graphify are up to date. For a new feature, the user explains the business logic first so the feature map can be updated before implementation begins.

### In-work

The in-work stage runs across three skills, each with one mechanical job: **`harness-work`** aligns, builds with TDD, and captures interim evidence as ACs land; **`harness-verify`** runs the evidence gate loop and deterministic checks — the only path to a completion claim; **`harness-close`** commits with approval, updates the Feature Map, captures final evidence at the final HEAD, and renders the recap from tool output. The flow below applies within that pipeline:

1. Read the issue from the repo's configured issue tracker (Plane, Linear, Jira, GitHub Issues, etc.) using its configured interface (MCP, CLI, or HTTP/REST).
2. Cross-reference the ticket against the feature map, using Graphify for code context when needed.
3. Ask the user pointed questions until both sides agree on *what* to build and, more importantly, *how*.
4. Follow the same process every time. If a rule gets broken, tell the human so they can decide whether to turn it into a lint rule.
5. Comment on the tracker issue whenever decisions or requirements shift, keeping full traceability.
6. Use TDD so API design, business rules, and assumptions show up in tests first—tests are far cheaper to change than production code.
7. Capture verification evidence as needed, especially screenshots and videos for UI changes.
8. Move the issue across the tracker's workflow statuses (checking actual project/team statuses rather than assuming names).
9. Commit only with human approval, keeping commits small, frequent, and easy to roll back.

### Post-work

Once implementation is done, review which rules were broken during the session. Post-work is a **session audit**, not work validation. Not every session needs one; the agent flags when an audit is worth running and proceeds only with human approval.

## Core Philosophy

AI agents are non-deterministic: ask an agent to do the same task ten times and you will eventually get different results. The goal of this harness is to shrink that variance as much as possible.

That is why the entire workflow should fit into **a small set of focused skills—one per lifecycle stage** that steer the agent down a predictable path. Keep the harness lean—the skills, `.harness/` (feature map and Graphify), and clear operating rules are what matter most.
