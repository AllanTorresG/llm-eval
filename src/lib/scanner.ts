import { readdir } from "node:fs/promises";
import path from "node:path";
import { runGit } from "./git.ts";
import { HARNESS_DIR, type ScanResult } from "./types.ts";

export interface ScanOptions {
  /** Root-level harness-managed filenames to omit from scan output (e.g. our own AGENTS.md, RTK.md, CLAUDE.local.md). */
  ignoreRootFiles?: ReadonlySet<string>;
}

async function listRepoFiles(repoRoot: string): Promise<string[]> {
  // Prefer Git's own file list so any ecosystem's .gitignore rules are respected automatically.
  const gitRes = await runGit(repoRoot, ["ls-files", "--cached", "--others", "--exclude-standard"]);
  if (gitRes.exitCode === 0 && gitRes.stdout.length > 0) {
    return gitRes.stdout.split("\n").filter((p) => p.length > 0);
  }

  // Fallback for non-git directories (only skips VCS and harness internals)
  const collected: string[] = [];
  const walk = async (dir: string, prefix: string, depth: number): Promise<void> => {
    if (depth > 4) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === HARNESS_DIR) {
        continue;
      }
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(path.join(dir, entry.name), rel, depth + 1);
      } else if (entry.isFile()) {
        collected.push(rel);
      }
    }
  };
  await walk(repoRoot, "", 0);
  return collected;
}

function countExtensions(repoFiles: string[]): Array<{ ext: string; files: number }> {
  const counts = new Map<string, number>();

  for (const relPath of repoFiles) {
    const ext = path.extname(relPath).toLowerCase();
    const key = ext || "(no-ext)";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([ext, files]) => ({ ext, files }))
    .sort((a, b) => b.files - a.files || a.ext.localeCompare(b.ext));
}

/**
 * Pure, tool- and language-agnostic repository inventory.
 * Collects structural facts from Git and the filesystem without hardcoding any
 * language maps, build manifests, CI providers, linters, or task runners.
 */
export async function scanRepository(
  repoRoot: string,
  options: ScanOptions = {},
): Promise<ScanResult> {
  const ignoreRootFiles = options.ignoreRootFiles ?? new Set<string>();
  const projectName = path.basename(repoRoot);

  const rawFiles = await listRepoFiles(repoRoot);
  const repoFiles = rawFiles.filter(
    (rel) =>
      rel !== HARNESS_DIR &&
      !rel.startsWith(`${HARNESS_DIR}/`) &&
      !rel.startsWith(".git/") &&
      !ignoreRootFiles.has(rel),
  );

  const rootFileSet = new Set<string>();
  const rootDirSet = new Set<string>();

  for (const rel of repoFiles) {
    const slashIdx = rel.indexOf("/");
    if (slashIdx === -1) {
      rootFileSet.add(rel);
    } else {
      rootDirSet.add(rel.slice(0, slashIdx));
    }
  }

  const rootFiles = [...rootFileSet].sort((a, b) => a.localeCompare(b));
  const rootDirs = [...rootDirSet].sort((a, b) => a.localeCompare(b));

  const rootMarkdownFiles = rootFiles.filter((f) => /\.(md|mdx)$/i.test(f));

  // All tracked/unignored files inside top-level dot-directories (discovers CI, hooks, editor/agent configs generically)
  const dotFiles = repoFiles
    .filter((rel) => {
      const firstSegment = rel.split("/")[0] ?? "";
      return firstSegment.startsWith(".") && rel.includes("/");
    })
    .sort((a, b) => a.localeCompare(b));

  return {
    schemaVersion: 1,
    scannedAt: new Date().toISOString(),
    projectName,
    totalFiles: repoFiles.length,
    extensions: countExtensions(repoFiles),
    rootFiles,
    rootDirs,
    dotFiles,
    rootMarkdownFiles,
  };
}
