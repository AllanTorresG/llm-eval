import path from "node:path";

/**
 * Resolves the root directory of the llm-eval harness tool repository
 * regardless of the caller's current working directory.
 */
export function getHarnessToolRoot(): string {
  // This file lives at <toolRoot>/src/lib/paths.ts
  return path.resolve(import.meta.dir, "..", "..");
}

/**
 * Resolves the current harness version from the tool repository's git history:
 * with tags `vX.Y.Z[-N-g<sha>]` (git describe), without tags the short SHA,
 * and a `-dirty` suffix while the working tree has uncommitted changes.
 * Projects stamp this into `.harness/MANIFEST.json`, so `harness doctor` can
 * detect projects left on an older harness version without any manual bump
 * discipline. Falls back to the package.json version outside of Git.
 */
export async function getHarnessVersion(): Promise<string> {
  const root = getHarnessToolRoot();
  try {
    const proc = Bun.spawn(["git", "describe", "--tags", "--always", "--dirty"], {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
    });
    const out = (await new Response(proc.stdout).text()).trim();
    const exitCode = await proc.exited;
    if (exitCode === 0 && out !== "") {
      return out;
    }
  } catch {
    // Fall through to the package.json version (e.g. non-git distribution).
  }
  const pkgPath = path.join(root, "package.json");
  const pkg = (await Bun.file(pkgPath).json()) as { version?: string };
  return typeof pkg.version === "string" ? pkg.version : "0.0.0";
}

export function toPosixPath(relPath: string): string {
  return relPath.split(path.sep).join("/");
}
