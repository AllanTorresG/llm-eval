#!/usr/bin/env bun
import { stat } from "node:fs/promises";
import { runDoctor } from "./commands/doctor.ts";
import { runInstall } from "./commands/install.ts";
import { runRefresh } from "./commands/refresh.ts";
import { runUninstall } from "./commands/uninstall.ts";
import { runVerify } from "./commands/verify.ts";
import {
  blockEvidence,
  captureEvidence,
  formatVisualEvidenceEmbeds,
  hasVisualAttachments,
  isVisualEvidencePath,
  markEvidenceDisplayed,
} from "./lib/evidence.ts";
import { evaluateEvidenceGate } from "./lib/gate.ts";
import { getHarnessVersion } from "./lib/paths.ts";
import type { DiagnosticCheck } from "./lib/types.ts";

interface ParsedArgs {
  command?: string;
  positionals: string[];
  /** Arguments after the `--` separator (e.g. the shell command for evidence capture). */
  commandArgs: string[];
  targetDir: string;
  yes: boolean;
  configPath?: string;
  skipGraphify: boolean;
  withGraphify: boolean;
  purge: boolean;
  json: boolean;
  help: boolean;
  version: boolean;
  strict: boolean;
  reason: string;
  attach: string[];
  script?: string;
}

function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    positionals: [],
    commandArgs: [],
    targetDir: process.cwd(),
    yes: false,
    skipGraphify: false,
    withGraphify: false,
    purge: false,
    json: false,
    help: false,
    version: false,
    strict: false,
    reason: "",
    attach: [],
  };

  const positionals: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg === "--") {
      parsed.commandArgs = argv.slice(i + 1);
      break;
    }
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
      case "--attach": {
        const next = argv[i + 1];
        if (!next) {
          throw new Error("--attach requires a file path argument");
        }
        parsed.attach.push(next);
        i++;
        break;
      }
      case "--script": {
        const next = argv[i + 1];
        if (!next) {
          throw new Error("--script requires a file path argument");
        }
        parsed.script = next;
        i++;
        break;
      }
      case "--config": {
        const next = argv[i + 1];
        if (!next) {
          throw new Error("--config requires a file path argument");
        }
        parsed.configPath = next;
        i++;
        break;
      }
      case "--strict": {
        parsed.strict = true;
        break;
      }
      case "--reason": {
        const next = argv[i + 1];
        if (!next) {
          throw new Error("--reason requires a text argument");
        }
        parsed.reason = next;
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

  parsed.positionals = positionals;
  parsed.command = positionals[0];
  if (positionals[1] && positionals[0] !== "evidence") {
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
  doctor [dir]      Audit repository readiness against INVENTORY.md and Inverted Pyramid.
                   Renders the full evidence matrix (AC, declared type, evidence state,
                   freshness) so gaps are auditable without reading prose.
                   (--strict: evidence gaps, undeclared ACs, and undeclared AC types
                   become failures; use in CI)
  uninstall [dir]   Remove managed harness artifacts and Git exclude block
  evidence gate <slug> [dir]
                   Mechanical gate that must pass BEFORE claiming completion in the
                   conversation: every declared AC-<n> needs passing evidence at HEAD
                   or an explicit block, and visual evidence must have a display
                   receipt. The tracker is out of scope; commenting or moving ticket
                   states is optional and human-decided.
  evidence capture <slug> <AC-n|D-n|Q-n> [dir] -- <command>
                   Run <command> and record the outcome as evidence for the
                   feature's acceptance criterion (AC-<n>) or a QA check (Q-<n>,
                   passing coverage) / QA defect (D-<n>) under harness-qa; QA ids
                   require .harness/qa/<slug>.md. Use --attach <file> (repeatable)
                   to register screenshots/recordings produced by external tools,
                   and --script <file> to copy the verification script into the
                   evidence folder so the manifest records what actually ran. Qs/ACs
                   declared [ui]/[both] REQUIRE a visual --attach: executable-only
                   captures are rejected at capture time.
  evidence block <slug> <AC-n|D-n|Q-n> [dir] --reason "..."
                   Record that the evidence cannot be captured (unreachable
                   environment, missing credentials, ...). The only legitimate way to
                   close a criterion without proof: explicit, auditable, surfaced by
                   doctor. Capture real evidence later to replace it.
  evidence display <slug> <AC-n|D-n|Q-n> [dir]
                   Record a display receipt: the visual evidence (screenshots or
                   recordings) was inspected with the native image tool AND shown
                   inline in the reply for the human. Required for image/video
                   evidence before claiming completion; "harness doctor" fails
                   without it.

Options:
  -y, --yes             Non-interactive install (accept scanner defaults)
  --config <path>       Load ProjectConfig JSON file during install
  --skip-graphify       Skip Graphify extraction during install
  --graphify            Also re-run Graphify extraction during refresh
  --purge               With uninstall: also delete project-owned .harness/ files
  --attach <file>       With evidence capture: copy an existing artifact (e.g. screenshot)
  --script <file>       With evidence capture: copy the verification script into the evidence folder
  --reason <text>       With evidence block: why the evidence cannot be captured (required)
  --strict              With doctor: treat evidence warnings as failures (CI gate)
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
      const result = await runDoctor(args.targetDir, { strict: args.strict });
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

    case "evidence": {
      const [sub, slug, acId, dir] = args.positionals.slice(1);
      if (sub === "gate") {
        // For gate the third positional is the target dir (there is no AC id).
        let gateDir = process.cwd();
        if (acId) {
          const dirStat = await stat(acId).catch(() => null);
          if (!dirStat?.isDirectory()) {
            console.error("Usage: harness evidence gate <slug> [dir]");
            process.exitCode = 1;
            break;
          }
          gateDir = acId;
        }
        if (!slug) {
          console.error("Usage: harness evidence gate <slug> [dir]");
          process.exitCode = 1;
          break;
        }
        const { resolveGitRoot } = await import("./lib/git.ts");
        const gateRoot = await resolveGitRoot(gateDir);
        const gate = await evaluateEvidenceGate(gateRoot, slug);
        if (args.json) {
          console.log(JSON.stringify(gate, null, 2));
          if (!gate.ok) process.exitCode = 1;
          break;
        }
        const icons: Record<string, string> = {
          captured: "[OK]  ",
          blocked: "[BLK] ",
          missing: "[FAIL]",
          failed: "[FAIL]",
          stale: "[FAIL]",
          undisplayed: "[FAIL]",
          "wrong-type": "[FAIL]",
          "ui-undeclared": "[FAIL]",
        };
        for (const row of gate.rows) {
          const typeTag = row.declaredType ? `[${row.declaredType}]` : "[?]";
          console.log(`${icons[row.state]} ${row.acId} ${typeTag}: ${row.detail}`);
        }
        if (gate.ok) {
          const blockedCount = gate.rows.filter((r) => r.state === "blocked").length;
          console.log(
            blockedCount > 0
              ? `\n[OK]  Evidence gate passed for '${slug}' (${blockedCount} blocked criterion/criteria with recorded reason). Present the completion recap rendered from this checklist; tracker comments and state moves are optional and human-decided.`
              : `\n[OK]  Evidence gate passed for '${slug}'. Present the completion recap rendered from this checklist; tracker comments and state moves are optional and human-decided.`,
          );
        } else {
          console.log(
            `\n[FAIL] Evidence gate blocked for '${slug}'. Do NOT claim completion or present a completion summary until every row passes (capture, display, or explicit block).`,
          );
          process.exitCode = 1;
        }
        break;
      }
      if ((sub !== "capture" && sub !== "display" && sub !== "block") || !slug || !acId) {
        console.error("Usage: harness evidence gate <slug> [dir]");
        console.error("       harness evidence capture <slug> <AC-n|D-n|Q-n> [dir] -- <command>");
        console.error('       harness evidence block <slug> <AC-n|D-n|Q-n> [dir] --reason "..."');
        console.error("       harness evidence display <slug> <AC-n|D-n|Q-n> [dir]");
        process.exitCode = 1;
        break;
      }
      let targetDir = process.cwd();
      if (dir) {
        const dirStat = await stat(dir).catch(() => null);
        if (!dirStat?.isDirectory()) {
          console.error(`Not a directory: ${dir}`);
          process.exitCode = 1;
          break;
        }
        targetDir = dir;
      }
      const { resolveGitRoot } = await import("./lib/git.ts");
      const repoRoot = await resolveGitRoot(targetDir);

      if (sub === "block") {
        if (!args.reason.trim()) {
          console.error(
            'A block reason is required: harness evidence block <slug> <AC-n> --reason "..."',
          );
          process.exitCode = 1;
          break;
        }
        const blocked = await blockEvidence({ repoRoot, slug, acId, reason: args.reason });
        if (args.json) {
          console.log(JSON.stringify(blocked, null, 2));
        } else {
          console.log(
            `[BLK] ${blocked.entry.acId} of '${slug}' recorded as blocked: ${args.reason.trim()}`,
          );
          console.log(`      log: ${blocked.entry.logPath}`);
          console.log(`      manifest: ${blocked.manifestPath}`);
          console.log("");
          console.log(
            "   State this block explicitly in the session recap and in the feature file.",
          );
          console.log("   Capture real proof later with `harness evidence capture` to replace it.");
        }
        break;
      }

      if (sub === "display") {
        const displayed = await markEvidenceDisplayed({ repoRoot, slug, acId });
        const embeds = await formatVisualEvidenceEmbeds({
          repoRoot,
          acId: displayed.entry.acId,
          slug,
          artifactPaths: displayed.entry.attachments
            .filter((a) => isVisualEvidencePath(a.path))
            .map((a) => a.path),
        });
        if (args.json) {
          console.log(JSON.stringify({ ...displayed, embeds }, null, 2));
        } else {
          console.log(
            `[OK]  Display receipt recorded: ${displayed.entry.acId} of '${slug}' shown at ${displayed.entry.displayedAt}`,
          );
          console.log(`      manifest: ${displayed.manifestPath}`);
          for (const embed of embeds) {
            console.log(`      embed: ${embed}`);
          }
        }
        break;
      }

      const command = args.commandArgs.join(" ").trim();
      if (!command) {
        console.error("Missing command after -- (e.g. -- curl -s http://localhost:4311/api/x)");
        process.exitCode = 1;
        break;
      }
      const result = await captureEvidence({
        repoRoot,
        slug,
        acId,
        command,
        attachments: args.attach,
        script: args.script,
      });
      if (args.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(
          `${result.ok ? "[OK]  " : "[FAIL]"} Evidence ${result.entry.acId} for '${slug}': command exited ${result.entry.exitCode}`,
        );
        console.log(`      log: ${result.entry.logPath}`);
        console.log(`      manifest: ${result.manifestPath}`);
        if (result.entry.attachments.length > 0) {
          console.log(
            `      attachments: ${result.entry.attachments.map((a) => a.path).join(", ")}`,
          );
        }
        if (hasVisualAttachments(result.entry)) {
          const visual = result.entry.attachments
            .filter((a) => isVisualEvidencePath(a.path))
            .map((a) => a.path);
          const embeds = await formatVisualEvidenceEmbeds({
            repoRoot,
            acId: result.entry.acId,
            slug,
            artifactPaths: visual,
          });
          console.log("");
          console.log("⚠  DISPLAY REQUIRED (evidence rule: show, don't file): inspect and show");
          console.log("   visual evidence inline for the human BEFORE claiming completion:");
          console.log("      1. inspect each file with your native image tool:");
          for (const p of visual) {
            console.log(`         ${p}`);
          }
          console.log("      2. put this on its own line in your reply to the human:");
          for (const embed of embeds) {
            console.log(embed.startsWith("::orca-visual") ? embed : `         ${embed}`);
          }
          console.log(
            `      3. record the receipt: harness evidence display ${slug} ${result.entry.acId}`,
          );
          console.log("   `harness doctor` fails on visual evidence without a display receipt.");
        }
      }
      if (!result.ok) process.exitCode = 1;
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
