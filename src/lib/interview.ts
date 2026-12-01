import { stdin as input, stdout as output } from "node:process";
import readline from "node:readline/promises";
import { type ProjectConfig, type ScanResult, assertProjectConfig } from "./types.ts";

export interface InterviewOptions {
  nonInteractive?: boolean;
  configFilePath?: string;
  existingConfig?: ProjectConfig | null;
}

function parseKeyValuePairs(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const pair of raw.split(",")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (key && val) {
      result[key] = val;
    }
  }
  return result;
}

function parseCommaList(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function buildDefaultConfig(
  scan: ScanResult,
  existing?: ProjectConfig | null,
): ProjectConfig {
  return {
    schemaVersion: 1,
    projectName: existing?.projectName ?? scan.projectName,
    languages: existing?.languages ?? [],
    linear: {
      teams: existing?.linear.teams ? [...existing.linear.teams] : [],
      project: existing?.linear.project,
    },
    commands: existing?.commands ? { ...existing.commands } : {},
    verification: {
      commands: existing?.verification.commands ?? [],
      baseUrl: existing?.verification.baseUrl,
      notes: existing?.verification.notes,
    },
    glossary: existing?.glossary ?? {},
  };
}

export async function runOnboardingInterview(
  scan: ScanResult,
  options: InterviewOptions = {},
): Promise<ProjectConfig> {
  if (options.configFilePath) {
    const raw: unknown = await Bun.file(options.configFilePath).json();
    return assertProjectConfig(raw);
  }

  const defaults = buildDefaultConfig(scan, options.existingConfig);
  if (options.nonInteractive || !input.isTTY) {
    return defaults;
  }

  const rl = readline.createInterface({ input, output });
  try {
    const ask = async (label: string, fallback?: string): Promise<string | undefined> => {
      const hint = fallback ? ` [${fallback}]` : "";
      const answer = (await rl.question(`${label}${hint}: `)).trim();
      if (answer === "-") return undefined;
      return answer.length > 0 ? answer : fallback;
    };

    const topExts = scan.extensions
      .slice(0, 8)
      .map((e) => `${e.ext}(${e.files})`)
      .join(", ");

    console.log("\n--- Repository Structural Scan (saved to .harness/scan.json) ---");
    console.log(`Files: ${scan.totalFiles} | Top extensions: ${topExts || "none"}`);
    console.log(`Root dirs: ${scan.rootDirs.join(", ") || "none"}`);
    console.log(`Root markdown: ${scan.rootMarkdownFiles.join(", ") || "none"}`);
    console.log(`Dot-directory files: ${scan.dotFiles.length}`);

    console.log("\n--- Harness Onboarding Interview (Enter to accept defaults, '-' to clear) ---");
    const projectName = (await ask("Project name", defaults.projectName)) ?? defaults.projectName;
    const languagesRaw = await ask(
      "Primary languages/stacks (comma-separated, optional)",
      defaults.languages.join(", ") || undefined,
    );
    const languages = languagesRaw ? parseCommaList(languagesRaw) : [];

    const linearTeamsRaw = await ask(
      "Linear team keys (comma-separated, e.g. WFM2, PAY; optional)",
      defaults.linear.teams.join(", ") || undefined,
    );
    const linearTeams = linearTeamsRaw ? parseCommaList(linearTeamsRaw) : [];
    const linearProject = await ask("Linear project (optional)", defaults.linear.project);

    const defaultCommandsPreview = Object.entries(defaults.commands)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ");
    const commandsRaw = await ask(
      "Deterministic commands/checks (name=command, comma-separated, optional)",
      defaultCommandsPreview || undefined,
    );
    const commands =
      commandsRaw && commandsRaw !== defaultCommandsPreview
        ? { ...defaults.commands, ...parseKeyValuePairs(commandsRaw) }
        : defaults.commands;

    const verifyCmdsRaw = await ask(
      "Runtime verification commands (comma-separated, optional)",
      defaults.verification.commands.join(", ") || undefined,
    );
    const verificationCommands = verifyCmdsRaw ? parseCommaList(verifyCmdsRaw) : [];

    const baseUrl = await ask("Local app/service URL (optional)", defaults.verification.baseUrl);
    const verificationNotes = await ask(
      "Runtime verification notes (how to prove behavior works, optional)",
      defaults.verification.notes,
    );

    const glossaryRaw = await ask(
      "Initial glossary entries (term=definition, comma-separated, optional)",
    );

    const glossary = {
      ...defaults.glossary,
      ...(glossaryRaw ? parseKeyValuePairs(glossaryRaw) : {}),
    };

    return {
      schemaVersion: 1,
      projectName,
      languages,
      linear: {
        teams: linearTeams,
        project: linearProject,
      },
      commands,
      verification: {
        commands: verificationCommands,
        baseUrl,
        notes: verificationNotes,
      },
      glossary,
    };
  } finally {
    rl.close();
  }
}
