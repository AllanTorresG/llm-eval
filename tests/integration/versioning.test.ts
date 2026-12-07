import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runDoctor } from "../../src/commands/doctor.ts";
import { runInstall } from "../../src/commands/install.ts";
import { runGit } from "../../src/lib/git.ts";
import { getHarnessVersion } from "../../src/lib/paths.ts";

async function createTempGitRepo(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  await runGit(dir, ["init"]);
  await runGit(dir, ["config", "user.email", "test@example.com"]);
  await runGit(dir, ["config", "user.name", "Harness Test"]);
  await Bun.write(path.join(dir, "README.md"), "# Temp Repo\n");
  await runGit(dir, ["add", "."]);
  await runGit(dir, ["commit", "-m", "initial commit"]);
  return dir;
}

describe("git-derived harness versioning", () => {
  test("getHarnessVersion returns a non-empty git-describe string", async () => {
    const version = await getHarnessVersion();
    expect(version.length).toBeGreaterThan(0);
    expect(version).toMatch(/^[\w.-]+$/);
  });

  test("doctor warns when the project was refreshed on an older harness version", async () => {
    const repo = await createTempGitRepo("harness-version-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });

      // Fresh install stamps the current tool version -> check ok
      const fresh = await runDoctor(repo);
      const freshCheck = fresh.checks.find((c) => c.id === "harness.version");
      expect(freshCheck?.status).toBe("ok");

      // Simulate a stale project: manifest stamped by an older tool version
      const manifestPath = path.join(repo, ".harness", "MANIFEST.json");
      const manifest = await Bun.file(manifestPath).json();
      manifest.harnessVersion = "0.0.0-stale";
      await Bun.write(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

      const stale = await runDoctor(repo);
      const staleCheck = stale.checks.find((c) => c.id === "harness.version");
      expect(staleCheck?.status).toBe("warn");
      expect(staleCheck?.detail).toContain("0.0.0-stale");
      expect(staleCheck?.detail).toContain("harness refresh");
      // A version mismatch is a warn, not a hard fail.
      expect(stale.ok).toBe(true);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});
