export type EntryOwnership = "managed" | "owned";
export type EntryKind = "file" | "symlink";

export interface ManifestEntry {
  /** Repo-relative POSIX path, e.g. "AGENTS.md" or ".harness/config.json". */
  path: string;
  ownership: EntryOwnership;
  kind: EntryKind;
  /** SHA-256 hex digest for files, or symlink target string hash for symlinks. */
  sha256: string;
  /** Only set when kind === "symlink". */
  target?: string;
}

export interface HarnessManifest {
  schemaVersion: 1;
  harnessVersion: string;
  harnessRoot: string;
  installedAt: string;
  updatedAt: string;
  /** True if the target repo already tracked AGENTS.md in Git at install time. */
  existingAgentsTracked: boolean;
  /** True if the target repo already tracked RTK.md in Git at install time. */
  existingRtkTracked: boolean;
  entries: ManifestEntry[];
}

export interface PlaneConfig {
  workspace?: string;
  projectSlug?: string;
  projectId?: string;
}

/**
 * Tool-agnostic runtime verification strategy (browser automation, API smoke
 * checks, CLI golden tests, emulator scripts, etc.).
 */
export interface VerificationConfig {
  commands: string[];
  baseUrl?: string;
  notes?: string;
}

export interface ProjectConfig {
  schemaVersion: 1;
  projectName: string;
  /** Languages or stacks declared for the repo (curated by human or harness-onboard). */
  languages: string[];
  plane: PlaneConfig;
  /** Open-ended map of named repository commands (checks, tests, build, dev, etc.). */
  commands: Record<string, string>;
  verification: VerificationConfig;
  glossary: Record<string, string>;
}

/**
 * 100% tool- and language-agnostic structural inventory of a repository derived
 * purely from Git and the filesystem (zero ecosystem tables or tool parsers).
 */
export interface ScanResult {
  schemaVersion: 1;
  scannedAt: string;
  projectName: string;
  /** Total tracked/unignored files observed in the repository. */
  totalFiles: number;
  /** Raw file extension histogram sorted by count descending. */
  extensions: Array<{ ext: string; files: number }>;
  /** Top-level files in the repository (excluding managed harness files). */
  rootFiles: string[];
  /** Top-level directories in the repository (excluding .git and .harness). */
  rootDirs: string[];
  /** Tracked/unignored files inside top-level dot-directories (CI, hooks, editor/agent dirs). */
  dotFiles: string[];
  /** Markdown files at repository root (project docs and any existing instructions). */
  rootMarkdownFiles: string[];
}

export interface GraphifyMeta {
  schemaVersion: 1;
  status: "ready" | "missing_cli" | "failed" | "skipped";
  generatedAt?: string;
  headCommit?: string;
  graphPath?: string;
  message?: string;
}

export type CheckSeverity = "ok" | "warn" | "fail";

export interface DiagnosticCheck {
  id: string;
  label: string;
  status: CheckSeverity;
  detail: string;
}

export interface VerifyResult {
  ok: boolean;
  checks: DiagnosticCheck[];
}

export interface DoctorResult {
  ok: boolean;
  checks: DiagnosticCheck[];
}

export const HARNESS_DIR = ".harness";
export const MANIFEST_REL_PATH = ".harness/MANIFEST.json";
export const CONFIG_REL_PATH = ".harness/config.json";
export const SCAN_REL_PATH = ".harness/scan.json";
export const GRAPHIFY_META_REL_PATH = ".harness/graphify-meta.json";
export const GRAPHIFY_OUT_REL_DIR = ".harness/graphify-out";
export const GRAPHIFY_GRAPH_REL_PATH = ".harness/graphify-out/graph.json";
export const FEATURES_INDEX_REL_PATH = ".harness/features/INDEX.md";

export const EXCLUDE_MARKER_START = "# >>> llm-harness >>>";
export const EXCLUDE_MARKER_END = "# <<< llm-harness <<<";

export const ROOT_HARNESS_ENTRIES = [
  "AGENTS.md",
  "RTK.md",
  "CLAUDE.local.md",
  ".harness/",
] as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function assertProjectConfig(value: unknown): ProjectConfig {
  if (!isRecord(value)) {
    throw new Error("Invalid .harness/config.json: expected a JSON object");
  }
  if (value.schemaVersion !== 1) {
    throw new Error(
      `Unsupported .harness/config.json schemaVersion: ${String(value.schemaVersion)}`,
    );
  }
  if (typeof value.projectName !== "string" || value.projectName.trim() === "") {
    throw new Error("Invalid .harness/config.json: projectName must be a non-empty string");
  }
  if (!isRecord(value.plane) || !isRecord(value.commands) || !isRecord(value.verification)) {
    throw new Error(
      "Invalid .harness/config.json: plane, commands, and verification must be objects",
    );
  }
  if (!isRecord(value.glossary)) {
    throw new Error("Invalid .harness/config.json: glossary must be an object");
  }

  const languages = Array.isArray(value.languages)
    ? value.languages.filter((item): item is string => typeof item === "string" && item.length > 0)
    : [];

  const commands: Record<string, string> = {};
  for (const [k, v] of Object.entries(value.commands)) {
    if (typeof v === "string" && v.trim().length > 0) {
      commands[k] = v.trim();
    }
  }

  const verificationCommands = Array.isArray(value.verification.commands)
    ? value.verification.commands.filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0,
      )
    : [];

  const glossary: Record<string, string> = {};
  for (const [k, v] of Object.entries(value.glossary)) {
    if (typeof v !== "string") {
      throw new Error(`Invalid .harness/config.json: glossary[${k}] must be a string`);
    }
    glossary[k] = v;
  }

  return {
    schemaVersion: 1,
    projectName: value.projectName,
    languages,
    plane: {
      workspace: typeof value.plane.workspace === "string" ? value.plane.workspace : undefined,
      projectSlug:
        typeof value.plane.projectSlug === "string" ? value.plane.projectSlug : undefined,
      projectId: typeof value.plane.projectId === "string" ? value.plane.projectId : undefined,
    },
    commands,
    verification: {
      commands: verificationCommands,
      baseUrl:
        typeof value.verification.baseUrl === "string" ? value.verification.baseUrl : undefined,
      notes: typeof value.verification.notes === "string" ? value.verification.notes : undefined,
    },
    glossary,
  };
}

export function assertHarnessManifest(value: unknown): HarnessManifest {
  if (!isRecord(value)) {
    throw new Error("Invalid .harness/MANIFEST.json: expected a JSON object");
  }
  if (value.schemaVersion !== 1) {
    throw new Error(
      `Unsupported .harness/MANIFEST.json schemaVersion: ${String(value.schemaVersion)}`,
    );
  }
  if (
    typeof value.harnessVersion !== "string" ||
    typeof value.harnessRoot !== "string" ||
    typeof value.installedAt !== "string" ||
    typeof value.updatedAt !== "string" ||
    !Array.isArray(value.entries)
  ) {
    throw new Error("Invalid .harness/MANIFEST.json: missing required top-level fields");
  }

  const entries: ManifestEntry[] = value.entries.map((raw, idx) => {
    if (!isRecord(raw)) {
      throw new Error(`Invalid manifest entry at index ${idx}`);
    }
    if (
      typeof raw.path !== "string" ||
      (raw.ownership !== "managed" && raw.ownership !== "owned") ||
      (raw.kind !== "file" && raw.kind !== "symlink") ||
      typeof raw.sha256 !== "string"
    ) {
      throw new Error(`Invalid manifest entry fields at index ${idx}`);
    }
    return {
      path: raw.path,
      ownership: raw.ownership,
      kind: raw.kind,
      sha256: raw.sha256,
      target: typeof raw.target === "string" ? raw.target : undefined,
    };
  });

  return {
    schemaVersion: 1,
    harnessVersion: value.harnessVersion,
    harnessRoot: value.harnessRoot,
    installedAt: value.installedAt,
    updatedAt: value.updatedAt,
    existingAgentsTracked: Boolean(value.existingAgentsTracked),
    existingRtkTracked: Boolean(value.existingRtkTracked),
    entries,
  };
}
