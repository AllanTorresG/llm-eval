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

/** Extensions treated as evidence artifacts when scanning feature files for phantom links. */
const EVIDENCE_EXT_RE = String.raw`(?:png|jpe?g|webp|gif|webm|mp4|mov|log|txt)`;

/** Matches repo-relative or relative references that point at an evidence artifact. */
const EVIDENCE_REF_RE = new RegExp(
  String.raw`(?:[\w.@-]+/)*evidence/[\w.@/-]+\.` + EVIDENCE_EXT_RE,
  "gi",
);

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
  const files = await readdir(featureDirAbs, { withFileTypes: true }).catch(() => []);
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith(".md") || file.name === "INDEX.md") continue;
    const absPath = path.join(featureDirAbs, file.name);
    const content = await Bun.file(absPath).text();
    for (const match of content.matchAll(EVIDENCE_REF_RE)) {
      referenced.push({ fromFile: `.harness/features/${file.name}`, ref: match[0] });
    }
    const acIds = extractAcIds(content);
    if (acIds.length > 0) {
      featureAcIds.push({
        file: `.harness/features/${file.name}`,
        slug: file.name.replace(/\.md$/, ""),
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

  return { referenced, missing, featureAcIds };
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
  const acMatch = options.acId
    .trim()
    .toUpperCase()
    .match(/^AC-(\d+)$/);
  if (!acMatch) {
    throw new Error(
      `Invalid acceptance-criterion id "${options.acId}": expected the form AC-<n> (e.g. AC-2).`,
    );
  }
  const acId = `AC-${acMatch[1]}`;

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
