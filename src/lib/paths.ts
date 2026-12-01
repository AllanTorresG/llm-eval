import path from "node:path";

/**
 * Resolves the root directory of the llm-eval harness tool repository
 * regardless of the caller's current working directory.
 */
export function getHarnessToolRoot(): string {
  // This file lives at <toolRoot>/src/lib/paths.ts
  return path.resolve(import.meta.dir, "..", "..");
}

export async function getHarnessVersion(): Promise<string> {
  const pkgPath = path.join(getHarnessToolRoot(), "package.json");
  const pkg = (await Bun.file(pkgPath).json()) as { version?: string };
  return typeof pkg.version === "string" ? pkg.version : "0.0.0";
}

export function toPosixPath(relPath: string): string {
  return relPath.split(path.sep).join("/");
}
