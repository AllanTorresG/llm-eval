import { stat as fsStat, lstat, mkdir, readlink } from "node:fs/promises";
import path from "node:path";
import { toPosixPath } from "./paths.ts";
import {
  type HarnessManifest,
  MANIFEST_REL_PATH,
  type ManifestEntry,
  assertHarnessManifest,
} from "./types.ts";

export function sha256(data: string | Uint8Array): string {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(data);
  return hasher.digest("hex");
}

export async function hashFileOnDisk(absPath: string): Promise<string> {
  const bytes = await Bun.file(absPath).bytes();
  return sha256(bytes);
}

export async function readManifest(repoRoot: string): Promise<HarnessManifest | null> {
  const absPath = path.join(repoRoot, MANIFEST_REL_PATH);
  const file = Bun.file(absPath);
  if (!(await file.exists())) {
    return null;
  }
  const parsed: unknown = await file.json();
  return assertHarnessManifest(parsed);
}

export async function writeManifest(repoRoot: string, manifest: HarnessManifest): Promise<void> {
  const absPath = path.join(repoRoot, MANIFEST_REL_PATH);
  await mkdir(path.dirname(absPath), { recursive: true });
  const sortedEntries = [...manifest.entries].sort((a, b) => a.path.localeCompare(b.path));
  const normalized: HarnessManifest = {
    ...manifest,
    entries: sortedEntries,
  };
  await Bun.write(absPath, `${JSON.stringify(normalized, null, 2)}\n`);
}

export interface DriftReport {
  ok: boolean;
  missing: string[];
  drifted: string[];
  brokenSymlinks: string[];
}

export async function inspectManagedDrift(
  repoRoot: string,
  manifest: HarnessManifest,
): Promise<DriftReport> {
  const missing: string[] = [];
  const drifted: string[] = [];
  const brokenSymlinks: string[] = [];

  for (const entry of manifest.entries) {
    if (entry.ownership !== "managed") {
      continue;
    }
    const absPath = path.join(repoRoot, entry.path);
    const stat = await lstat(absPath).catch(() => null);
    if (!stat) {
      missing.push(entry.path);
      continue;
    }

    if (entry.kind === "symlink") {
      if (!stat.isSymbolicLink()) {
        drifted.push(`${entry.path} (expected symlink, found regular file)`);
        continue;
      }
      // Windows stores/returns symlink targets with native separators; the manifest
      // keeps portable POSIX targets, so normalize before comparing.
      const actualTarget = toPosixPath(await readlink(absPath));
      if (entry.target && actualTarget !== entry.target) {
        drifted.push(`${entry.path} (symlink target "${actualTarget}" !== "${entry.target}")`);
      }
      const resolvedTarget = path.resolve(path.dirname(absPath), actualTarget);
      // stat (not Bun.file) so directory targets, like skill folders, count as present
      if (!(await fsStat(resolvedTarget).catch(() => null))) {
        brokenSymlinks.push(`${entry.path} -> ${actualTarget}`);
      }
      continue;
    }

    if (stat.isSymbolicLink()) {
      drifted.push(`${entry.path} (expected file, found symlink)`);
      continue;
    }

    const actualHash = await hashFileOnDisk(absPath);
    if (actualHash !== entry.sha256) {
      drifted.push(entry.path);
    }
  }

  return {
    ok: missing.length === 0 && drifted.length === 0 && brokenSymlinks.length === 0,
    missing,
    drifted,
    brokenSymlinks,
  };
}

export function createFileEntry(
  relPath: string,
  ownership: ManifestEntry["ownership"],
  content: string | Uint8Array,
): ManifestEntry {
  return {
    path: relPath,
    ownership,
    kind: "file",
    sha256: sha256(content),
  };
}

export function createSymlinkEntry(
  relPath: string,
  ownership: ManifestEntry["ownership"],
  target: string,
): ManifestEntry {
  return {
    path: relPath,
    ownership,
    kind: "symlink",
    target,
    sha256: sha256(`symlink:${target}`),
  };
}
