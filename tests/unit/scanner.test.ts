import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { scanRepository } from "../../src/lib/scanner.ts";

describe("repository scanner", () => {
  test("detects Bun + TypeScript + Biome + Playwright + React + pre-existing instructions", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "harness-scan-js-"));
    try {
      await Bun.write(
        path.join(tmp, "package.json"),
        JSON.stringify({
          name: "demo-web-app",
          scripts: {
            lint: "biome check .",
            typecheck: "tsc --noEmit",
            test: "bun test",
            dev: "vite",
            "test:e2e": "playwright test",
          },
          dependencies: { react: "^19.0.0" },
          devDependencies: {
            "@biomejs/biome": "^1.9.4",
            "@playwright/test": "^1.50.0",
          },
        }),
      );
      await Bun.write(path.join(tmp, "bun.lock"), "");
      await Bun.write(path.join(tmp, "CLAUDE.md"), "# existing instructions\n");

      const result = await scanRepository(tmp);
      expect(result.projectName).toBe("demo-web-app");
      expect(result.ecosystem).toBe("javascript/typescript");
      expect(result.packageManager).toBe("bun");
      expect(result.commands).toEqual({
        lint: "bun run lint",
        typecheck: "bun run typecheck",
        test: "bun run test",
        dev: "bun run dev",
        e2e: "bun run test:e2e",
      });
      expect(result.linters).toContain("biome");
      expect(result.verificationTools).toContain("playwright");
      expect(result.hasUi).toBe(true);
      expect(result.detectedInstructions).toEqual(["CLAUDE.md"]);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  test("detects Python uv repo with ruff, pyright, and pytest", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "harness-scan-py-"));
    try {
      await Bun.write(
        path.join(tmp, "pyproject.toml"),
        '[project]\nname = "py-svc"\ndependencies = ["ruff", "pyright", "pytest"]\n',
      );
      await Bun.write(path.join(tmp, "uv.lock"), "");

      const result = await scanRepository(tmp);
      expect(result.ecosystem).toBe("python");
      expect(result.packageManager).toBe("uv");
      expect(result.commands.lint).toBe("uv run ruff check .");
      expect(result.commands.typecheck).toBe("uv run pyright");
      expect(result.commands.test).toBe("uv run pytest");
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  test("separates playwright `test` script into e2e and detects `test:vitest` + biome.jsonc", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "harness-scan-atlas-"));
    try {
      await Bun.write(
        path.join(tmp, "package.json"),
        JSON.stringify({
          name: "atlas-like",
          scripts: {
            lint: "npx @biomejs/biome lint",
            typecheck: "tsc",
            test: "cross-env NODE_ENV=test playwright test",
            "test:vitest": "cross-env VITEST=true vitest run",
            dev: "node server.js",
          },
        }),
      );
      await Bun.write(path.join(tmp, "biome.jsonc"), "{}\n");

      const result = await scanRepository(tmp);
      expect(result.commands.test).toBe("npm run test:vitest");
      expect(result.commands.e2e).toBe("npm run test");
      expect(result.linters).toContain("biome");
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
