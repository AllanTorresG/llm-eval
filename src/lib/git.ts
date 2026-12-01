import { mkdir } from "node:fs/promises";
import path from "node:path";
import { EXCLUDE_MARKER_END, EXCLUDE_MARKER_START } from "./types.ts";

export interface GitCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export async function runGit(cwd: string, args: string[]): Promise<GitCommandResult> {
  const proc = Bun.spawn(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return {
    exitCode,
    stdout: stdout.trimEnd(),
    stderr: stderr.trimEnd(),
  };
}

export async function resolveGitRoot(targetDir: string): Promise<string> {
  const absTarget = path.resolve(targetDir);
  const res = await runGit(absTarget, ["rev-parse", "--show-toplevel"]);
  if (res.exitCode !== 0 || !res.stdout) {
    throw new Error(`Not a Git repository: ${absTarget}${res.stderr ? ` (${res.stderr})` : ""}`);
  }
  return path.resolve(res.stdout);
}

/**
 * Uses `git rev-parse --git-path info/exclude` so standard repositories and
 * `git worktree` checkouts (where `.git` is a file) are both handled accurately.
 */
export async function resolveExcludePath(repoRoot: string): Promise<string> {
  const res = await runGit(repoRoot, ["rev-parse", "--git-path", "info/exclude"]);
  if (res.exitCode !== 0 || !res.stdout) {
    throw new Error(`Failed to resolve git info/exclude path in ${repoRoot}: ${res.stderr}`);
  }
  return path.resolve(repoRoot, res.stdout);
}

export async function getHeadCommit(repoRoot: string): Promise<string | undefined> {
  const res = await runGit(repoRoot, ["rev-parse", "--short", "HEAD"]);
  if (res.exitCode !== 0 || !res.stdout) {
    return undefined;
  }
  return res.stdout;
}

export async function isTracked(repoRoot: string, relPath: string): Promise<boolean> {
  const clean = relPath.replace(/\/+$/, "");
  const res = await runGit(repoRoot, ["ls-files", "--error-unmatch", "--", clean]);
  return res.exitCode === 0;
}

export async function isIgnored(repoRoot: string, relPath: string): Promise<boolean> {
  const res = await runGit(repoRoot, ["check-ignore", "-q", "--", relPath]);
  return res.exitCode === 0;
}

export async function getGitStatusPorcelain(repoRoot: string): Promise<string[]> {
  const res = await runGit(repoRoot, ["status", "--porcelain=v1", "--untracked-files=all"]);
  if (res.exitCode !== 0) {
    throw new Error(`git status failed in ${repoRoot}: ${res.stderr}`);
  }
  if (!res.stdout) {
    return [];
  }
  return res.stdout.split("\n").filter((line) => line.length > 0);
}

export function buildExcludeBlock(entries: readonly string[]): string {
  const normalized = entries.map((e) => (e.startsWith("/") ? e : `/${e}`));
  return [EXCLUDE_MARKER_START, ...normalized, EXCLUDE_MARKER_END].join("\n");
}

/**
 * Pure transformation for idempotently inserting or replacing the managed exclude block.
 */
export function applyExcludeBlock(existingContent: string, entries: readonly string[]): string {
  const block = buildExcludeBlock(entries);
  const startIdx = existingContent.indexOf(EXCLUDE_MARKER_START);
  const endIdx = existingContent.indexOf(EXCLUDE_MARKER_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existingContent.slice(0, startIdx);
    const after = existingContent.slice(endIdx + EXCLUDE_MARKER_END.length);
    const combined = `${before}${block}${after}`;
    return combined.endsWith("\n") ? combined : `${combined}\n`;
  }

  const trimmed = existingContent.trimEnd();
  if (trimmed.length === 0) {
    return `${block}\n`;
  }
  return `${trimmed}\n\n${block}\n`;
}

export function stripExcludeBlock(existingContent: string): { content: string; removed: boolean } {
  const startIdx = existingContent.indexOf(EXCLUDE_MARKER_START);
  const endIdx = existingContent.indexOf(EXCLUDE_MARKER_END);

  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return { content: existingContent, removed: false };
  }

  const before = existingContent.slice(0, startIdx).replace(/\n+$/, "");
  const after = existingContent
    .slice(endIdx + EXCLUDE_MARKER_END.length)
    .replace(/^\n+/, "")
    .replace(/\n+$/, "");

  if (before.length === 0 && after.length === 0) {
    return { content: "", removed: true };
  }
  if (before.length === 0) {
    return { content: `${after}\n`, removed: true };
  }
  if (after.length === 0) {
    return { content: `${before}\n`, removed: true };
  }
  return { content: `${before}\n\n${after}\n`, removed: true };
}

export async function upsertExcludeBlock(
  excludePath: string,
  entries: readonly string[],
): Promise<void> {
  await mkdir(path.dirname(excludePath), { recursive: true });
  const file = Bun.file(excludePath);
  const existing = (await file.exists()) ? await file.text() : "";
  const updated = applyExcludeBlock(existing, entries);
  await Bun.write(excludePath, updated);
}

export async function removeExcludeBlock(excludePath: string): Promise<boolean> {
  const file = Bun.file(excludePath);
  if (!(await file.exists())) {
    return false;
  }
  const existing = await file.text();
  const { content, removed } = stripExcludeBlock(existing);
  if (removed) {
    await Bun.write(excludePath, content);
  }
  return removed;
}
