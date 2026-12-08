import { copyFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { getHeadCommit } from "./git.ts";
import {
  EVIDENCE_REL_DIR,
  type EvidenceEntry,
  type EvidenceManifest,
  evidenceManifestRelPath,
  isRecord,
} from "./types.ts";

/** Normalizes a raw acceptance-criterion id to the canonical `AC-<n>` form. */
function normalizeAcId(raw: string): string {
  const acMatch = raw
    .trim()
    .toUpperCase()
    .match(/^AC-(\d+)$/);
  if (!acMatch) {
    throw new Error(
      `Invalid acceptance-criterion id "${raw}": expected the form AC-<n> (e.g. AC-2).`,
    );
  }
  return `AC-${acMatch[1]}`;
}

/** Extensions treated as evidence artifacts when scanning feature files for phantom links. */
const EVIDENCE_EXT_RE = String.raw`(?:png|jpe?g|webp|gif|webm|mp4|mov|log|txt)`;

/** Matches repo-relative or relative references that point at an evidence artifact. */
const EVIDENCE_REF_RE = new RegExp(
  String.raw`(?:[\w.@-]+/)*evidence/[\w.@/-]+\.` + EVIDENCE_EXT_RE,
  "gi",
);

/** Extensions of artifacts that must be rendered inline in the conversation (images/videos). */
const VISUAL_EVIDENCE_EXT_RE = String.raw`(?:png|jpe?g|webp|gif|webm|mp4|mov)`;
const VISUAL_EVIDENCE_PATH_RE = new RegExp(`${VISUAL_EVIDENCE_EXT_RE}$`, "i");

/** True when an evidence artifact path is an image or video that humans must see inline. */
export function isVisualEvidencePath(artifactPath: string): boolean {
  return VISUAL_EVIDENCE_PATH_RE.test(artifactPath);
}

/** True when an evidence entry carries at least one visual (image/video) attachment. */
export function hasVisualAttachments(entry: EvidenceEntry): boolean {
  return entry.attachments.some((a) => isVisualEvidencePath(a.path));
}

/** Extracts stable acceptance-criterion ids (AC-1, AC-12, ...) from markdown content. */
export function extractAcIds(content: string): string[] {
  const matches = content.matchAll(/\bAC-(\d+)\b/g);
  const ids = new Set<string>();
  for (const m of matches) {
    ids.add(`AC-${m[1]}`);
  }
  return [...ids].sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
}

export interface EvidenceLinkScan {
  /** Repo-relative evidence paths referenced by feature files. */
  referenced: Array<{ fromFile: string; ref: string }>;
  /** Subset of referenced paths that do not exist on disk (phantom evidence). */
  missing: Array<{ fromFile: string; ref: string }>;
  /** Acceptance-criterion ids declared per feature file. */
  featureAcIds: Array<{ file: string; slug: string; acIds: string[] }>;
  /** Every feature file scanned (including ones that declare no AC ids). */
  featureFiles: Array<{ file: string; slug: string }>;
}

/**
 * Scans feature markdown files for evidence artifact references and verifies each
 * one exists on disk. Catches "phantom evidence": summaries or feature entries that
 * link artifacts the agent never actually produced.
 */
export async function scanEvidenceLinks(
  repoRoot: string,
  featureDirAbs: string,
): Promise<EvidenceLinkScan> {
  const referenced: EvidenceLinkScan["referenced"] = [];
  const featureAcIds: EvidenceLinkScan["featureAcIds"] = [];
  const featureFiles: EvidenceLinkScan["featureFiles"] = [];
  const files = await readdir(featureDirAbs, { withFileTypes: true }).catch(() => []);
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith(".md") || file.name === "INDEX.md") continue;
    const absPath = path.join(featureDirAbs, file.name);
    const content = await Bun.file(absPath).text();
    const slug = file.name.replace(/\.md$/, "");
    featureFiles.push({ file: `.harness/features/${file.name}`, slug });
    for (const match of content.matchAll(EVIDENCE_REF_RE)) {
      referenced.push({ fromFile: `.harness/features/${file.name}`, ref: match[0] });
    }
    const acIds = extractAcIds(content);
    if (acIds.length > 0) {
      featureAcIds.push({
        file: `.harness/features/${file.name}`,
        slug,
        acIds,
      });
    }
  }

  const missing: EvidenceLinkScan["missing"] = [];
  for (const item of referenced) {
    const candidates: string[] = [];
    if (item.ref.startsWith(".harness/")) {
      candidates.push(path.join(repoRoot, item.ref));
    } else {
      // Relative links resolve from the feature file's directory; also try repo root.
      candidates.push(path.resolve(featureDirAbs, item.ref));
      candidates.push(path.join(repoRoot, ".harness", item.ref.replace(/^(\.\.\/)+/, "")));
    }
    let exists = false;
    for (const candidate of candidates) {
      if (await Bun.file(candidate).exists()) {
        exists = true;
        break;
      }
    }
    if (!exists) missing.push(item);
  }

  return { referenced, missing, featureAcIds, featureFiles };
}

export async function readEvidenceManifest(
  repoRoot: string,
  slug: string,
): Promise<EvidenceManifest | null> {
  const absPath = path.join(repoRoot, evidenceManifestRelPath(slug));
  const file = Bun.file(absPath);
  if (!(await file.exists())) return null;
  try {
    const raw = await file.json();
    if (!isRecord(raw) || raw.schemaVersion !== 1 || !Array.isArray(raw.entries)) return null;
    return raw as unknown as EvidenceManifest;
  } catch {
    return null;
  }
}

async function writeEvidenceManifest(
  repoRoot: string,
  manifest: EvidenceManifest,
): Promise<string> {
  const relPath = evidenceManifestRelPath(manifest.slug);
  const absPath = path.join(repoRoot, relPath);
  await mkdir(path.dirname(absPath), { recursive: true });
  await Bun.write(absPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return relPath;
}

async function sha256OfFile(absPath: string): Promise<string> {
  const bytes = await Bun.file(absPath).bytes();
  return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
}

export interface EvidenceCaptureOptions {
  repoRoot: string;
  slug: string;
  /** Acceptance-criterion id, normalized to `AC-<n>`. */
  acId: string;
  /** Shell command executed to produce the evidence. */
  command: string;
  /** Existing files (absolute or repo-relative) to copy into the evidence folder. */
  attachments?: string[];
}

export interface EvidenceCaptureResult {
  entry: EvidenceEntry;
  manifestPath: string;
  /** True when the captured command exited 0. */
  ok: boolean;
}

/**
 * Executes the verification command and records the outcome as an evidence entry.
 * The manifest is only ever written here, so agents cannot claim evidence that the
 * harness did not actually capture.
 */
export async function captureEvidence(
  options: EvidenceCaptureOptions,
): Promise<EvidenceCaptureResult> {
  const { repoRoot, slug, command } = options;
  const acId = normalizeAcId(options.acId);

  const featureAbs = path.join(repoRoot, ".harness", "features", `${slug}.md`);
  if (!(await Bun.file(featureAbs).exists())) {
    throw new Error(
      `Missing .harness/features/${slug}.md — evidence must be coupled to a Feature Map entry.`,
    );
  }

  // Windows has no POSIX shell; cmd.exe with /d /s /c is the equivalent
  // single-command interpreter (/s preserves quoting of the command string).
  const shellArgs =
    process.platform === "win32" ? ["cmd.exe", "/d", "/s", "/c", command] : ["sh", "-c", command];
  const proc = Bun.spawn(shellArgs, {
    cwd: repoRoot,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const exitCode = await proc.exited;

  const headCommit = await getHeadCommit(repoRoot);
  const capturedAt = new Date().toISOString();
  const evidenceDirRel = `${EVIDENCE_REL_DIR}/${slug}`;
  const logRel = `${evidenceDirRel}/${acId}.log`;
  const logAbs = path.join(repoRoot, logRel);

  const logContent = [
    "# harness evidence capture",
    `# acId: ${acId}`,
    `# slug: ${slug}`,
    `# command: ${command}`,
    `# exitCode: ${exitCode}`,
    `# capturedAt: ${capturedAt}`,
    `# headCommit: ${headCommit ?? "unknown"}`,
    "",
    stdout,
    stderr ? `--- stderr ---\n${stderr}` : "",
  ]
    .filter((part) => part !== "")
    .join("\n");
  await mkdir(path.dirname(logAbs), { recursive: true });
  await Bun.write(logAbs, logContent.endsWith("\n") ? logContent : `${logContent}\n`);
  const logSha256 = await sha256OfFile(logAbs);

  const attachments: EvidenceEntry["attachments"] = [];
  for (const attachment of options.attachments ?? []) {
    const srcAbs = path.isAbsolute(attachment) ? attachment : path.join(repoRoot, attachment);
    if (!(await Bun.file(srcAbs).exists())) {
      throw new Error(`Attachment not found: ${attachment}`);
    }
    const destRel = `${evidenceDirRel}/${path.basename(attachment)}`;
    const destAbs = path.join(repoRoot, destRel);
    await mkdir(path.dirname(destAbs), { recursive: true });
    await copyFile(srcAbs, destAbs);
    attachments.push({ path: destRel, sha256: await sha256OfFile(destAbs) });
  }

  const entry: EvidenceEntry = {
    acId,
    command,
    exitCode,
    capturedAt,
    headCommit: headCommit ?? undefined,
    logPath: logRel,
    logSha256,
    attachments,
  };

  const manifest = (await readEvidenceManifest(repoRoot, slug)) ?? {
    schemaVersion: 1,
    slug,
    entries: [],
  };
  manifest.entries = [...manifest.entries.filter((e) => e.acId !== acId), entry];
  const manifestPath = await writeEvidenceManifest(repoRoot, manifest);

  return { entry, manifestPath, ok: exitCode === 0 };
}

export interface EvidenceBlockOptions {
  repoRoot: string;
  slug: string;
  /** Acceptance-criterion id, normalized to `AC-<n>`. */
  acId: string;
  /** Why the evidence cannot be captured. Required — the gap must never be silent. */
  reason: string;
}

export interface EvidenceBlockResult {
  entry: EvidenceEntry;
  manifestPath: string;
}

/**
 * Records a blocked evidence entry: the acceptance criterion exists but its proof
 * could not be captured (environment unreachable, credentials missing, …). This is
 * the only legitimate way to close an AC without captured proof — it makes the gap
 * explicit, auditable, and visible in `harness doctor` instead of an improvised
 * downgrade. Capturing evidence for the same AC later replaces the blocked entry.
 */
export async function blockEvidence(options: EvidenceBlockOptions): Promise<EvidenceBlockResult> {
  const { repoRoot, slug } = options;
  const acId = normalizeAcId(options.acId);
  const reason = options.reason.trim();
  if (reason === "") {
    throw new Error(
      'A block reason is required: harness evidence block <slug> <AC-n> --reason "..."',
    );
  }

  const featureAbs = path.join(repoRoot, ".harness", "features", `${slug}.md`);
  if (!(await Bun.file(featureAbs).exists())) {
    throw new Error(
      `Missing .harness/features/${slug}.md — evidence must be coupled to a Feature Map entry.`,
    );
  }

  const headCommit = await getHeadCommit(repoRoot);
  const blockedAt = new Date().toISOString();
  const evidenceDirRel = `${EVIDENCE_REL_DIR}/${slug}`;
  const logRel = `${evidenceDirRel}/${acId}.blocked.log`;
  const logAbs = path.join(repoRoot, logRel);

  const logContent = [
    "# harness evidence block",
    `# acId: ${acId}`,
    `# slug: ${slug}`,
    `# reason: ${reason}`,
    `# blockedAt: ${blockedAt}`,
    `# headCommit: ${headCommit ?? "unknown"}`,
    "",
    "No evidence captured. This entry exists to make the gap explicit and auditable.",
    "Capture real proof later with `harness evidence capture` to replace it.",
    "",
  ].join("\n");
  await mkdir(path.dirname(logAbs), { recursive: true });
  await Bun.write(logAbs, logContent);

  const entry: EvidenceEntry = {
    acId,
    command: "",
    exitCode: -1,
    capturedAt: blockedAt,
    headCommit: headCommit ?? undefined,
    logPath: logRel,
    logSha256: await sha256OfFile(logAbs),
    attachments: [],
    status: "blocked",
    blockReason: reason,
  };

  const manifest = (await readEvidenceManifest(repoRoot, slug)) ?? {
    schemaVersion: 1,
    slug,
    entries: [],
  };
  manifest.entries = [...manifest.entries.filter((e) => e.acId !== acId), entry];
  const manifestPath = await writeEvidenceManifest(repoRoot, manifest);

  return { entry, manifestPath };
}

export interface EvidenceDisplayResult {
  entry: EvidenceEntry;
  manifestPath: string;
}

/**
 * Records a display receipt: the agent confirms it rendered the visual evidence
 * (screenshots/recordings) inline in the conversation for the human. `harness doctor`
 * fails on visual evidence captured without a receipt. Re-capturing an AC replaces
 * its entry and clears the receipt, so new screenshots must be shown again.
 */
export async function markEvidenceDisplayed(options: {
  repoRoot: string;
  slug: string;
  acId: string;
}): Promise<EvidenceDisplayResult> {
  const { repoRoot, slug } = options;
  const acId = normalizeAcId(options.acId);

  const manifest = await readEvidenceManifest(repoRoot, slug);
  if (!manifest) {
    throw new Error(
      `No evidence manifest for '${slug}'. Capture evidence first: harness evidence capture ${slug} ${acId} -- <command>`,
    );
  }
  const entry = manifest.entries.find((e) => e.acId === acId);
  if (!entry) {
    throw new Error(`No captured evidence for ${acId} of '${slug}'.`);
  }
  if (!hasVisualAttachments(entry)) {
    throw new Error(
      `${acId} of '${slug}' has no image/video attachments; a display receipt is only required for visual evidence.`,
    );
  }

  entry.displayedAt = new Date().toISOString();
  const manifestPath = await writeEvidenceManifest(repoRoot, manifest);
  return { entry, manifestPath };
}
