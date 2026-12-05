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
    tracker: {
      provider: existing?.tracker.provider,
      interface: existing?.tracker.interface,
      workspace: existing?.tracker.workspace,
      project: existing?.tracker.project,
      teams: existing?.tracker.teams ? [...existing.tracker.teams] : [],
      baseUrl: existing?.tracker.baseUrl,
      authEnv: existing?.tracker.authEnv ? [...existing.tracker.authEnv] : [],
      operations: existing?.tracker.operations ? { ...existing.tracker.operations } : {},
      notes: existing?.tracker.notes,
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

    const trackerProvider = await ask(
      "Issue tracker provider (e.g. plane, linear, jira, github-issues; optional)",
      defaults.tracker.provider,
    );
    let trackerInterface = defaults.tracker.interface;
    let trackerWorkspace = defaults.tracker.workspace;
    let trackerProject = defaults.tracker.project;
    let trackerTeams = defaults.tracker.teams;
    let trackerBaseUrl = defaults.tracker.baseUrl;
    let trackerAuthEnv = defaults.tracker.authEnv;
    let trackerOperations = defaults.tracker.operations;
    let trackerNotes = defaults.tracker.notes;

    const hasExistingTracker = Boolean(
      defaults.tracker.provider ||
        defaults.tracker.interface ||
        defaults.tracker.workspace ||
        defaults.tracker.project ||
        defaults.tracker.teams.length > 0 ||
        Object.keys(defaults.tracker.operations).length > 0 ||
        defaults.tracker.notes,
    );

    if (trackerProvider || hasExistingTracker) {
      trackerInterface = await ask(
        "Tracker access interface (mcp, cli, rest, http, graphql; optional)",
        defaults.tracker.interface,
      );
      trackerWorkspace = await ask("Tracker workspace/org (optional)", defaults.tracker.workspace);
      trackerProject = await ask("Tracker project/repo/board (optional)", defaults.tracker.project);
      const trackerTeamsRaw = await ask(
        "Tracker team keys/prefixes (comma-separated, e.g. WFM2, PAY; optional)",
        defaults.tracker.teams.join(", ") || undefined,
      );
      trackerTeams = trackerTeamsRaw ? parseCommaList(trackerTeamsRaw) : [];

      trackerBaseUrl = await ask(
        "Tracker base URL (optional, for self-hosted or REST/HTTP APIs)",
        defaults.tracker.baseUrl,
      );
      const trackerAuthEnvRaw = await ask(
        "Tracker auth env var names (comma-separated, e.g. PLANE_API_KEY; never secrets; optional)",
        defaults.tracker.authEnv.join(", ") || undefined,
      );
      trackerAuthEnv = trackerAuthEnvRaw ? parseCommaList(trackerAuthEnvRaw) : [];

      const defaultOpsPreview = Object.entries(defaults.tracker.operations)
        .map(([k, v]) => `${k}=${v}`)
        .join(", ");
      const trackerOpsRaw = await ask(
        "Tracker operations for non-MCP/custom access (name=command/template, comma-separated, e.g. read=gh issue view <id>; optional)",
        defaultOpsPreview || undefined,
      );
      trackerOperations =
        trackerOpsRaw && trackerOpsRaw !== defaultOpsPreview
          ? { ...defaults.tracker.operations, ...parseKeyValuePairs(trackerOpsRaw) }
          : trackerOpsRaw
            ? defaults.tracker.operations
            : {};

      trackerNotes = await ask(
        "Tracker usage notes (how to read, comment, and transition issues; optional)",
        defaults.tracker.notes,
      );
    }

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
      tracker: {
        provider: trackerProvider,
        interface: trackerInterface,
        workspace: trackerWorkspace,
        project: trackerProject,
        teams: trackerTeams,
        baseUrl: trackerBaseUrl,
        authEnv: trackerAuthEnv,
        operations: trackerOperations,
        notes: trackerNotes,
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
