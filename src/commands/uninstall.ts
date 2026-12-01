import { lstat, rm, unlink } from "node:fs/promises";
import path from "node:path";
import { removeExcludeBlock, resolveExcludePath, resolveGitRoot } from "../lib/git.ts";
import { readManifest } from "../lib/manifest.ts";
import { pruneEmptyClaudeDirs } from "../lib/renderer.ts";
import { HARNESS_DIR, MANIFEST_REL_PATH } from "../lib/types.ts";

export interface UninstallOptions {
  targetDir: string;
  /** When true, also removes project-owned files under .harness/ (features, config, evidence, graphify). */
  purge?: boolean;
}

export interface UninstallResult {
  repoRoot: string;
  removedPaths: string[];
  preservedOwned: string[];
  excludeBlockRemoved: boolean;
}

export async function runUninstall(options: UninstallOptions): Promise<UninstallResult> {
  const repoRoot = await resolveGitRoot(options.targetDir);
  const manifest = await readManifest(repoRoot);
  const removedPaths: string[] = [];
  const preservedOwned: string[] = [];

  if (manifest) {
    for (const entry of manifest.entries) {
      if (entry.ownership === "owned" && !options.purge) {
        preservedOwned.push(entry.path);
        continue;
      }
      const absPath = path.join(repoRoot, entry.path);
      const stat = await lstat(absPath).catch(() => null);
      if (stat) {
        await unlink(absPath);
        removedPaths.push(entry.path);
      }
    }
  }

  await pruneEmptyClaudeDirs(repoRoot);

  if (options.purge) {
    const harnessAbs = path.join(repoRoot, HARNESS_DIR);
    const stat = await lstat(harnessAbs).catch(() => null);
    if (stat) {
      await rm(harnessAbs, { recursive: true, force: true });
      removedPaths.push(`${HARNESS_DIR}/`);
    }
  } else {
    const manifestAbs = path.join(repoRoot, MANIFEST_REL_PATH);
    if (await Bun.file(manifestAbs).exists()) {
      await unlink(manifestAbs);
      removedPaths.push(MANIFEST_REL_PATH);
    }
    // Remove managed subdirectories inside .harness while keeping owned features/evidence/config
    for (const managedDir of ["docs", "skills"]) {
      const absDir = path.join(repoRoot, HARNESS_DIR, managedDir);
      const stat = await lstat(absDir).catch(() => null);
      if (stat) {
        await rm(absDir, { recursive: true, force: true });
      }
    }
  }

  const excludePath = await resolveExcludePath(repoRoot);
  const excludeBlockRemoved = await removeExcludeBlock(excludePath);

  return {
    repoRoot,
    removedPaths,
    preservedOwned,
    excludeBlockRemoved,
  };
}
