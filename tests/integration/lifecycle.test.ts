import { describe, expect, test } from "bun:test";
import { lstat, mkdtemp, readlink, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runDoctor } from "../../src/commands/doctor.ts";
import { runInstall } from "../../src/commands/install.ts";
import { runRefresh } from "../../src/commands/refresh.ts";
import { runUninstall } from "../../src/commands/uninstall.ts";
import { runVerify } from "../../src/commands/verify.ts";
import { getGitStatusPorcelain, runGit } from "../../src/lib/git.ts";
import { findGraphifyBinary } from "../../src/lib/graphify.ts";
import { toPosixPath } from "../../src/lib/paths.ts";
import { CONFIG_REL_PATH, FEATURES_INDEX_REL_PATH } from "../../src/lib/types.ts";

async function createTempGitRepo(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  await runGit(dir, ["init"]);
  await runGit(dir, ["config", "user.email", "test@example.com"]);
  await runGit(dir, ["config", "user.name", "Harness Test"]);
  await Bun.write(path.join(dir, "README.md"), "# Temp Repo\n");
  await Bun.write(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: "temp-app",
      scripts: { lint: "echo lint", test: "echo test" },
    }),
  );
  await Bun.write(
    path.join(dir, "index.ts"),
    "export function add(a: number, b: number): number {\n  return a + b;\n}\n",
  );
  await runGit(dir, ["add", "."]);
  await runGit(dir, ["commit", "-m", "initial commit"]);
  return dir;
}

describe("harness end-to-end lifecycle", () => {
  test("install -> verify -> drift detection -> refresh preserves owned -> uninstall", async () => {
    const repo = await createTempGitRepo("harness-e2e-");
    try {
      // 1. Install invisibly
      const install = await runInstall({
        targetDir: repo,
        nonInteractive: true,
        skipGraphify: true,
      });
      expect(install.verify.ok).toBe(true);
      expect(await getGitStatusPorcelain(repo)).toEqual([]);

      // CLAUDE.local.md symlink resolves to AGENTS.md
      const claudeLink = path.join(repo, "CLAUDE.local.md");
      expect((await lstat(claudeLink)).isSymbolicLink()).toBe(true);
      expect(await readlink(claudeLink)).toBe("AGENTS.md");

      // Skills are exposed in both discovery dirs (Claude Code + Agent Skills spec)
      for (const linkDir of [".claude/skills", ".agents/skills"]) {
        const skillLink = path.join(repo, linkDir, "harness-work");
        expect((await lstat(skillLink)).isSymbolicLink()).toBe(true);
        // Windows returns native separators from readlink; the harness target is POSIX
        expect(toPosixPath(await readlink(skillLink))).toBe("../../.harness/skills/harness-work");
      }

      const originalAgents = await Bun.file(path.join(repo, "AGENTS.md")).text();

      // 2. Introduce drift in managed AGENTS.md AND customize owned Feature Map
      await Bun.write(path.join(repo, "AGENTS.md"), "# manual drift\n");
      const customIndex = "# Feature Map — Custom Entry\n- Checkout flow\n";
      await Bun.write(path.join(repo, FEATURES_INDEX_REL_PATH), customIndex);

      const driftedVerify = await runVerify(repo);
      expect(driftedVerify.ok).toBe(false);
      expect(driftedVerify.checks.find((c) => c.id === "manifest.drift")?.status).toBe("fail");

      // 3. Refresh resets AGENTS.md byte-for-byte while preserving owned Feature Map
      const refresh = await runRefresh({ targetDir: repo });
      expect(refresh.verify.ok).toBe(true);
      expect(await Bun.file(path.join(repo, "AGENTS.md")).text()).toBe(originalAgents);
      expect(await Bun.file(path.join(repo, FEATURES_INDEX_REL_PATH)).text()).toBe(customIndex);
      expect(await getGitStatusPorcelain(repo)).toEqual([]);

      // 4. Uninstall without --purge preserves owned files
      const uninstall = await runUninstall({ targetDir: repo, purge: false });
      expect(uninstall.excludeBlockRemoved).toBe(true);
      expect(await Bun.file(path.join(repo, "AGENTS.md")).exists()).toBe(false);
      expect(await Bun.file(path.join(repo, FEATURES_INDEX_REL_PATH)).exists()).toBe(true);

      // 5. Uninstall with --purge removes .harness completely and leaves git clean
      await runUninstall({ targetDir: repo, purge: true });
      expect(await Bun.file(path.join(repo, FEATURES_INDEX_REL_PATH)).exists()).toBe(false);
      // Empty skill discovery dirs are pruned
      expect(await lstat(path.join(repo, ".claude")).catch(() => null)).toBeNull();
      expect(await lstat(path.join(repo, ".agents")).catch(() => null)).toBeNull();
      expect(await getGitStatusPorcelain(repo)).toEqual([]);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("never modifies a pre-existing Git-tracked AGENTS.md", async () => {
    const repo = await createTempGitRepo("harness-tracked-");
    try {
      const trackedAgentsContent = "# Repo-owned AGENTS.md — do not touch\n";
      await Bun.write(path.join(repo, "AGENTS.md"), trackedAgentsContent);
      await runGit(repo, ["add", "AGENTS.md"]);
      await runGit(repo, ["commit", "-m", "track AGENTS.md"]);

      const install = await runInstall({
        targetDir: repo,
        nonInteractive: true,
        skipGraphify: true,
      });

      expect(install.verify.ok).toBe(true);
      expect(install.manifest.existingAgentsTracked).toBe(true);
      // Tracked AGENTS.md is untouched byte-for-byte
      expect(await Bun.file(path.join(repo, "AGENTS.md")).text()).toBe(trackedAgentsContent);
      // Fallback rendered inside .harness/AGENTS.md and symlinked by CLAUDE.local.md
      expect(await Bun.file(path.join(repo, ".harness/AGENTS.md")).exists()).toBe(true);
      expect(toPosixPath(await readlink(path.join(repo, "CLAUDE.local.md")))).toBe(
        ".harness/AGENTS.md",
      );
      // Git status stays completely clean
      expect(await getGitStatusPorcelain(repo)).toEqual([]);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("works inside a git worktree where .git is a file", async () => {
    const mainRepo = await createTempGitRepo("harness-wt-main-");
    const wtDir = `${mainRepo}-wt`;
    try {
      const addRes = await runGit(mainRepo, ["worktree", "add", "-b", "feat/wt", wtDir]);
      expect(addRes.exitCode).toBe(0);
      expect((await lstat(path.join(wtDir, ".git"))).isFile()).toBe(true);

      const install = await runInstall({
        targetDir: wtDir,
        nonInteractive: true,
        skipGraphify: true,
      });
      expect(install.verify.ok).toBe(true);
      expect(await getGitStatusPorcelain(wtDir)).toEqual([]);

      await runUninstall({ targetDir: wtDir, purge: true });
      expect(await getGitStatusPorcelain(wtDir)).toEqual([]);
    } finally {
      await runGit(mainRepo, ["worktree", "remove", "--force", wtDir]);
      await rm(mainRepo, { recursive: true, force: true });
      await rm(wtDir, { recursive: true, force: true });
    }
  });

  test("doctor audits inventory and detects stale Graphify + missing features", async () => {
    const repo = await createTempGitRepo("harness-doctor-");
    try {
      const hasGraphify = findGraphifyBinary() !== null;
      await runInstall({
        targetDir: repo,
        nonInteractive: true,
        skipGraphify: !hasGraphify,
      });

      const doc1 = await runDoctor(repo);
      expect(doc1.ok).toBe(true);
      expect(doc1.checks.find((c) => c.id === "inventory.tracker")?.status).toBe("warn");
      expect(doc1.checks.find((c) => c.id === "inventory.feature_map")?.status).toBe("warn");
      expect(doc1.checks.find((c) => c.id === "inventory.skills")?.status).toBe("ok");

      if (hasGraphify) {
        expect(doc1.checks.find((c) => c.id === "inventory.graphify")?.status).toBe("ok");
        expect(await Bun.file(path.join(repo, ".harness/graphify-out/graph.json")).exists()).toBe(
          true,
        );
        expect(await lstat(path.join(repo, "graphify-out")).catch(() => null)).toBeNull();
        expect(await getGitStatusPorcelain(repo)).toEqual([]);
      }

      // Non-MCP tracker without operations/notes still warns until usage instructions are added
      const configPath = path.join(repo, CONFIG_REL_PATH);
      const cfg = await Bun.file(configPath).json();
      cfg.tracker = { provider: "jira", interface: "rest", project: "TEMP" };
      await Bun.write(configPath, `${JSON.stringify(cfg, null, 2)}\n`);
      const docMissingUsage = await runDoctor(repo);
      expect(docMissingUsage.checks.find((c) => c.id === "inventory.tracker")?.status).toBe("warn");

      // Configure tracker with explicit operations + add a feature file -> warnings clear
      cfg.tracker = {
        provider: "plane",
        interface: "rest",
        workspace: "acme",
        project: "TEMP",
        teams: ["ACME"],
        authEnv: ["PLANE_API_KEY"],
        operations: {
          read: "curl -sH 'X-API-Key: $PLANE_API_KEY' https://plane.local/api/issues/<id>",
        },
      };
      await Bun.write(configPath, `${JSON.stringify(cfg, null, 2)}\n`);
      await Bun.write(path.join(repo, ".harness/features/calculator.md"), "# Calculator\n");

      // Make a new commit so Graphify becomes stale (if it ran)
      await Bun.write(path.join(repo, "index.ts"), "export const v = 2;\n");
      await runGit(repo, ["add", "index.ts"]);
      await runGit(repo, ["commit", "-m", "update index"]);

      const doc2 = await runDoctor(repo);
      expect(doc2.ok).toBe(true);
      expect(doc2.checks.find((c) => c.id === "inventory.tracker")?.status).toBe("ok");
      expect(doc2.checks.find((c) => c.id === "inventory.feature_map")?.status).toBe("ok");
      if (hasGraphify) {
        expect(doc2.checks.find((c) => c.id === "inventory.graphify")?.status).toBe("warn");

        // Incremental refresh must keep Graphify strictly inside .harness/graphify-out/
        // with zero stray root graphify-out/ and clean git status.
        const refreshed = await runRefresh({ targetDir: repo, withGraphify: true });
        expect(refreshed.verify.ok).toBe(true);
        expect(refreshed.graphify?.status).toBe("ready");
        expect(await lstat(path.join(repo, "graphify-out")).catch(() => null)).toBeNull();
        expect(await getGitStatusPorcelain(repo)).toEqual([]);

        const doc3 = await runDoctor(repo);
        expect(doc3.checks.find((c) => c.id === "inventory.graphify")?.status).toBe("ok");
      }
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});
