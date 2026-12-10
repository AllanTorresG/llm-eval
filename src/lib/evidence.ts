import { copyFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getHeadCommit } from "./git.ts";
import { isOrcaVisualsEnabled, writeOrcaVisualPage } from "./orca.ts";
import {
  type AcEvidenceType,
  EVIDENCE_REL_DIR,
  type EvidenceEntry,
  type EvidenceManifest,
  QA_REL_DIR,
  evidenceManifestRelPath,
  isRecord,
} from "./types.ts";

/**
 * Normalizes a raw evidence id to one of:
 * - `AC-<n>` — acceptance criterion (Feature Map),
 * - `Q-<n>` — QA check that passed (passing coverage proof),
 * - `D-<n>` — QA defect finding.
 */
function normalizeEvidenceId(raw: string): string {
  const match = raw
    .trim()
    .toUpperCase()
    .match(/^(AC|Q|D)-(\d+)$/);
  if (!match) {
    throw new Error(
      `Invalid evidence id "${raw}": expected AC-<n> (acceptance criterion), Q-<n> (QA check), or D-<n> (QA defect).`,
    );
  }
  return `${match[1]}-${match[2]}`;
}

/** True when an evidence id belongs to a QA session (`Q-<n>` check or `D-<n>` defect). */
function isQaEvidenceId(id: string): boolean {
  return id.startsWith("Q-") || id.startsWith("D-");
}

/** True when an evidence id refers to a QA defect finding (vs a passing QA check). */
function isDefectId(id: string): boolean {
  return id.startsWith("D-");
}

/**
 * Returns the markdown document that couples an evidence id to documented
 * behavior: the Feature Map entry for `AC-<n>`, or the QA session doc for `Q-<n>`/
 * `D-<n>`. Keeps evidence anchored to written scope instead of free-floating captures.
 */
async function resolveEvidenceSource(repoRoot: string, slug: string, id: string): Promise<string> {
  const rel = isQaEvidenceId(id) ? `${QA_REL_DIR}/${slug}.md` : `.harness/features/${slug}.md`;
  const abs = path.join(repoRoot, rel);
  if (!(await Bun.file(abs).exists())) {
    throw new Error(
      isQaEvidenceId(id)
        ? `Missing ${rel} — QA evidence must be coupled to a QA session doc. Run harness-qa to create it first.`
        : `Missing ${rel} — evidence must be coupled to a Feature Map entry.`,
    );
  }
  return abs;
}

/** Extensions treated as evidence artifacts when scanning feature files for phantom links. */
const EVIDENCE_EXT_RE = String.raw`(?:png|jpe?g|webp|gif|webm|mp4|mov|log|txt)`;

/** Matches repo-relative or relative references that point at an evidence artifact. */
const EVIDENCE_REF_RE = new RegExp(
  String.raw`(?:[\w.@-]+/)*evidence/[\w.@/-]+\.` + EVIDENCE_EXT_RE,
  "gi",
);

/**
 * Matches evidence artifacts referenced from an OS temp location (`%TEMP%`,
 * `$TMPDIR`, `/tmp/`, `\Temp\`) instead of `.harness/evidence/`. Such captures
 * bypass the manifest, are never shown inline, and vanish with the temp dir —
 * `harness doctor` fails them and points back to `harness evidence capture`.
 */
const TEMP_EVIDENCE_REF_RE = new RegExp(
  String.raw`(?:%TEMP%|\$TMPDIR|\$env:TEMP|\/tmp\/|\\Temp\\)[^\s"')<>]*?\.` + EVIDENCE_EXT_RE,
  "gi",
);

/** Extensions of image artifacts that render inline via Markdown `![alt](url)`. */
const IMAGE_EVIDENCE_EXT_RE = String.raw`(?:png|jpe?g|webp|gif)`;
const IMAGE_EVIDENCE_PATH_RE = new RegExp(`\\.${IMAGE_EVIDENCE_EXT_RE}$`, "i");

/** Extensions of artifacts that must be rendered inline in the conversation (images/videos). */
const VISUAL_EVIDENCE_EXT_RE = String.raw`(?:png|jpe?g|webp|gif|webm|mp4|mov)`;
const VISUAL_EVIDENCE_PATH_RE = new RegExp(`${VISUAL_EVIDENCE_EXT_RE}$`, "i");

/** True when an evidence artifact path is a raster image that renders via `![alt](url)`. */
export function isImageEvidencePath(artifactPath: string): boolean {
  return IMAGE_EVIDENCE_PATH_RE.test(artifactPath);
}

/** True when an evidence artifact path is an image or video that humans must see inline. */
export function isVisualEvidencePath(artifactPath: string): boolean {
  return VISUAL_EVIDENCE_PATH_RE.test(artifactPath);
}

/**
 * Formats a ready-to-paste Markdown embed for a visual evidence artifact so the
 * human sees it inline in the assistant's reply (not hidden inside collapsed
 * tool-call outputs). Uses `pathToFileURL` so spaces and Windows drive paths
 * never break Markdown parsing. Images use `![alt](file://...)`; videos use a
 * clickable `[alt](file://...)` link because Markdown image syntax does not
 * render video containers.
 *
 * Markdown is only the fallback: Orca does not render these inline. Prefer
 * `formatVisualEvidenceEmbeds`, which emits an Orca `::orca-visual` page when the
 * session supports it.
 */
export function formatVisualEvidenceEmbed(
  repoRoot: string,
  acId: string,
  artifactPath: string,
): string {
  const absPath = path.isAbsolute(artifactPath)
    ? artifactPath
    : path.resolve(repoRoot, artifactPath);
  const fileUrl = pathToFileURL(absPath).href;
  const safeName = path.basename(artifactPath).replace(/[[\]]/g, "");
  const label = `${acId} — ${safeName}`;
  return isImageEvidencePath(artifactPath) ? `![${label}](${fileUrl})` : `[${label}](${fileUrl})`;
}

export interface VisualEvidenceEmbedsOptions {
  repoRoot: string;
  /** Acceptance-criterion id, used in captions and the Orca page title. */
  acId: string;
  /** Repo-relative or absolute artifact paths (images and/or recordings). */
  artifactPaths: string[];
  /** Feature slug, used in the Orca page filename/title. */
  slug?: string;
  /** Force legacy Markdown output even inside an Orca session (e.g. tests). */
  forceMarkdown?: boolean;
}

/** Resolves a repo-relative or absolute artifact path to an absolute path. */
function resolveArtifactPath(repoRoot: string, artifactPath: string): string {
  return path.isAbsolute(artifactPath) ? artifactPath : path.resolve(repoRoot, artifactPath);
}

/**
 * Formats ready-to-paste snippets that show visual evidence inline in the
 * assistant's reply.
 *
 * - Inside an Orca chat (`ORCA_CHAT_SCRATCH_DIR` set) with at least one image,
 *   writes a self-contained HTML page into the scratch dir and returns the
 *   `::orca-visual{file="..." title="..."}` directive Orca renders inline. This
 *   is required because Orca does not render Markdown `file://` images.
 * - Otherwise (other clients, or recordings only) falls back to Markdown
 *   `![AC-n — file](file:///...)` image embeds and `[AC-n — file](file:///...)`
 *   links for videos.
 */
export async function formatVisualEvidenceEmbeds(
  options: VisualEvidenceEmbedsOptions,
): Promise<string[]> {
  const { repoRoot, acId, artifactPaths, slug } = options;
  const visuals = artifactPaths.filter((p) => isVisualEvidencePath(p));
  if (visuals.length === 0) return [];

  if (!options.forceMarkdown && isOrcaVisualsEnabled()) {
    const images = visuals.filter((p) => isImageEvidencePath(p));
    const videos = visuals.filter((p) => !isImageEvidencePath(p));
    if (images.length > 0) {
      const directive = await writeOrcaVisualPage({
        title: `${acId} evidence${slug ? ` — ${slug}` : ""}`,
        slug,
        acId,
        images: images.map((p) => ({
          absPath: resolveArtifactPath(repoRoot, p),
          caption: `${acId} — ${path.basename(p)}`,
        })),
        videos: videos.map((p) => resolveArtifactPath(repoRoot, p)),
      });
      if (directive) return [directive];
    }
  }

  return visuals.map((p) => formatVisualEvidenceEmbed(repoRoot, acId, p));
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

/**
 * An acceptance criterion as declared in the feature file: stable id plus its
 * declared evidence type. `evidence` is `null` when the AC line carries no
 * `[exec]`/`[ui]`/`[both]` marker — declaration debt surfaced by `harness doctor`.
 */
export interface AcDeclaration {
  id: string;
  evidence: AcEvidenceType | null;
}

/**
 * Parses `AC-<n>`/`Q-<n>` declarations with optional evidence type markers from
 * markdown. A marker may follow the id (`[ui]`, `` `[exec]` ``, `[both]`,
 * case-insensitive, backticks optional). Duplicate ids collapse to the first
 * declaration that carries a type marker.
 */
function extractDeclarations(content: string, prefix: "AC" | "Q"): AcDeclaration[] {
  const re = new RegExp(`\\b${prefix}-(\\d+)\\b(?:\\s*\`?\\[(exec|ui|both)\`?\`?)?`, "gi");
  const byId = new Map<string, AcDeclaration>();
  for (const match of content.matchAll(re)) {
    const id = `${prefix}-${match[1]}`;
    const rawType = match[2]?.toLowerCase();
    const evidence: AcEvidenceType | null =
      rawType === "exec" || rawType === "ui" || rawType === "both" ? rawType : null;
    const existing = byId.get(id);
    if (!existing || (existing.evidence === null && evidence !== null)) {
      byId.set(id, { id, evidence });
    }
  }
  return [...byId.values()].sort(
    (a, b) => Number(a.id.slice(prefix.length + 1)) - Number(b.id.slice(prefix.length + 1)),
  );
}

/** Parses AC declarations (`AC-<n> [exec|ui|both]`) from a feature file. */
export function extractAcDeclarations(content: string): AcDeclaration[] {
  return extractDeclarations(content, "AC");
}

/** Parses QA check declarations (`Q-<n> [exec|ui|both]`) from a QA session doc. */
export function extractQaDeclarations(content: string): AcDeclaration[] {
  return extractDeclarations(content, "Q");
}

/** True when the declared evidence type requires a visual (image/video) artifact. */
export function requiresVisualEvidence(declared: AcEvidenceType | null): boolean {
  return declared === "ui" || declared === "both";
}

/** True when a feature file documents a UI entry point (`- UI: /route`, `- UI: ...`). */
export function featureHasUiEntryPoint(content: string): boolean {
  return /^[ \t]*[-*][ \t]*UI[ \t]*:/im.test(content);
}

/** True when any declared criterion/check requires visual proof. */
export function hasVisualDeclaration(declarations: AcDeclaration[]): boolean {
  return declarations.some((d) => d.evidence === "ui" || d.evidence === "both");
}

export interface EvidenceLinkScan {
  /** Repo-relative evidence paths referenced by feature/QA files. */
  referenced: Array<{ fromFile: string; ref: string }>;
  /** Subset of referenced paths that do not exist on disk (phantom evidence). */
  missing: Array<{ fromFile: string; ref: string }>;
  /**
   * Evidence-like artifacts referenced from OS temp (`%TEMP%`, `/tmp/`, …) instead
   * of `.harness/evidence/`. These bypass the manifest and can never be shown inline.
   */
  external: Array<{ fromFile: string; ref: string }>;
  /** Acceptance-criterion ids declared per feature file. */
  featureAcIds: Array<{ file: string; slug: string; acIds: string[] }>;
  /** AC declarations (id + declared evidence type) per feature file. */
  featureAcs: Array<{ file: string; slug: string; acs: AcDeclaration[] }>;
  /** Every feature file scanned (including ones that declare no AC ids). */
  featureFiles: Array<{ file: string; slug: string }>;
  /** UI-entry-point vs visual-criterion coverage per feature file. */
  featureUi: Array<{
    file: string;
    slug: string;
    hasUiEntryPoint: boolean;
    hasVisualAc: boolean;
  }>;
  /** QA check declarations (`Q-<n>`) per QA session doc. */
  qaChecks: Array<{ file: string; slug: string; acs: AcDeclaration[] }>;
  /** Every QA session doc scanned (including ones that declare no checks). */
  qaFiles: Array<{ file: string; slug: string }>;
}

/**
 * Scans feature and QA markdown files for evidence artifact references, verifies
 * each exists on disk, and flags references pointing at OS temp. Catches "phantom
 * evidence" (linked artifacts the agent never produced) and evidence that escaped
 * the harness into `%TEMP%`/`/tmp` (so it is never coupled or shown inline).
 */
export async function scanEvidenceLinks(
  repoRoot: string,
  featureDirAbs: string,
): Promise<EvidenceLinkScan> {
  const referenced: EvidenceLinkScan["referenced"] = [];
  const external: EvidenceLinkScan["external"] = [];
  const featureAcIds: EvidenceLinkScan["featureAcIds"] = [];
  const featureAcs: EvidenceLinkScan["featureAcs"] = [];
  const featureFiles: EvidenceLinkScan["featureFiles"] = [];
  const featureUi: EvidenceLinkScan["featureUi"] = [];
  const qaChecks: EvidenceLinkScan["qaChecks"] = [];
  const qaFiles: EvidenceLinkScan["qaFiles"] = [];

  const scanDirs: Array<{ abs: string; rel: string; collectFeatures: boolean }> = [
    { abs: featureDirAbs, rel: ".harness/features", collectFeatures: true },
    { abs: path.join(repoRoot, QA_REL_DIR), rel: QA_REL_DIR, collectFeatures: false },
  ];

  for (const dir of scanDirs) {
    const files = await readdir(dir.abs, { withFileTypes: true }).catch(() => []);
    for (const file of files) {
      if (!file.isFile() || !file.name.endsWith(".md") || file.name === "INDEX.md") continue;
      const absPath = path.join(dir.abs, file.name);
      const content = await Bun.file(absPath).text();
      const slug = file.name.replace(/\.md$/, "");
      const fromFile = `${dir.rel}/${file.name}`;
      if (dir.collectFeatures) {
        featureFiles.push({ file: fromFile, slug });
        const acDecls = extractAcDeclarations(content);
        featureUi.push({
          file: fromFile,
          slug,
          hasUiEntryPoint: featureHasUiEntryPoint(content),
          hasVisualAc: hasVisualDeclaration(acDecls),
        });
        const acIds = extractAcIds(content);
        if (acIds.length > 0) {
          featureAcIds.push({ file: fromFile, slug, acIds });
          featureAcs.push({
            file: fromFile,
            slug,
            acs: acDecls,
          });
        }
      } else {
        qaFiles.push({ file: fromFile, slug });
        const qaDecls = extractQaDeclarations(content);
        if (qaDecls.length > 0) {
          qaChecks.push({ file: fromFile, slug, acs: qaDecls });
        }
      }
      for (const match of content.matchAll(EVIDENCE_REF_RE)) {
        referenced.push({ fromFile, ref: match[0] });
      }
      for (const match of content.matchAll(TEMP_EVIDENCE_REF_RE)) {
        external.push({ fromFile, ref: match[0] });
      }
    }
  }

  const missing: EvidenceLinkScan["missing"] = [];
  for (const item of referenced) {
    const candidates: string[] = [];
    if (item.ref.startsWith(".harness/")) {
      candidates.push(path.join(repoRoot, item.ref));
    } else {
      // Relative links resolve from the referencing file's directory; also try repo root.
      const fromDirAbs = path.dirname(path.join(repoRoot, item.fromFile));
      candidates.push(path.resolve(fromDirAbs, item.ref));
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

  return {
    referenced,
    missing,
    external,
    featureAcIds,
    featureAcs,
    featureFiles,
    featureUi,
    qaChecks,
    qaFiles,
  };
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
  /** Verification script copied into the evidence folder so the manifest records what ran. */
  script?: string;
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
  const acId = normalizeEvidenceId(options.acId);
  const defect = isDefectId(acId);

  const sourceAbs = await resolveEvidenceSource(repoRoot, slug, acId);

  // Evidence-type coupling: a criterion declared [ui] or [both] cannot be proved by
  // an executable-only capture. The declaration lives in the feature file (AC-<n>) or
  // QA session doc (Q-<n>); the capture tool enforces it mechanically instead of
  // trusting the agent's narration. QA defects (`D-<n>`) carry no declared type.
  const visualAttachments = (options.attachments ?? []).filter((a) => isVisualEvidencePath(a));
  if (!defect) {
    const sourceContent = await Bun.file(sourceAbs).text();
    const declarations = isQaEvidenceId(acId)
      ? extractQaDeclarations(sourceContent)
      : extractAcDeclarations(sourceContent);
    const declaration = declarations.find((d) => d.id === acId);
    const requiresVisual = requiresVisualEvidence(declaration?.evidence ?? null);
    if (requiresVisual && visualAttachments.length === 0) {
      throw new Error(
        `${acId} of '${slug}' is declared [${declaration?.evidence}]: visual evidence is required. Attach the screenshot/recording the verification produced with --attach <file> (repeatable). Executable-only captures are not proof for UI checks.`,
      );
    }
  }

  // Fail fast on a missing verification script *before* executing the command, so a
  // doomed capture never writes a log or mutates the manifest.
  if (options.script) {
    const scriptAbs = path.isAbsolute(options.script)
      ? options.script
      : path.join(repoRoot, options.script);
    if (!(await Bun.file(scriptAbs).exists())) {
      throw new Error(`Verification script not found: ${options.script}`);
    }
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

  // Optional verification script: copied into the evidence folder and checksummed so
  // the manifest records *what* exercised the flow, not just an opaque one-liner.
  let scriptPath: string | undefined;
  let scriptSha256: string | undefined;
  if (options.script) {
    const srcAbs = path.isAbsolute(options.script)
      ? options.script
      : path.join(repoRoot, options.script);
    if (!(await Bun.file(srcAbs).exists())) {
      throw new Error(`Verification script not found: ${options.script}`);
    }
    const destRel = `${evidenceDirRel}/${acId}.script${path.extname(options.script)}`;
    const destAbs = path.join(repoRoot, destRel);
    await mkdir(path.dirname(destAbs), { recursive: true });
    await copyFile(srcAbs, destAbs);
    scriptPath = destRel;
    scriptSha256 = await sha256OfFile(destAbs);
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
    scriptPath,
    scriptSha256,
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
  const acId = normalizeEvidenceId(options.acId);
  const reason = options.reason.trim();
  if (reason === "") {
    throw new Error(
      'A block reason is required: harness evidence block <slug> <AC-n> --reason "..."',
    );
  }

  await resolveEvidenceSource(repoRoot, slug, acId);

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
  const acId = normalizeEvidenceId(options.acId);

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
