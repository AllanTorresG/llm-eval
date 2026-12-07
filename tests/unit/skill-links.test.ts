import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { planSkillLinks } from "../../src/lib/renderer.ts";

describe("planSkillLinks", () => {
  test("still owns an existing harness skill link whose on-disk target uses native separators", async () => {
    const repo = await mkdtemp(path.join(os.tmpdir(), "harness-links-"));
    try {
      await mkdir(path.join(repo, ".claude", "skills"), { recursive: true });
      await symlink(
        "../../.harness/skills/harness-work",
        path.join(repo, ".claude", "skills", "harness-work"),
      );

      const links = await planSkillLinks(repo);
      expect(links).toContain(".claude/skills/harness-work");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("skips a skill link path owned by something other than the harness", async () => {
    const repo = await mkdtemp(path.join(os.tmpdir(), "harness-links-"));
    try {
      await mkdir(path.join(repo, ".claude", "skills"), { recursive: true });
      await symlink(
        "../../my-own-skills/harness-work",
        path.join(repo, ".claude", "skills", "harness-work"),
      );

      const links = await planSkillLinks(repo);
      expect(links).not.toContain(".claude/skills/harness-work");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});
