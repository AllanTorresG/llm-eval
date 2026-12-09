import path from "node:path";
import {
  getGitStatusPorcelain,
  isIgnored,
  resolveExcludePath,
  resolveGitRoot,
} from "../lib/git.ts";
import { inspectManagedDrift, readManifest } from "../lib/manifest.ts";
import {
  type DiagnosticCheck,
  EXCLUDE_MARKER_END,
  EXCLUDE_MARKER_START,
  type VerifyResult,
} from "../lib/types.ts";

export async function runVerify(targetDir: string): Promise<VerifyResult> {
  const repoRoot = await resolveGitRoot(targetDir);
  const checks: DiagnosticCheck[] = [];

  const manifest = await readManifest(repoRoot);
  if (!manifest) {
    checks.push({
      id: "manifest.exists",
      label: "Harness manifest",
      status: "fail",
      detail: "Missing .harness/MANIFEST.json — run `harness install` first.",
    });
    return { ok: false, checks };
  }
  checks.push({
    id: "manifest.exists",
    label: "Harness manifest",
    status: "ok",
    detail: `Found ${
      manifest.harnessVersion.startsWith("v")
        ? manifest.harnessVersion
        : `v${manifest.harnessVersion}`
    } (${manifest.entries.length} tracked entries).`,
  });

  // 1. Check info/exclude managed block
  const excludePath = await resolveExcludePath(repoRoot);
  const excludeFile = Bun.file(excludePath);
  const excludeContent = (await excludeFile.exists()) ? await excludeFile.text() : "";
  const hasBlock =
    excludeContent.includes(EXCLUDE_MARKER_START) && excludeContent.includes(EXCLUDE_MARKER_END);
  checks.push({
    id: "git.exclude_block",
    label: "Git exclude block",
    status: hasBlock ? "ok" : "fail",
    detail: hasBlock
      ? `Managed block present in ${excludePath}.`
      : `Managed exclude block missing in ${excludePath}. Run \`harness refresh\`.`,
  });

  // 2. Check git check-ignore on all untracked harness root paths
  const rootPathsToIgnore: string[] = [".harness/"];
  if (!manifest.existingAgentsTracked) rootPathsToIgnore.push("AGENTS.md");
  if (!manifest.existingRtkTracked) rootPathsToIgnore.push("RTK.md");
  const claudeEntry = manifest.entries.find((e) => e.path === "CLAUDE.local.md");
  if (claudeEntry) rootPathsToIgnore.push("CLAUDE.local.md");
  for (const entry of manifest.entries) {
    if (entry.path.startsWith(".claude/") || entry.path.startsWith(".agents/")) {
      rootPathsToIgnore.push(entry.path);
    }
  }

  const notIgnored: string[] = [];
  for (const rel of rootPathsToIgnore) {
    if (!(await isIgnored(repoRoot, rel))) {
      notIgnored.push(rel);
    }
  }
  checks.push({
    id: "git.check_ignore",
    label: "Git ignore verification",
    status: notIgnored.length === 0 ? "ok" : "fail",
    detail:
      notIgnored.length === 0
        ? `All harness entries ignored by Git (${rootPathsToIgnore.join(", ")}).`
        : `Not ignored by Git: ${notIgnored.join(", ")}`,
  });

  // 3. Verify git status --porcelain does not report any harness entry
  const statusLines = await getGitStatusPorcelain(repoRoot);
  const harnessPaths = new Set(manifest.entries.map((e) => e.path));
  const leaked = statusLines.filter((line) => {
    const filePart = line.slice(3).trim();
    return (
      filePart === ".harness" || filePart.startsWith(".harness/") || harnessPaths.has(filePart)
    );
  });
  checks.push({
    id: "git.invisibility",
    label: "Git status invisibility",
    status: leaked.length === 0 ? "ok" : "fail",
    detail:
      leaked.length === 0
        ? "Zero harness artifacts visible in `git status`."
        : `Harness files visible in git status: ${leaked.join("; ")}`,
  });

  // 4. Verify managed files match manifest checksums and symlinks resolve
  const drift = await inspectManagedDrift(repoRoot, manifest);
  if (drift.ok) {
    checks.push({
      id: "manifest.drift",
      label: "Managed file integrity",
      status: "ok",
      detail: "All managed files and symlinks match MANIFEST.json byte-for-byte.",
    });
  } else {
    const parts: string[] = [];
    if (drift.missing.length > 0) parts.push(`missing: ${drift.missing.join(", ")}`);
    if (drift.drifted.length > 0) parts.push(`drifted: ${drift.drifted.join(", ")}`);
    if (drift.brokenSymlinks.length > 0) {
      parts.push(`broken symlinks: ${drift.brokenSymlinks.join(", ")}`);
    }
    checks.push({
      id: "manifest.drift",
      label: "Managed file integrity",
      status: "fail",
      detail: `${parts.join(" | ")}. Run \`harness refresh\` to reset drift.`,
    });
  }

  // 5. Inform if existing AGENTS.md was tracked in Git
  if (manifest.existingAgentsTracked) {
    const fallbackExists = await Bun.file(path.join(repoRoot, ".harness/AGENTS.md")).exists();
    checks.push({
      id: "override.tracked_agents",
      label: "Pre-existing tracked AGENTS.md",
      status: fallbackExists ? "warn" : "fail",
      detail: fallbackExists
        ? "Repo tracks AGENTS.md in Git; harness preserved it untouched and rendered `.harness/AGENTS.md` (linked via `CLAUDE.local.md`)."
        : "Expected fallback `.harness/AGENTS.md` is missing.",
    });
  }

  const ok = checks.every((c) => c.status !== "fail");
  return { ok, checks };
}
