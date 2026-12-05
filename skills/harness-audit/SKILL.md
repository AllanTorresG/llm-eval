---
name: harness-audit
description: Optional Post-work session audit—review broken rules or recurring agent mistakes and encode them into deterministic lint/type/test checks while removing bad codebase copies.
---

# Harness Audit (Post-work Session Audit)

Post-work is a **session audit**, not work validation. Run it **only** when the session surfaced broken rules, hacks, or recurring mistakes, and **only with explicit human approval**.

## Steps

1. **Review session friction and broken rules**
   - List each convention violated, workaround attempted, or repeated correction required during the session.
   - Ignore one-off typos; focus on failure modes an agent is likely to repeat if left unchecked.

2. **Classify using the Inverted Pyramid**
   - For each issue, determine the lowest deterministic layer that can prevent it permanently:
     1. **Codebase:** Bad examples currently sitting in the repo that future agents will copy.
     2. **Static analysis:** Linter/analyzer rule using the repo's own static analysis tooling, strict compiler/type constraint, or architecture test.
     3. **Runtime verification:** Automated test or runtime behavioral assertion.
     4. **Prose (last resort):** Only irreducible semantic guidance that no automated check can express.

3. **Propose concrete deterministic fixes**
   - Present a short list of proposed changes to the human and confirm which ones to implement now.
   - Do **not** default to adding more prose rules to `AGENTS.md` when a static check can enforce the rule.

4. **Encode approved checks and clean existing copies**
   - For each approved static check:
     - Add the static check/rule with an error message that explicitly states **what to do instead**.
     - Add a test proving the rule fails on the forbidden pattern and passes on the compliant pattern.
     - Remove **every existing copy** of the bad pattern in the codebase so agents stop copying it.
   - Run the repo's configured deterministic checks from `.harness/config.json` to verify green status.

5. **Close cleanly**
   - Record any accepted convention decision in project documentation (for residual semantic limits only) and link it from the tracker issue if tracked.
   - Propose a separate, small commit for the guardrail change and commit only with human approval.
