import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createSymlinkEntry, inspectManagedDrift } from "../../src/lib/manifest.ts";
import type { HarnessManifest } from "../../src/lib/types.ts";

function buildManifest(repo: string, entries: HarnessManifest["entries"]): HarnessManifest {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    harnessVersion: "0.0.0",
    harnessRoot: repo,
    installedAt: now,
    updatedAt: now,
    existingAgentsTracked: false,
    existingRtkTracked: false,
    entries,
  };
}

describe("inspectManagedDrift", () => {
  test("accepts a symlink whose on-disk target uses native (Windows) separators", async () => {
    const repo = await mkdtemp(path.join(os.tmpdir(), "harness-drift-"));
    try {
      await mkdir(path.join(repo, ".harness", "skills", "harness-work"), { recursive: true });
      await mkdir(path.join(repo, ".claude", "skills"), { recursive: true });
      await symlink(
        "../../.harness/skills/harness-work",
        path.join(repo, ".claude", "skills", "harness-work"),
      );

      const manifest = buildManifest(repo, [
        createSymlinkEntry(
          ".claude/skills/harness-work",
          "managed",
          "../../.harness/skills/harness-work",
        ),
      ]);

      const drift = await inspectManagedDrift(repo, manifest);
      expect(drift.ok).toBe(true);
      expect(drift.drifted).toEqual([]);
      expect(drift.brokenSymlinks).toEqual([]);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("detects drift when the symlink points somewhere other than the managed target", async () => {
    const repo = await mkdtemp(path.join(os.tmpdir(), "harness-drift-"));
    try {
      await mkdir(path.join(repo, ".harness", "skills", "harness-work"), { recursive: true });
      await mkdir(path.join(repo, ".claude", "skills"), { recursive: true });
      await symlink(
        "../../.harness/skills/harness-onboard",
        path.join(repo, ".claude", "skills", "harness-work"),
      );

      const manifest = buildManifest(repo, [
        createSymlinkEntry(
          ".claude/skills/harness-work",
          "managed",
          "../../.harness/skills/harness-work",
        ),
      ]);

      const drift = await inspectManagedDrift(repo, manifest);
      expect(drift.ok).toBe(false);
      expect(drift.drifted.length).toBe(1);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});
