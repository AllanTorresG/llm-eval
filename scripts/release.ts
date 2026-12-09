#!/usr/bin/env bun
/**
 * Agentic release automation for the llm-eval harness tool.
 *
 * Analyzes commits since the last release tag, picks a semver bump from
 * conventional-commit types, updates CHANGELOG.md and package.json, commits
 * the release, and creates an annotated tag. No npm publish by design:
 * the harness is distributed by git clone, and `harness refresh` in each
 * target project picks the new version up (doctor flags stale projects).
 *
 * Usage:
 *   bun run release [options]
 *
 * Options:
 *   --dry-run            Print the plan (bump, version, changelog) without writing
 *   --yes                Skip the interactive confirmation
 *   --push               Push the branch and the new tag to origin
 *   --gh                 Also create a GitHub Release (requires gh, authenticated)
 *   --skip-checks        Skip `bun run check` before releasing
 *   --major|--minor|--patch   Override the bump derived from commit types
 *   -h, --help           Show this help
 */

import { rm } from "node:fs/promises";
import path from "node:path";

const TOOL_ROOT = path.resolve(import.meta.dir, "..");

type Bump = "major" | "minor" | "patch";

interface ReleaseOptions {
  dryRun: boolean;
  yes: boolean;
  push: boolean;
  gh: boolean;
  skipChecks: boolean;
  bumpOverride: Bump | null;
  help: boolean;
}

interface ChangelogGroups {
  breaking: string[];
  features: string[];
  fixes: string[];
  other: string[];
}

export function parseArgs(argv: string[]): ReleaseOptions {
  const options: ReleaseOptions = {
    dryRun: false,
    yes: false,
    push: false,
    gh: false,
    skipChecks: false,
    bumpOverride: null,
    help: false,
  };
  for (const arg of argv) {
    switch (arg) {
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--yes":
      case "-y":
        options.yes = true;
        break;
      case "--push":
        options.push = true;
        break;
      case "--gh":
        options.gh = true;
        break;
      case "--skip-checks":
        options.skipChecks = true;
        break;
      case "--major":
        options.bumpOverride = "major";
        break;
      case "--minor":
        options.bumpOverride = "minor";
        break;
      case "--patch":
        options.bumpOverride = "patch";
        break;
      case "-h":
      case "--help":
        options.help = true;
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }
  return options;
}

/**
 * Derives the semver bump from conventional-commit subjects:
 * `!` or `BREAKING CHANGE` → major, any `feat` → minor, anything else → patch.
 * Returns null when there are no commits to release.
 */
export function classifyBump(subjects: string[]): Bump | null {
  if (subjects.length === 0) return null;
  let hasFeature = false;
  for (const subject of subjects) {
    if (/^\w+(\(.+\))?!:/.test(subject) || subject.includes("BREAKING CHANGE")) {
      return "major";
    }
    if (/^feat(\(.+\))?:/.test(subject)) {
      hasFeature = true;
    }
  }
  return hasFeature ? "minor" : "patch";
}

/** Bumps a semver string (with or without a leading `v`) by the given level. */
export function bumpVersion(version: string, bump: Bump): string {
  const match = version.replace(/^v/, "").match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    throw new Error(`Cannot parse version "${version}" as semver.`);
  }
  const [, major, minor, patch] = match;
  const next: [number, number, number] = [Number(major), Number(minor), Number(patch)];
  if (bump === "major") {
    next[0] += 1;
    next[1] = 0;
    next[2] = 0;
  } else if (bump === "minor") {
    next[1] += 1;
    next[2] = 0;
  } else {
    next[2] += 1;
  }
  return next.join(".");
}

function stripPrefix(subject: string): string {
  return subject.replace(/^\w+(\(.+\))?!?:\s*/, "");
}

/** Groups commit subjects into changelog sections. */
export function groupSubjects(subjects: string[]): ChangelogGroups {
  const groups: ChangelogGroups = { breaking: [], features: [], fixes: [], other: [] };
  for (const subject of subjects) {
    if (/^\w+(\(.+\))?!:/.test(subject) || subject.includes("BREAKING CHANGE")) {
      groups.breaking.push(stripPrefix(subject));
    } else if (/^feat(\(.+\))?:/.test(subject)) {
      groups.features.push(stripPrefix(subject));
    } else if (/^fix(\(.+\))?:/.test(subject)) {
      groups.fixes.push(stripPrefix(subject));
    } else {
      groups.other.push(subject);
    }
  }
  return groups;
}

/** Renders one `## vX.Y.Z — date` section for CHANGELOG.md. */
export function renderChangelogSection(
  version: string,
  date: string,
  groups: ChangelogGroups,
): string {
  const sections: string[] = [`## v${version} — ${date}`, ""];
  const addGroup = (title: string, items: string[]) => {
    if (items.length === 0) return;
    sections.push(`### ${title}`, "", ...items.map((item) => `- ${item}`), "");
  };
  addGroup("Breaking", groups.breaking);
  addGroup("Features", groups.features);
  addGroup("Fixes", groups.fixes);
  addGroup("Other", groups.other);
  return `${sections.join("\n").trimEnd()}\n`;
}

/** Prepends a new section under the `# Changelog` header (creating the file if absent). */
export function prependChangelog(existing: string | null, section: string): string {
  const header =
    "# Changelog\n\nAll notable changes to the harness tool. Versions are git-derived (`git describe`); see tags.\n";
  if (existing === null) {
    return `${header}\n${section}`;
  }
  const body = existing.replace(/^# Changelog\n/, "");
  const withoutHeader = body.replace(/^\n*/, "");
  return `${header}\n${section}\n${withoutHeader}`;
}

/** Extracts the body of the `## v<version>` section from CHANGELOG.md (heading excluded). */
export function extractChangelogSection(changelog: string, version: string): string | null {
  const lines = changelog.split("\n");
  const start = lines.findIndex((line) => line.trim().startsWith(`## v${version}`));
  if (start === -1) return null;
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  const section = lines
    .slice(start + 1, end === -1 ? lines.length : end)
    .join("\n")
    .trim();
  return section === "" ? null : section;
}

async function run(cmd: string[], opts: { cwd?: string; inherit?: boolean } = {}): Promise<string> {
  const proc = Bun.spawn(cmd, {
    cwd: opts.cwd ?? TOOL_ROOT,
    stdout: opts.inherit ? "inherit" : "pipe",
    stderr: opts.inherit ? "inherit" : "pipe",
  });
  const [stdout, exitCode] = await Promise.all([
    opts.inherit ? Promise.resolve("") : new Response(proc.stdout).text(),
    proc.exited,
  ]);
  if (exitCode !== 0 && !opts.inherit) {
    const stderr = await new Response(proc.stderr).text().catch(() => "");
    throw new Error(`\`${cmd.join(" ")}\` exited ${exitCode}: ${stderr.trim()}`);
  }
  if (exitCode !== 0) {
    throw new Error(`\`${cmd.join(" ")}\` exited ${exitCode}.`);
  }
  return stdout.trim();
}

async function confirm(question: string): Promise<boolean> {
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(question)).trim().toLowerCase();
    return answer === "y" || answer === "yes";
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log((await Bun.file(path.join(import.meta.dir, "release.ts")).text()).split("*/")[0]);
    return;
  }

  // 0. Refuse to release from a dirty working tree (the release commit must contain everything).
  const status = await run(["git", "status", "--porcelain"]);
  if (status !== "") {
    console.error(`Working tree is dirty. Commit or stash changes before releasing:\n${status}`);
    process.exitCode = 1;
    return;
  }

  // 1. Run the repo checks unless skipped.
  if (!options.skipChecks) {
    console.log("Running checks (bun run check)...\n");
    await run(["bun", "run", "check"], { inherit: true });
    console.log("");
  }

  // 2. Determine the last tag and the commits since.
  const lastTag = await run(["git", "describe", "--tags", "--abbrev=0"]).catch(() => null);
  const subjects = (
    await run(["git", "log", ...(lastTag ? [`${lastTag}..HEAD`] : ["HEAD"]), "--pretty=format:%s"])
  )
    .split("\n")
    .filter((line) => line !== "");

  if (subjects.length === 0) {
    console.log(`Nothing to release: no commits since ${lastTag ?? "the beginning"}.`);
    return;
  }

  // 3. Pick the bump and the next version.
  const bump = options.bumpOverride ?? classifyBump(subjects);
  if (bump === null) {
    console.log("Nothing to release: no commits to classify.");
    return;
  }
  const pkg = (await Bun.file(path.join(TOOL_ROOT, "package.json")).json()) as { version?: string };
  const baseVersion = lastTag ? lastTag.replace(/^v/, "") : (pkg.version ?? "0.1.0");
  // First release ever: tag the package.json version as-is (nothing shipped before it).
  const version = lastTag ? bumpVersion(baseVersion, bump) : baseVersion;
  const tag = `v${version}`;

  // 4. Render the changelog section.
  const today = new Date().toISOString().slice(0, 10);
  const section = renderChangelogSection(version, today, groupSubjects(subjects));
  const existingChangelog =
    (await Bun.file(path.join(TOOL_ROOT, "CHANGELOG.md"))
      .text()
      .catch(() => null)) ?? null;
  const nextChangelog = prependChangelog(existingChangelog, section);

  // 5. Print the plan.
  console.log("Release plan");
  console.log(`  base:     ${lastTag ?? `package.json (${baseVersion}, first release)`}`);
  console.log(
    `  bump:     ${bump}${options.bumpOverride ? " (overridden)" : ` (from ${subjects.length} commit(s))`}`,
  );
  console.log(`  version:  ${tag}`);
  console.log("  commits:");
  for (const subject of subjects) {
    console.log(`    - ${subject}`);
  }
  console.log(`\nCHANGELOG.md section:\n\n${section}`);

  if (options.dryRun) {
    console.log("--dry-run: nothing written.");
    return;
  }
  if (!options.yes && !(await confirm(`\nCreate release ${tag}? [y/N] `))) {
    console.log("Aborted.");
    return;
  }

  // 6. Write files, commit, and tag.
  await Bun.write(path.join(TOOL_ROOT, "CHANGELOG.md"), nextChangelog);
  const pkgPath = path.join(TOOL_ROOT, "package.json");
  const pkgText = await Bun.file(pkgPath).text();
  await Bun.write(
    pkgPath,
    `${pkgText.trimEnd().replace(/"version":\s*"[^"]*"/, `"version": "${version}"`)}\n`,
  );
  await run(["git", "add", "CHANGELOG.md", "package.json"]);
  await run(["git", "commit", "-m", `chore(release): ${tag}`]);
  await run(["git", "tag", "-a", tag, "-m", `llm-eval harness ${tag}`]);
  console.log(`\n[OK]  Created ${tag} locally.`);

  // 7. Optionally push.
  if (options.push) {
    await run(["git", "push"], { inherit: true });
    await run(["git", "push", "origin", tag], { inherit: true });
    console.log(`[OK]  Pushed main and ${tag} to origin.`);
  } else {
    console.log(`Push when ready: git push && git push origin ${tag}`);
  }

  // 8. Optionally create a GitHub Release with the changelog section as notes.
  if (options.gh) {
    const notesPath = path.join(TOOL_ROOT, ".git", `RELEASE-NOTES-${version}.md`);
    await Bun.write(notesPath, `# llm-eval harness ${tag}\n\n${section}`);
    await run(["gh", "release", "create", tag, "--title", tag, "--notes-file", notesPath], {
      inherit: true,
    });
    await rm(notesPath, { force: true });
    console.log(`[OK]  Created GitHub Release ${tag}.`);
  }

  console.log("\nNext: run `harness refresh` in every project with this harness installed.");
  console.log("(harness doctor now flags projects left on the previous version.)");
}

if (import.meta.main) {
  main().catch((err: unknown) => {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
