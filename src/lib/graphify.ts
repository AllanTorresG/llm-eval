import { mkdir } from "node:fs/promises";
import path from "node:path";
import { getHeadCommit } from "./git.ts";
import {
  GRAPHIFY_GRAPH_REL_PATH,
  GRAPHIFY_META_REL_PATH,
  GRAPHIFY_OUT_REL_DIR,
  type GraphifyMeta,
} from "./types.ts";

export interface GraphifySpawnResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Executes the Graphify CLI. Tests can inject a fake via `spawnFn` so the
 * env/args contract stays testable on platforms without POSIX shell scripts.
 */
export type GraphifySpawnFn = (
  cmd: string[],
  options: { cwd: string; env: Record<string, string | undefined> },
) => Promise<GraphifySpawnResult>;

async function defaultSpawnGraphify(
  cmd: string[],
  options: { cwd: string; env: Record<string, string | undefined> },
): Promise<GraphifySpawnResult> {
  const proc = Bun.spawn(cmd, {
    cwd: options.cwd,
    env: options.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

export interface GraphifyRunOptions {
  skip?: boolean;
  /** Override binary lookup for tests. */
  binaryPath?: string | null;
  /** Override process execution for tests. */
  spawnFn?: GraphifySpawnFn;
}

export function findGraphifyBinary(): string | null {
  return Bun.which("graphify");
}

export async function writeGraphifyMeta(repoRoot: string, meta: GraphifyMeta): Promise<void> {
  const absPath = path.join(repoRoot, GRAPHIFY_META_REL_PATH);
  await mkdir(path.dirname(absPath), { recursive: true });
  await Bun.write(absPath, `${JSON.stringify(meta, null, 2)}\n`);
}

export async function readGraphifyMeta(repoRoot: string): Promise<GraphifyMeta | null> {
  const absPath = path.join(repoRoot, GRAPHIFY_META_REL_PATH);
  const file = Bun.file(absPath);
  if (!(await file.exists())) {
    return null;
  }
  try {
    return (await file.json()) as GraphifyMeta;
  } catch {
    return null;
  }
}

/**
 * Runs Graphify deterministically in code-only AST mode (no LLM API key required)
 * and stores output inside `.harness/graphify-out/` so it remains invisible to Git.
 */
export async function runGraphify(
  repoRoot: string,
  options: GraphifyRunOptions = {},
): Promise<GraphifyMeta> {
  const headCommit = await getHeadCommit(repoRoot);
  const graphAbsPath = path.join(repoRoot, GRAPHIFY_GRAPH_REL_PATH);

  if (options.skip) {
    const existingMeta = await readGraphifyMeta(repoRoot);
    if (await Bun.file(graphAbsPath).exists()) {
      if (existingMeta?.status === "ready") {
        return existingMeta;
      }
      const recovered: GraphifyMeta = {
        schemaVersion: 1,
        status: "ready",
        generatedAt: existingMeta?.generatedAt,
        headCommit: existingMeta?.headCommit ?? headCommit,
        graphPath: GRAPHIFY_GRAPH_REL_PATH,
      };
      await writeGraphifyMeta(repoRoot, recovered);
      return recovered;
    }
    const meta: GraphifyMeta = {
      schemaVersion: 1,
      status: "skipped",
      headCommit,
      message: "Skipped by --skip-graphify flag.",
    };
    await writeGraphifyMeta(repoRoot, meta);
    return meta;
  }

  const bin = options.binaryPath === undefined ? findGraphifyBinary() : options.binaryPath;
  if (!bin) {
    const meta: GraphifyMeta = {
      schemaVersion: 1,
      status: "missing_cli",
      headCommit,
      message: `Graphify CLI not found on PATH. Install Graphify and run \`GRAPHIFY_OUT=${GRAPHIFY_OUT_REL_DIR} graphify extract . --code-only\`.`,
    };
    await writeGraphifyMeta(repoRoot, meta);
    return meta;
  }

  const outAbsDir = path.join(repoRoot, GRAPHIFY_OUT_REL_DIR);
  await mkdir(outAbsDir, { recursive: true });

  // Use GRAPHIFY_OUT (Graphify's single source of truth for output + cache paths)
  // instead of `--out .harness`. `--out` leaks `<repo>/graphify-out/cache/stat-index.json`
  // on incremental runs because Graphify's detect_incremental() omits cache_root.
  const spawnGraphify = options.spawnFn ?? defaultSpawnGraphify;
  const { exitCode, stdout, stderr } = await spawnGraphify(
    [bin, "extract", repoRoot, "--code-only"],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        GRAPHIFY_OUT: GRAPHIFY_OUT_REL_DIR,
      },
    },
  );

  const graphExists = await Bun.file(graphAbsPath).exists();

  if (exitCode !== 0 || !graphExists) {
    const detail = (stderr || stdout || `exit code ${exitCode}`).trim().slice(0, 400);
    const meta: GraphifyMeta = {
      schemaVersion: 1,
      status: "failed",
      generatedAt: new Date().toISOString(),
      headCommit,
      message: `Graphify extraction failed: ${detail}`,
    };
    await writeGraphifyMeta(repoRoot, meta);
    return meta;
  }

  const meta: GraphifyMeta = {
    schemaVersion: 1,
    status: "ready",
    generatedAt: new Date().toISOString(),
    headCommit,
    graphPath: GRAPHIFY_GRAPH_REL_PATH,
  };
  await writeGraphifyMeta(repoRoot, meta);
  return meta;
}
