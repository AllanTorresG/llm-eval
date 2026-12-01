import { lstat, unlink } from "node:fs/promises";
import path from "node:path";
import { isTracked, resolveExcludePath, resolveGitRoot, upsertExcludeBlock } from "../lib/git.ts";
import { type GraphifyRunOptions, runGraphify } from "../lib/graphify.ts";
import { createFileEntry, readManifest, writeManifest } from "../lib/manifest.ts";
import { getHarnessToolRoot, getHarnessVersion } from "../lib/paths.ts";
import {
  planClaudeSkillLinks,
  pruneEmptyClaudeDirs,
  renderManagedArtifacts,
} from "../lib/renderer.ts";
import {
  CONFIG_REL_PATH,
  FEATURES_INDEX_REL_PATH,
  type GraphifyMeta,
  type HarnessManifest,
  type ManifestEntry,
  SCAN_REL_PATH,
  type VerifyResult,
  assertProjectConfig,
} from "../lib/types.ts";
import { runVerify } from "./verify.ts";

export interface RefreshOptions {
  targetDir: string;
  withGraphify?: boolean;
  graphifyBinaryPath?: string | null;
}

export interface RefreshResult {
  repoRoot: string;
  manifest: HarnessManifest;
  removedStaleManaged: string[];
  graphify?: GraphifyMeta;
  verify: VerifyResult;
}

/**
 * Re-renders all managed harness artifacts byte-for-byte from `.harness/config.json`
 * and current harness templates, resetting any drift without touching `owned` files.
 */
export async function runRefresh(options: RefreshOptions): Promise<RefreshResult> {
  const repoRoot = await resolveGitRoot(options.targetDir);
  const previousManifest = await readManifest(repoRoot);
  const configAbs = path.join(repoRoot, CONFIG_REL_PATH);
  if (!(await Bun.file(configAbs).exists())) {
    throw new Error(`Missing ${CONFIG_REL_PATH} in ${repoRoot}. Run \`harness install\` first.`);
  }
  const config = assertProjectConfig(await Bun.file(configAbs).json());

  const [existingAgentsTracked, existingRtkTracked, existingClaudeLocalTracked] = await Promise.all(
    [
      isTracked(repoRoot, "AGENTS.md"),
      isTracked(repoRoot, "RTK.md"),
      isTracked(repoRoot, "CLAUDE.local.md"),
    ],
  );

  // Ensure exclude block is intact
  const excludeEntries: string[] = [];
  if (!existingAgentsTracked) excludeEntries.push("/AGENTS.md");
  if (!existingRtkTracked) excludeEntries.push("/RTK.md");
  if (!existingClaudeLocalTracked) excludeEntries.push("/CLAUDE.local.md");
  excludeEntries.push("/.harness/");
  const claudeSkillLinks = await planClaudeSkillLinks(repoRoot);
  for (const link of claudeSkillLinks) excludeEntries.push(`/${link}`);
  await upsertExcludeBlock(await resolveExcludePath(repoRoot), excludeEntries);

  // Re-render all managed artifacts
  const rendered = await renderManagedArtifacts({
    repoRoot,
    config,
    existingAgentsTracked,
    existingRtkTracked,
    existingClaudeLocalTracked,
    claudeSkillLinks,
  });

  // Remove stale managed files that are no longer emitted by current templates
  const newManagedPaths = new Set(rendered.managedEntries.map((e) => e.path));
  const removedStaleManaged: string[] = [];
  if (previousManifest) {
    for (const oldEntry of previousManifest.entries) {
      if (oldEntry.ownership !== "managed") continue;
      if (newManagedPaths.has(oldEntry.path)) continue;
      const absPath = path.join(repoRoot, oldEntry.path);
      const stat = await lstat(absPath).catch(() => null);
      if (stat) {
        await unlink(absPath);
        removedStaleManaged.push(oldEntry.path);
      }
    }
  }
  await pruneEmptyClaudeDirs(repoRoot);

  // Recompute owned entries (preserved untouched on disk)
  const ownedEntries: ManifestEntry[] = [
    createFileEntry(CONFIG_REL_PATH, "owned", await Bun.file(configAbs).bytes()),
  ];
  const scanAbs = path.join(repoRoot, SCAN_REL_PATH);
  if (await Bun.file(scanAbs).exists()) {
    ownedEntries.push(createFileEntry(SCAN_REL_PATH, "owned", await Bun.file(scanAbs).bytes()));
  }
  const featuresIndexAbs = path.join(repoRoot, FEATURES_INDEX_REL_PATH);
  if (await Bun.file(featuresIndexAbs).exists()) {
    ownedEntries.push(
      createFileEntry(FEATURES_INDEX_REL_PATH, "owned", await Bun.file(featuresIndexAbs).bytes()),
    );
  }

  let graphify: GraphifyMeta | undefined;
  if (options.withGraphify) {
    const graphifyOpts: GraphifyRunOptions = { binaryPath: options.graphifyBinaryPath };
    graphify = await runGraphify(repoRoot, graphifyOpts);
  }

  const now = new Date().toISOString();
  const manifest: HarnessManifest = {
    schemaVersion: 1,
    harnessVersion: await getHarnessVersion(),
    harnessRoot: getHarnessToolRoot(),
    installedAt: previousManifest?.installedAt ?? now,
    updatedAt: now,
    existingAgentsTracked,
    existingRtkTracked,
    entries: [...rendered.managedEntries, ...ownedEntries],
  };
  await writeManifest(repoRoot, manifest);

  const verify = await runVerify(repoRoot);
  return {
    repoRoot,
    manifest,
    removedStaleManaged,
    graphify,
    verify,
  };
}
