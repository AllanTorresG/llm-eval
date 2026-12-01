import path from "node:path";
import type { ProjectCommands, ScanResult } from "./types.ts";

interface PackageJsonShape {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

async function fileExists(absPath: string): Promise<boolean> {
  return Bun.file(absPath).exists();
}

async function detectJsPackageManager(repoRoot: string): Promise<string> {
  if (
    (await fileExists(path.join(repoRoot, "bun.lock"))) ||
    (await fileExists(path.join(repoRoot, "bun.lockb")))
  ) {
    return "bun";
  }
  if (await fileExists(path.join(repoRoot, "pnpm-lock.yaml"))) {
    return "pnpm";
  }
  if (await fileExists(path.join(repoRoot, "yarn.lock"))) {
    return "yarn";
  }
  return "npm";
}

function formatRunCmd(pm: string, scriptName: string): string {
  if (pm === "bun") return `bun run ${scriptName}`;
  if (pm === "pnpm") return `pnpm ${scriptName}`;
  if (pm === "yarn") return `yarn ${scriptName}`;
  return `npm run ${scriptName}`;
}

const INSTRUCTION_CANDIDATES = [
  "AGENTS.md",
  "CLAUDE.md",
  "CLAUDE.local.md",
  "GEMINI.md",
  ".cursorrules",
  ".github/copilot-instructions.md",
];

const UI_DEPS = [
  "react",
  "next",
  "vue",
  "nuxt",
  "svelte",
  "astro",
  "solid-js",
  "vite",
  "@angular/core",
];

export async function scanRepository(repoRoot: string): Promise<ScanResult> {
  const defaultName = path.basename(repoRoot);
  const commands: ProjectCommands = {};
  const linters: string[] = [];
  const verificationTools: string[] = [];
  const detectedInstructions: string[] = [];
  let ecosystem = "unknown";
  let packageManager: string | undefined;
  let projectName = defaultName;
  let hasUi = false;

  for (const rel of INSTRUCTION_CANDIDATES) {
    if (await fileExists(path.join(repoRoot, rel))) {
      detectedInstructions.push(rel);
    }
  }

  const pkgPath = path.join(repoRoot, "package.json");
  if (await fileExists(pkgPath)) {
    ecosystem = "javascript/typescript";
    packageManager = await detectJsPackageManager(repoRoot);
    try {
      const pkg = (await Bun.file(pkgPath).json()) as PackageJsonShape;
      if (typeof pkg.name === "string" && pkg.name.trim().length > 0) {
        projectName = pkg.name.trim();
      }
      const scripts = pkg.scripts ?? {};
      const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };

      if (scripts.lint) commands.lint = formatRunCmd(packageManager, "lint");
      if (scripts.typecheck) {
        commands.typecheck = formatRunCmd(packageManager, "typecheck");
      } else if (scripts["check-types"]) {
        commands.typecheck = formatRunCmd(packageManager, "check-types");
      }

      const testScriptValue = scripts.test ?? "";
      const isTestScriptE2e = /\b(playwright|cypress)\b/i.test(testScriptValue);
      const unitTestKey = ["test:unit", "test:vitest", "vitest", "test:jest", "jest"].find((k) =>
        Boolean(scripts[k]),
      );

      if (isTestScriptE2e) {
        commands.e2e = formatRunCmd(packageManager, "test");
        if (unitTestKey) {
          commands.test = formatRunCmd(packageManager, unitTestKey);
        }
      } else if (scripts.test) {
        commands.test = formatRunCmd(packageManager, "test");
      } else if (unitTestKey) {
        commands.test = formatRunCmd(packageManager, unitTestKey);
      }

      if (scripts.dev) {
        commands.dev = formatRunCmd(packageManager, "dev");
      } else if (scripts.start) {
        commands.dev = formatRunCmd(packageManager, "start");
      }
      if (!commands.e2e) {
        if (scripts.e2e) {
          commands.e2e = formatRunCmd(packageManager, "e2e");
        } else if (scripts["test:e2e"]) {
          commands.e2e = formatRunCmd(packageManager, "test:e2e");
        }
      }

      if (
        allDeps["@biomejs/biome"] ||
        (await fileExists(path.join(repoRoot, "biome.json"))) ||
        (await fileExists(path.join(repoRoot, "biome.jsonc")))
      ) {
        linters.push("biome");
      }
      if (allDeps.eslint) {
        linters.push("eslint");
      }
      if (allDeps.playwright || allDeps["@playwright/test"]) {
        verificationTools.push("playwright");
      }
      if (allDeps.cypress) {
        verificationTools.push("cypress");
      }
      for (const dep of UI_DEPS) {
        if (allDeps[dep]) {
          hasUi = true;
          break;
        }
      }
    } catch {
      // Ignore malformed package.json and continue with defaults
    }
  } else if (await fileExists(path.join(repoRoot, "pyproject.toml"))) {
    ecosystem = "python";
    packageManager = (await fileExists(path.join(repoRoot, "uv.lock"))) ? "uv" : "pip";
    const text = await Bun.file(path.join(repoRoot, "pyproject.toml")).text();
    const runPrefix = packageManager === "uv" ? "uv run " : "";
    if (text.includes("ruff")) {
      linters.push("ruff");
      commands.lint = `${runPrefix}ruff check .`;
    }
    if (text.includes("mypy")) {
      commands.typecheck = `${runPrefix}mypy .`;
    } else if (text.includes("pyright")) {
      commands.typecheck = `${runPrefix}pyright`;
    }
    if (text.includes("pytest")) {
      commands.test = `${runPrefix}pytest`;
    }
    if (text.includes("playwright")) {
      verificationTools.push("playwright");
    }
  } else if (await fileExists(path.join(repoRoot, "Cargo.toml"))) {
    ecosystem = "rust";
    packageManager = "cargo";
    linters.push("clippy");
    commands.lint = "cargo clippy --all-targets";
    commands.test = "cargo test";
  } else if (await fileExists(path.join(repoRoot, "go.mod"))) {
    ecosystem = "go";
    packageManager = "go";
    commands.lint = "go vet ./...";
    commands.test = "go test ./...";
  }

  return {
    projectName,
    ecosystem,
    packageManager,
    commands,
    linters,
    verificationTools,
    detectedInstructions,
    hasUi,
  };
}
