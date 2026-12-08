import path from "node:path";
import { extractAcIds, hasVisualAttachments, readEvidenceManifest } from "./evidence.ts";
import { getHeadCommit } from "./git.ts";

export interface EvidenceGateRow {
  acId: string;
  /** "captured" = passing evidence at HEAD; "blocked" = explicit block with reason; anything else fails. */
  state: "captured" | "blocked" | "missing" | "failed" | "stale" | "undisplayed";
  detail: string;
}

export interface EvidenceGateResult {
  ok: boolean;
  slug: string;
  headCommit?: string;
  rows: EvidenceGateRow[];
}

/**
 * Mechanical gate that must pass BEFORE the agent claims completion in the
 * conversation (before the closing recap is presented as done). It verifies,
 * without reading any prose:
 *
 * - the feature file declares at least one `AC-<n>` acceptance criterion;
 * - every declared AC has either passing evidence captured at HEAD, or an
 *   explicit `blocked` entry with a reason (`harness evidence block`);
 * - visual evidence was rendered inline in the session (`harness evidence display`).
 *
 * The evidence is delivered **in the session**: this gate is its checklist. The
 * issue tracker is out of scope — commenting there, or moving ticket states, is
 * optional and human-decided.
 */
export async function evaluateEvidenceGate(
  repoRoot: string,
  slug: string,
): Promise<EvidenceGateResult> {
  const featureAbs = path.join(repoRoot, ".harness", "features", `${slug}.md`);
  if (!(await Bun.file(featureAbs).exists())) {
    throw new Error(
      `Missing .harness/features/${slug}.md — the gate couples evidence to a Feature Map entry.`,
    );
  }

  const acIds = extractAcIds(await Bun.file(featureAbs).text());
  const headCommit = await getHeadCommit(repoRoot);

  if (acIds.length === 0) {
    return {
      ok: false,
      slug,
      headCommit,
      rows: [
        {
          acId: "—",
          state: "missing",
          detail:
            "Feature file declares no AC-<n> acceptance criteria. Declare them in the feature file (stable ids coupling test + evidence) before claiming completion.",
        },
      ],
    };
  }

  const manifest = await readEvidenceManifest(repoRoot, slug);
  const entriesByAc = new Map(manifest?.entries.map((e) => [e.acId, e]) ?? []);
  const rows: EvidenceGateRow[] = [];

  for (const acId of acIds) {
    const entry = entriesByAc.get(acId);
    if (!entry) {
      rows.push({
        acId,
        state: "missing",
        detail: `no captured evidence. Capture with \`harness evidence capture ${slug} ${acId} -- <command>\`, or record an explicit block with \`harness evidence block ${slug} ${acId} --reason "..."\`.`,
      });
      continue;
    }
    if (entry.status === "blocked") {
      rows.push({
        acId,
        state: "blocked",
        detail: `blocked: ${entry.blockReason ?? "(no reason recorded)"}`,
      });
      continue;
    }
    if (entry.exitCode !== 0) {
      rows.push({
        acId,
        state: "failed",
        detail: `evidence command exited ${entry.exitCode}. Re-capture until it passes.`,
      });
      continue;
    }
    if (hasVisualAttachments(entry) && !entry.displayedAt) {
      rows.push({
        acId,
        state: "undisplayed",
        detail: `visual evidence was never rendered inline in the session. Read each attachment with your native image tool, then run \`harness evidence display ${slug} ${acId}\`.`,
      });
      continue;
    }
    if (headCommit && entry.headCommit && entry.headCommit !== headCommit) {
      rows.push({
        acId,
        state: "stale",
        detail: `captured at ${entry.headCommit}, HEAD is ${headCommit}. Re-capture against the current code.`,
      });
      continue;
    }
    rows.push({ acId, state: "captured", detail: `passing at HEAD (${headCommit ?? "unknown"})` });
  }

  return {
    ok: rows.every((r) => r.state === "captured" || r.state === "blocked"),
    slug,
    headCommit,
    rows,
  };
}
