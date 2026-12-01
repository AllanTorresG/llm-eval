#!/usr/bin/env bun
import { runDoctor } from "./commands/doctor.ts";
import { runInstall } from "./commands/install.ts";
import { runRefresh } from "./commands/refresh.ts";
import { runUninstall } from "./commands/uninstall.ts";
import { runVerify } from "./commands/verify.ts";
import { getHarnessVersion } from "./lib/paths.ts";
import type { DiagnosticCheck } from "./lib/types.ts";

interface ParsedArgs {
  command?: string;
  targetDir: string;
  yes: boolean;
  configPath?: string;
  skipGraphify: boolean;
  withGraphify: boolean;
  purge: boolean;
  json: boolean;
  help: boolean;
  version: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    targetDir: process.cwd(),
    yes: false,
    skipGraphify: false,
    withGraphify: false,
    purge: false,
    json: false,
    help: false,
    version: false,
  };

  const positionals: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg) continue;
    switch (arg) {
      case "-h":
      case "--help":
        parsed.help = true;
        break;
      case "-v":
      case "--version":
        parsed.version = true;
        break;
      case "-y":
      case "--yes":
        parsed.yes = true;
        break;
      case "--skip-graphify":
        parsed.skipGraphify = true;
        break;
      case "--graphify":
        parsed.withGraphify = true;
        break;
      case "--purge":
        parsed.purge = true;
        break;
      case "--json":
        parsed.json = true;
        break;
      case "--config": {
        const next = argv[i + 1];
        if (!next) {
          throw new Error("--config requires a file path argument");
        }
        parsed.configPath = next;
        i++;
        break;
      }
      default:
        if (arg.startsWith("-")) {
          throw new Error(`Unknown option: ${arg}`);
        }
        positionals.push(arg);
        break;
    }
  }

  parsed.command = positionals[0];
  if (positionals[1]) {
    parsed.targetDir = positionals[1];
  }
  return parsed;
}

function printHelp(): void {
  console.log(`llm-eval harness CLI

Usage:
  harness <command> [target-dir] [options]

Commands:
  install [dir]     Install harness invisibly into a Git repository
  refresh [dir]     Re-render managed artifacts from .harness/config.json (resets drift)
  verify [dir]      Verify Git invisibility, symlinks, and MANIFEST.json checksums
  doctor [dir]      Audit repository readiness against INVENTORY.md and Inverted Pyramid
  uninstall [dir]   Remove managed harness artifacts and Git exclude block

Options:
  -y, --yes             Non-interactive install (accept scanner defaults)
  --config <path>       Load ProjectConfig JSON file during install
  --skip-graphify       Skip Graphify extraction during install
  --graphify            Also re-run Graphify extraction during refresh
  --purge               With uninstall: also delete project-owned .harness/ files
  --json                Emit machine-readable JSON output
  -v, --version         Show harness version
  -h, --help            Show this help message
`);
}

function printChecks(checks: DiagnosticCheck[]): void {
  for (const check of checks) {
    const tag = check.status === "ok" ? "[OK]  " : check.status === "warn" ? "[WARN]" : "[FAIL]";
    console.log(`${tag} ${check.label}: ${check.detail}`);
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (args.version) {
    console.log(await getHarnessVersion());
    return;
  }

  if (args.help || !args.command) {
    printHelp();
    if (!args.help) process.exitCode = 1;
    return;
  }

  switch (args.command) {
    case "install": {
      const result = await runInstall({
        targetDir: args.targetDir,
        nonInteractive: args.yes,
        configFilePath: args.configPath,
        skipGraphify: args.skipGraphify,
      });
      if (args.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`Installed harness into ${result.repoRoot}`);
        console.log(
          `Graphify: ${result.graphify.status}${result.graphify.message ? ` — ${result.graphify.message}` : ""}`,
        );
        printChecks(result.verify.checks);
      }
      if (!result.verify.ok) process.exitCode = 1;
      break;
    }

    case "refresh": {
      const result = await runRefresh({
        targetDir: args.targetDir,
        withGraphify: args.withGraphify,
      });
      if (args.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`Refreshed managed harness files in ${result.repoRoot}`);
        if (result.removedStaleManaged.length > 0) {
          console.log(`Removed stale managed files: ${result.removedStaleManaged.join(", ")}`);
        }
        if (result.graphify) {
          console.log(
            `Graphify: ${result.graphify.status}${result.graphify.message ? ` — ${result.graphify.message}` : ""}`,
          );
        }
        printChecks(result.verify.checks);
      }
      if (!result.verify.ok) process.exitCode = 1;
      break;
    }

    case "verify": {
      const result = await runVerify(args.targetDir);
      if (args.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        printChecks(result.checks);
      }
      if (!result.ok) process.exitCode = 1;
      break;
    }

    case "doctor": {
      const result = await runDoctor(args.targetDir);
      if (args.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        printChecks(result.checks);
      }
      if (!result.ok) process.exitCode = 1;
      break;
    }

    case "uninstall": {
      const result = await runUninstall({
        targetDir: args.targetDir,
        purge: args.purge,
      });
      if (args.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`Uninstalled harness from ${result.repoRoot}`);
        console.log(`Removed: ${result.removedPaths.length} item(s)`);
        if (result.preservedOwned.length > 0) {
          console.log(
            `Preserved project-owned files (use --purge to remove): ${result.preservedOwned.join(", ")}`,
          );
        }
        console.log(`Git exclude block removed: ${result.excludeBlockRemoved ? "yes" : "no"}`);
      }
      break;
    }

    default:
      console.error(`Unknown command: ${args.command}`);
      printHelp();
      process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Error: ${message}`);
  process.exitCode = 1;
});
