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

/**
 * Tool-agnostic issue/ticket tracker configuration (Plane, Linear, Jira,
 * GitHub Issues, etc.). Owns scope, accepted decisions, priorities, and status.
 * Supports MCP as well as non-MCP interfaces (CLI, REST/HTTP, GraphQL, etc.)
 * by explicitly telling the agent how to invoke the tracker.
 */
export interface TrackerConfig {
  /** Tracker provider name (e.g. "plane", "linear", "jira", "github-issues"). */
  provider?: string;
  /** Access interface the agent uses: "mcp", "cli", "rest", "http", "graphql", etc. */
  interface?: string;
  /** Optional workspace / org / owner identifier in the tracker. */
  workspace?: string;
  /** Optional project / repo / board identifier in the tracker. */
  project?: string;
  /** Optional team keys or issue prefixes whose tickets touch this repo (e.g. ["WFM2", "PAY"]). */
  teams: string[];
  /** Optional API or web base URL (useful for self-hosted Plane, Jira, or REST/HTTP endpoints). */
  baseUrl?: string;
  /** Optional environment variable names used for authentication (never raw secrets). */
  authEnv: string[];
  /**
   * Optional named operations telling the agent exact CLI commands or HTTP/REST/GraphQL
   * templates to invoke (e.g. read, comment, listStates, transition).
   */
  operations: Record<string, string>;
  /** Optional usage instructions, payload format, or workflow notes for the agent. */
  notes?: string;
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
  tracker: TrackerConfig;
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
export const EVIDENCE_REL_DIR = ".harness/evidence";

/**
 * QA / dogfood session docs. Defect evidence ids (`D-<n>`) are coupled to a
 * session doc at `.harness/qa/<slug>.md`, so exploratory findings live in the
 * harness instead of scattered tool output.
 */
export const QA_REL_DIR = ".harness/qa";

/**
 * Evidence kind an acceptance criterion declares in the feature file:
 * `[exec]` executable proof (test/command output), `[ui]` visual proof
 * (screenshot/recording), `[both]` either kind alone is insufficient.
 * Undeclared ACs default to `"exec"` for gate purposes but `harness doctor`
 * surfaces them as declaration debt.
 */
export type AcEvidenceType = "exec" | "ui" | "both";

/** One captured evidence record: a real command run (or attached artifact) proving an acceptance criterion. */
export interface EvidenceEntry {
  /** Stable acceptance-criterion id from the feature file (e.g. `AC-2`). */
  acId: string;
  /** Exact shell command that was executed to produce this evidence. */
  command: string;
  exitCode: number;
  /**
   * `"blocked"` when the evidence could not be captured (environment unreachable,
   * missing credentials, etc.) and `harness evidence block` recorded the reason.
   * Undefined means a normal captured entry. Blocked entries satisfy
   * `harness evidence gate` but are surfaced by `harness doctor` with their reason.
   */
  status?: "blocked";
  /** Why the evidence is blocked; only set when `status === "blocked"`. */
  blockReason?: string;
  capturedAt: string;
  /** Repository HEAD at capture time, to detect stale evidence. */
  headCommit?: string;
  /** Repo-relative path of the captured log file. */
  logPath: string;
  /** SHA-256 of the log file contents. */
  logSha256: string;
  /** Repo-relative paths of attached artifacts (screenshots, recordings). */
  attachments: Array<{ path: string; sha256: string }>;
  /**
   * Repo-relative path of the verification script copied in via `--script`.
   * Records *what* was executed for UI captures so the manifest is auditable
   * beyond an opaque one-liner.
   */
  scriptPath?: string;
  /** SHA-256 of the copied verification script. */
  scriptSha256?: string;
  /**
   * ISO timestamp recorded by `harness evidence display` once the visual evidence
   * was rendered inline in the conversation for the human. Required for entries
   * with image/video attachments; re-capture clears it.
   */
  displayedAt?: string;
}

/** Per-slug evidence manifest written exclusively by `harness evidence capture`. */
export interface EvidenceManifest {
  schemaVersion: 1;
  slug: string;
  entries: EvidenceEntry[];
}

export function evidenceManifestRelPath(slug: string): string {
  return `${EVIDENCE_REL_DIR}/${slug}/manifest.json`;
}

/** Claude Code skill discovery dir; harness skills are linked here as managed symlinks. */
export const CLAUDE_SKILLS_REL_DIR = ".claude/skills";

/** Agent Skills spec discovery dir (pi, opencode, and other spec-compatible agents). */
export const AGENTS_SKILLS_REL_DIR = ".agents/skills";

/** Every repo-relative skill discovery dir the harness links skills into. */
export const SKILL_LINK_DIRS = [CLAUDE_SKILLS_REL_DIR, AGENTS_SKILLS_REL_DIR] as const;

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

function parseOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function parseStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim())
    : [];
}

function parseTrackerConfig(value: Record<string, unknown>): TrackerConfig {
  if (value.tracker !== undefined) {
    if (!isRecord(value.tracker)) {
      throw new Error("Invalid .harness/config.json: tracker must be an object");
    }
    const raw = value.tracker;
    if (raw.operations !== undefined && !isRecord(raw.operations)) {
      throw new Error("Invalid .harness/config.json: tracker.operations must be an object");
    }
    const operations: Record<string, string> = {};
    if (isRecord(raw.operations)) {
      for (const [k, v] of Object.entries(raw.operations)) {
        if (typeof v === "string" && v.trim().length > 0) {
          operations[k.trim()] = v.trim();
        }
      }
    }
    return {
      provider: parseOptionalString(raw.provider),
      interface: parseOptionalString(raw.interface),
      workspace: parseOptionalString(raw.workspace),
      project: parseOptionalString(raw.project),
      teams: parseStringArray(raw.teams),
      baseUrl: parseOptionalString(raw.baseUrl),
      authEnv: parseStringArray(raw.authEnv),
      operations,
      notes: parseOptionalString(raw.notes),
    };
  }

  // Legacy migration: configs written with `linear` or `plane` keys before tracker-agnostic schema.
  if (value.linear !== undefined) {
    if (!isRecord(value.linear)) {
      throw new Error("Invalid .harness/config.json: linear must be an object");
    }
    const teams = parseStringArray(value.linear.teams);
    const project = parseOptionalString(value.linear.project);
    const hasLinear = teams.length > 0 || Boolean(project);
    return {
      provider: hasLinear ? "linear" : undefined,
      interface: hasLinear ? "mcp" : undefined,
      teams,
      project,
      authEnv: [],
      operations: {},
    };
  }

  if (value.plane !== undefined) {
    if (!isRecord(value.plane)) {
      throw new Error("Invalid .harness/config.json: plane must be an object");
    }
    const workspace =
      parseOptionalString(value.plane.workspace) ?? parseOptionalString(value.plane.workspaceSlug);
    const project =
      parseOptionalString(value.plane.project) ?? parseOptionalString(value.plane.projectSlug);
    const hasPlane = Boolean(workspace || project);
    return {
      provider: hasPlane ? "plane" : undefined,
      interface: hasPlane ? "mcp" : undefined,
      workspace,
      project,
      teams: [],
      authEnv: [],
      operations: {},
    };
  }

  return {
    teams: [],
    authEnv: [],
    operations: {},
  };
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
  if (!isRecord(value.commands) || !isRecord(value.verification)) {
    throw new Error("Invalid .harness/config.json: commands and verification must be objects");
  }
  const tracker = parseTrackerConfig(value);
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
    tracker,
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
