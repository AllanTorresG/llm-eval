import path from "node:path";
import {
  extractAcDeclarations,
  formatVisualEvidenceEmbeds,
  hasVisualAttachments,
  isVisualEvidencePath,
  readEvidenceManifest,
  requiresVisualEvidence,
} from "./evidence.ts";
import { getHeadCommit } from "./git.ts";
import type { AcEvidenceType } from "./types.ts";

export interface EvidenceGateRow {
  acId: string;
  /** Evidence type declared for this AC in the feature file (null = undeclared). */
  declaredType: AcEvidenceType | null;
  /** "captured" = passing evidence at HEAD; "blocked" = explicit block with reason; anything else fails. */
  state: "captured" | "blocked" | "missing" | "failed" | "stale" | "undisplayed" | "wrong-type";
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
 * - every AC declared `[ui]`/`[both]` carries visual evidence (screenshot/
 *   recording attachment) — executable-only logs never satisfy a UI criterion;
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

  const declarations = extractAcDeclarations(await Bun.file(featureAbs).text());
  const headCommit = await getHeadCommit(repoRoot);

  if (declarations.length === 0) {
    return {
      ok: false,
      slug,
      headCommit,
      rows: [
        {
          acId: "—",
          declaredType: null,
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

  for (const { id: acId, evidence } of declarations) {
    const push = (state: EvidenceGateRow["state"], detail: string): void => {
      rows.push({ acId, declaredType: evidence, state, detail });
    };
    const entry = entriesByAc.get(acId);
    if (!entry) {
      push(
        "missing",
        `no captured evidence. Capture with \`harness evidence capture ${slug} ${acId} -- <command>\`, or record an explicit block with \`harness evidence block ${slug} ${acId} --reason "..."\`.`,
      );
      continue;
    }
    if (entry.status === "blocked") {
      push("blocked", `blocked: ${entry.blockReason ?? "(no reason recorded)"}`);
      continue;
    }
    if (entry.exitCode !== 0) {
      push("failed", `evidence command exited ${entry.exitCode}. Re-capture until it passes.`);
      continue;
    }
    // Type coupling: a [ui]/[both] AC declared in the feature file is not proved by
    // executable-only evidence. Mocked unit tests and logs are not visual proof.
    if (requiresVisualEvidence(evidence) && !hasVisualAttachments(entry)) {
      push(
        "wrong-type",
        `${acId} is declared [${evidence}] but the captured evidence is executable-only (no image/video attachment). Re-capture exercising the real flow with --attach <screenshot|recording>.`,
      );
      continue;
    }
    if (hasVisualAttachments(entry) && !entry.displayedAt) {
      const embeds = await formatVisualEvidenceEmbeds({
        repoRoot,
        acId,
        slug,
        artifactPaths: entry.attachments
          .filter((a) => isVisualEvidencePath(a.path))
          .map((a) => a.path),
      });
      push(
        "undisplayed",
        `visual evidence was never shown inline in the session. Inspect each attachment with your native image tool, then put this on its own line in your reply:\n${embeds.join("\n")}\nThen run \`harness evidence display ${slug} ${acId}\`.`,
      );
      continue;
    }
    if (headCommit && entry.headCommit && entry.headCommit !== headCommit) {
      push(
        "stale",
        `captured at ${entry.headCommit}, HEAD is ${headCommit}. Re-capture against the current code.`,
      );
      continue;
    }
    const kind = hasVisualAttachments(entry) ? ", visual displayed" : ", executable";
    push("captured", `passing at HEAD (${headCommit ?? "unknown"})${kind}`);
  }

  return {
    ok: rows.every((r) => r.state === "captured" || r.state === "blocked"),
    slug,
    headCommit,
    rows,
  };
}
