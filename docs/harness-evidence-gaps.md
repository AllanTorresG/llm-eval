# Evidence Gaps: the v0.2.0 incident and what closed them

This note records a real failure mode observed with harness v0.2.0, the mechanical
gaps that allowed it, what the `feat/evidence-type-coupling` change closes, and what
remains open. It exists so future corrections target the right layer (checks, not
prose) and so the remaining gaps are tracked instead of rediscovered.

## The incident

An agent working a billing-plans feature with the harness installed:

1. Implemented AC-9–AC-13 with tests and captured executable evidence (`evidence capture`
   with mocked-Stripe test logs). The gate passed — legitimately, per the v0.2.0 rules.
2. Never captured visual captures of the real flow: its own task plan had marked manual
   Stripe verification as "optional but recommended".
3. Omitted the unexecuted part **in silence** — no `harness evidence block`, no surfaced
   gap.
4. When the human later asked for real captures, the agent exercised real Stripe and
   immediately found 2 real bugs ("Phase 0 is invalid") — proof that the mocked evidence
   proved nothing about the real flow.

The agent did not violate the rules as written. **The rules allowed the liberties.**
That is the diagnosis this note encodes: where an agent *can* take a liberty, the
probability of skipping process steps goes up — even when the prose says otherwise.

## Gaps found (v0.2.0) and their resolution

| # | Gap | Resolution |
| --- | --- | --- |
| 1 | The gate accepted executable evidence for UI ACs: no evidence *type* existed, so mocked unit tests satisfied a screen-flow criterion. | **Closed.** ACs declare `[exec]`/`[ui]`/`[both]` in the feature file; the gate has a `wrong-type` hard failure; `doctor` fails on mismatches (`evidence.type_coupling`). |
| 2 | `doctor` only failed on "visual without display receipt", never on "UI AC without visual". An AC with only logs was never flagged incomplete. | **Closed.** Type mismatch is a hard `doctor` failure regardless of display receipts. |
| 3 | No coupling between the AC and the *expected* evidence type; the spec allowed one or the other without forcing the right one. | **Closed.** The declaration lives in the feature file (the same file the gate reads) and is enforced at three points: capture, gate, doctor. |
| 4 | `evidence capture --attach` with a trivial command (`-- echo …`) produced a "captured" visual entry — the attachment was a receipt with no verification behind it. | **Partially closed.** `[ui]`/`[both]` captures now *require* a visual attachment (executable-only is rejected at capture time), and `--script <file>` copies the verification script into the evidence folder with a SHA-256 so the manifest records *what* ran. Trivial-command detection itself is deliberately not implemented: "trivial" is not mechanically decidable, and the script receipt + real attachment closes the audit gap instead. |
| 5 | Freshness-by-HEAD forces re-capture of *all* evidence on any commit, with no notion of "same screens". | **Open.** See below. |
| 6 | `evidence block` satisfies the gate without human sign-off: an agent could close everything with invented reasons. | **Open.** See below. |

## Rules codified by this change

- Every AC declares its evidence type — `evidence: [exec] | [ui] | [both]` — in the
  feature file, next to its id.
- `[ui]`/`[both]` ACs cannot be closed by mocked tests or logs: `capture` rejects
  executable-only captures for them, and the gate reports `wrong-type`.
- `evidence capture` supports `--script` for visual evidence: the verification script is
  copied into `.harness/evidence/<slug>/` and checksummed, so the manifest is auditable
  beyond an opaque one-liner.
- `harness doctor` renders the **full evidence matrix** (per AC: declared type, evidence
  state, display receipt, freshness) instead of only OK/FAIL — the human audits the
  table, not the prose.
- ACs with **no declared type** are declaration debt: `doctor` warns (fails under
  `--strict`) listing every undeclared AC.

## Still open (deliberately deferred)

1. **Human sign-off on gates and blocks.** `evidence block` and a gate pass with blocked
   rows currently need no human approval recorded. Candidate: a `--approve` receipt
   written to the manifest with timestamp, required before a recap with blocked rows may
   be presented as done.
2. **Path-scoped freshness for visual evidence.** HEAD-hash freshness re-captures
   everything on any commit. Candidate: scope staleness to the code anchors / entry
   points declared per AC (`git diff --name-only` between capture commits), so unrelated
   commits do not invalidate visual proof.

## Anti-pattern to avoid when fixing gaps here

Do **not** answer this incident by lengthening skill prose or adding process friction.
The incident happened *with* prose in place. Each gap above was closed by making the
wrong outcome impossible (or loudly failing) in the CLI — the Inverted Pyramid applied
to the harness itself.
