import { mkdir } from "node:fs/promises";
import path from "node:path";
import { isTracked, resolveExcludePath, resolveGitRoot, upsertExcludeBlock } from "../lib/git.ts";
import { type GraphifyRunOptions, runGraphify } from "../lib/graphify.ts";
import { runOnboardingInterview } from "../lib/interview.ts";
import { createFileEntry, readManifest, writeManifest } from "../lib/manifest.ts";
import { getHarnessToolRoot, getHarnessVersion } from "../lib/paths.ts";
import {
  planClaudeSkillLinks,
  renderInitialFeaturesIndex,
  renderManagedArtifacts,
} from "../lib/renderer.ts";
import { scanRepository } from "../lib/scanner.ts";
import {
  CONFIG_REL_PATH,
  FEATURES_INDEX_REL_PATH,
  type GraphifyMeta,
  type HarnessManifest,
  type ManifestEntry,
  type ProjectConfig,
  SCAN_REL_PATH,
  type VerifyResult,
  assertProjectConfig,
} from "../lib/types.ts";
import { runVerify } from "./verify.ts";

export interface InstallOptions {
  targetDir: string;
  nonInteractive?: boolean;
  configFilePath?: string;
  skipGraphify?: boolean;
  graphifyBinaryPath?: string | null;
}

export interface InstallResult {
  repoRoot: string;
  config: ProjectConfig;
  manifest: HarnessManifest;
  graphify: GraphifyMeta;
  verify: VerifyResult;
}

function buildExcludeEntries(flags: {
  existingAgentsTracked: boolean;
  existingRtkTracked: boolean;
  existingClaudeLocalTracked: boolean;
  claudeSkillLinks: string[];
}): string[] {
  const entries: string[] = [];
  if (!flags.existingAgentsTracked) entries.push("/AGENTS.md");
  if (!flags.existingRtkTracked) entries.push("/RTK.md");
  if (!flags.existingClaudeLocalTracked) entries.push("/CLAUDE.local.md");
  entries.push("/.harness/");
  for (const link of flags.claudeSkillLinks) entries.push(`/${link}`);
  return entries;
}

export async function runInstall(options: InstallOptions): Promise<InstallResult> {
  const repoRoot = await resolveGitRoot(options.targetDir);

  // 1. Check whether any root entry is already tracked in Git
  const [existingAgentsTracked, existingRtkTracked, existingClaudeLocalTracked] = await Promise.all(
    [
      isTracked(repoRoot, "AGENTS.md"),
      isTracked(repoRoot, "RTK.md"),
      isTracked(repoRoot, "CLAUDE.local.md"),
    ],
  );

  // 2. Configure Git invisibility FIRST before writing any file into the repo
  const claudeSkillLinks = await planClaudeSkillLinks(repoRoot);
  const excludePath = await resolveExcludePath(repoRoot);
  const excludeEntries = buildExcludeEntries({
    claudeSkillLinks,
    existingAgentsTracked,
    existingRtkTracked,
    existingClaudeLocalTracked,
  });
  await upsertExcludeBlock(excludePath, excludeEntries);

  // 3. Read existing config if reinstalling, scan repo, and run onboarding interview
  const existingConfigAbs = path.join(repoRoot, CONFIG_REL_PATH);
  let existingConfig: ProjectConfig | null = null;
  if (await Bun.file(existingConfigAbs).exists()) {
    existingConfig = assertProjectConfig(await Bun.file(existingConfigAbs).json());
  }

  const ignoreRootFiles = new Set<string>();
  if (!existingAgentsTracked) ignoreRootFiles.add("AGENTS.md");
  if (!existingRtkTracked) ignoreRootFiles.add("RTK.md");
  if (!existingClaudeLocalTracked) ignoreRootFiles.add("CLAUDE.local.md");

  const scan = await scanRepository(repoRoot, { ignoreRootFiles });
  const config = await runOnboardingInterview(scan, {
    nonInteractive: options.nonInteractive,
    configFilePath: options.configFilePath,
    existingConfig,
  });

  // 4. Create project-owned directories and seed owned files (preserving existing ones)
  await mkdir(path.join(repoRoot, ".harness", "features"), { recursive: true });
  await mkdir(path.join(repoRoot, ".harness", "evidence"), { recursive: true });

  const configContent = `${JSON.stringify(config, null, 2)}\n`;
  await Bun.write(existingConfigAbs, configContent);

  const scanAbs = path.join(repoRoot, SCAN_REL_PATH);
  const scanContent = `${JSON.stringify(scan, null, 2)}\n`;
  await Bun.write(scanAbs, scanContent);

  const featuresIndexAbs = path.join(repoRoot, FEATURES_INDEX_REL_PATH);
  let featuresIndexContent: string;
  if (await Bun.file(featuresIndexAbs).exists()) {
    featuresIndexContent = await Bun.file(featuresIndexAbs).text();
  } else {
    featuresIndexContent = await renderInitialFeaturesIndex(config.projectName);
    await Bun.write(featuresIndexAbs, featuresIndexContent);
  }

  const ownedEntries: ManifestEntry[] = [
    createFileEntry(CONFIG_REL_PATH, "owned", configContent),
    createFileEntry(SCAN_REL_PATH, "owned", scanContent),
    createFileEntry(FEATURES_INDEX_REL_PATH, "owned", featuresIndexContent),
  ];

  // 5. Render managed files (AGENTS.md, RTK.md, CLAUDE.local.md, docs/, skills/)
  const rendered = await renderManagedArtifacts({
    repoRoot,
    config,
    existingAgentsTracked,
    existingRtkTracked,
    existingClaudeLocalTracked,
    claudeSkillLinks,
  });

  // 6. Run Graphify deterministically into .harness/graphify-out/
  const graphifyOpts: GraphifyRunOptions = {
    skip: options.skipGraphify,
    binaryPath: options.graphifyBinaryPath,
  };
  const graphify = await runGraphify(repoRoot, graphifyOpts);

  // 7. Write MANIFEST.json
  const now = new Date().toISOString();
  const previousManifest = await readManifest(repoRoot);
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

  // 8. Verify invisibility & integrity
  const verify = await runVerify(repoRoot);

  return {
    repoRoot,
    config,
    manifest,
    graphify,
    verify,
  };
}
