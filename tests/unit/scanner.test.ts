import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runGit } from "../../src/lib/git.ts";
import { scanRepository } from "../../src/lib/scanner.ts";

describe("100% tool-agnostic structural repository scanner", () => {
  test("collects raw structural facts for any arbitrary language, custom extensions, and dot-directories", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "harness-scan-any-"));
    try {
      await mkdir(path.join(tmp, "src"), { recursive: true });
      await mkdir(path.join(tmp, ".custom-ci"), { recursive: true });
      await mkdir(path.join(tmp, ".custom-agent"), { recursive: true });

      await Bun.write(path.join(tmp, "src/main.xyz"), "fn main() {}\n");
      await Bun.write(path.join(tmp, "src/helper.xyz"), "fn help() {}\n");
      await Bun.write(path.join(tmp, "src/query.sql"), "SELECT 1;\n");
      await Bun.write(path.join(tmp, "Buildfile"), "all:\n");
      await Bun.write(path.join(tmp, "README.md"), "# Demo\n");
      await Bun.write(path.join(tmp, "GUIDE.md"), "# Team Guide\n");
      await Bun.write(path.join(tmp, ".custom-ci/pipeline.conf"), "run checks\n");
      await Bun.write(path.join(tmp, ".custom-agent/rules.md"), "# rules\n");

      const result = await scanRepository(tmp);
      expect(result.projectName).toBe(path.basename(tmp));
      expect(result.totalFiles).toBe(8);
      expect(result.rootDirs).toEqual([".custom-agent", ".custom-ci", "src"]);
      expect(result.rootFiles).toEqual(["Buildfile", "GUIDE.md", "README.md"]);
      expect(result.rootMarkdownFiles).toEqual(["GUIDE.md", "README.md"]);
      expect(result.dotFiles).toEqual([".custom-agent/rules.md", ".custom-ci/pipeline.conf"]);
      expect(result.extensions).toContainEqual({ ext: ".xyz", files: 2 });
      expect(result.extensions).toContainEqual({ ext: ".sql", files: 1 });
      expect(result.extensions).toContainEqual({ ext: "(no-ext)", files: 1 });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  test("respects .gitignore via git ls-files and excludes harness-managed root files", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "harness-scan-git-"));
    try {
      await runGit(tmp, ["init"]);
      await Bun.write(path.join(tmp, ".gitignore"), "vendor_out/\n*.tmp\n");
      await mkdir(path.join(tmp, "vendor_out"), { recursive: true });
      await Bun.write(path.join(tmp, "vendor_out/ignored.rs"), "fn nope() {}\n");
      await Bun.write(path.join(tmp, "scratch.tmp"), "ignored\n");
      await Bun.write(path.join(tmp, "main.rs"), "fn main() {}\n");
      await Bun.write(path.join(tmp, "AGENTS.md"), "# managed by harness\n");
      await Bun.write(path.join(tmp, "RTK.md"), "# managed by harness\n");

      const result = await scanRepository(tmp, {
        ignoreRootFiles: new Set(["AGENTS.md", "RTK.md"]),
      });

      expect(result.rootFiles).toEqual([".gitignore", "main.rs"]);
      expect(result.rootDirs).toEqual([]);
      expect(result.rootMarkdownFiles).toEqual([]);
      // git ls-files excludes vendor_out/ and *.tmp automatically
      expect(result.extensions).not.toContainEqual({ ext: ".tmp", files: 1 });
      expect(result.extensions).toContainEqual({ ext: ".rs", files: 1 });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
