import { stdin as input, stdout as output } from "node:process";
import readline from "node:readline/promises";
import { type ProjectConfig, type ScanResult, assertProjectConfig } from "./types.ts";

export interface InterviewOptions {
  nonInteractive?: boolean;
  configFilePath?: string;
  existingConfig?: ProjectConfig | null;
}

function parseGlossaryInput(raw: string): Record<string, string> {
  const glossary: Record<string, string> = {};
  for (const pair of raw.split(",")) {
    const trimmed = pair.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const term = trimmed.slice(0, eqIdx).trim();
    const def = trimmed.slice(eqIdx + 1).trim();
    if (term && def) {
      glossary[term] = def;
    }
  }
  return glossary;
}

export function buildDefaultConfig(
  scan: ScanResult,
  existing?: ProjectConfig | null,
): ProjectConfig {
  return {
    schemaVersion: 1,
    projectName: existing?.projectName ?? scan.projectName,
    ecosystem: existing?.ecosystem ?? scan.ecosystem,
    packageManager: existing?.packageManager ?? scan.packageManager,
    plane: {
      workspace: existing?.plane.workspace,
      projectSlug: existing?.plane.projectSlug,
      projectId: existing?.plane.projectId,
    },
    commands: {
      lint: existing?.commands.lint ?? scan.commands.lint,
      typecheck: existing?.commands.typecheck ?? scan.commands.typecheck,
      test: existing?.commands.test ?? scan.commands.test,
      dev: existing?.commands.dev ?? scan.commands.dev,
      e2e: existing?.commands.e2e ?? scan.commands.e2e,
    },
    verification: {
      tool:
        existing?.verification.tool ??
        scan.verificationTools[0] ??
        (scan.hasUi ? "playwright" : undefined),
      baseUrl: existing?.verification.baseUrl,
    },
    glossary: existing?.glossary ?? {},
    detectedInstructions: scan.detectedInstructions,
  };
}

export async function runOnboardingInterview(
  scan: ScanResult,
  options: InterviewOptions = {},
): Promise<ProjectConfig> {
  if (options.configFilePath) {
    const raw: unknown = await Bun.file(options.configFilePath).json();
    const parsed = assertProjectConfig(raw);
    return {
      ...parsed,
      detectedInstructions:
        parsed.detectedInstructions.length > 0
          ? parsed.detectedInstructions
          : scan.detectedInstructions,
    };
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

    console.log("\n--- Harness Onboarding Interview (Enter to accept defaults, '-' to clear) ---");
    const projectName = (await ask("Project name", defaults.projectName)) ?? defaults.projectName;
    const planeWorkspace = await ask("Plane workspace slug (optional)", defaults.plane.workspace);
    const planeProjectSlug = await ask("Plane project slug (optional)", defaults.plane.projectSlug);
    const lint = await ask("Lint command", defaults.commands.lint);
    const typecheck = await ask("Typecheck command", defaults.commands.typecheck);
    const test = await ask("Test command", defaults.commands.test);
    const dev = await ask("Dev server command", defaults.commands.dev);
    const e2e = await ask("E2E / verification command", defaults.commands.e2e);
    const verificationTool = await ask("Runtime verification tool", defaults.verification.tool);
    const baseUrl = await ask("Local app URL (optional)", defaults.verification.baseUrl);
    const glossaryRaw = await ask(
      "Initial glossary entries (term=definition, comma-separated, optional)",
    );

    const glossary = {
      ...defaults.glossary,
      ...(glossaryRaw ? parseGlossaryInput(glossaryRaw) : {}),
    };

    return {
      schemaVersion: 1,
      projectName,
      ecosystem: defaults.ecosystem,
      packageManager: defaults.packageManager,
      plane: {
        workspace: planeWorkspace,
        projectSlug: planeProjectSlug,
        projectId: defaults.plane.projectId,
      },
      commands: { lint, typecheck, test, dev, e2e },
      verification: { tool: verificationTool, baseUrl },
      glossary,
      detectedInstructions: scan.detectedInstructions,
    };
  } finally {
    rl.close();
  }
}
