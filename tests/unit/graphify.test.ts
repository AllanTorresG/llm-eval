import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runGit } from "../../src/lib/git.ts";
import { readGraphifyMeta, runGraphify, writeGraphifyMeta } from "../../src/lib/graphify.ts";
import { GRAPHIFY_GRAPH_REL_PATH, GRAPHIFY_OUT_REL_DIR } from "../../src/lib/types.ts";

describe("graphify metadata handling", () => {
  test("preserves existing ready metadata when --skip-graphify is used and graph.json exists", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "harness-graphify-skip-"));
    try {
      await runGit(tmp, ["init"]);
      await runGit(tmp, ["config", "user.email", "test@example.com"]);
      await runGit(tmp, ["config", "user.name", "Test"]);
      await Bun.write(path.join(tmp, "README.md"), "# test\n");
      await runGit(tmp, ["add", "."]);
      await runGit(tmp, ["commit", "-m", "init"]);

      const graphAbs = path.join(tmp, GRAPHIFY_GRAPH_REL_PATH);
      await mkdir(path.dirname(graphAbs), { recursive: true });
      await Bun.write(graphAbs, '{"nodes":[],"links":[]}\n');

      await writeGraphifyMeta(tmp, {
        schemaVersion: 1,
        status: "ready",
        generatedAt: "2026-12-01T00:00:00.000Z",
        headCommit: "abc1234",
        graphPath: GRAPHIFY_GRAPH_REL_PATH,
      });

      const meta = await runGraphify(tmp, { skip: true });
      expect(meta.status).toBe("ready");
      expect(meta.headCommit).toBe("abc1234");
      expect(meta.graphPath).toBe(GRAPHIFY_GRAPH_REL_PATH);

      const persisted = await readGraphifyMeta(tmp);
      expect(persisted?.status).toBe("ready");
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  test("passes GRAPHIFY_OUT=.harness/graphify-out and omits --out so Graphify stays inside .harness/", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "harness-graphify-env-"));
    try {
      await runGit(tmp, ["init"]);
      const fakeBin = path.join(tmp, ".harness", "fake-graphify.sh");
      const recordedArgs = path.join(tmp, ".harness", "recorded-args.txt");
      const recordedEnv = path.join(tmp, ".harness", "recorded-env.txt");
      await mkdir(path.dirname(fakeBin), { recursive: true });
      await Bun.write(
        fakeBin,
        [
          "#!/bin/sh",
          `printf '%s\\n' "$@" > "${recordedArgs}"`,
          `printf '%s' "$GRAPHIFY_OUT" > "${recordedEnv}"`,
          'mkdir -p "$2/$GRAPHIFY_OUT/cache"',
          'echo "{}" > "$2/$GRAPHIFY_OUT/cache/stat-index.json"',
          'echo \'{"nodes":[],"links":[]}\' > "$2/$GRAPHIFY_OUT/graph.json"',
          "",
        ].join("\n"),
      );
      await Bun.spawn(["chmod", "+x", fakeBin]).exited;

      const meta = await runGraphify(tmp, { binaryPath: fakeBin });
      expect(meta.status).toBe("ready");
      expect(await Bun.file(recordedEnv).text()).toBe(GRAPHIFY_OUT_REL_DIR);
      const args = (await Bun.file(recordedArgs).text()).trim().split("\n");
      expect(args).toEqual(["extract", tmp, "--code-only"]);
      expect(await Bun.file(path.join(tmp, GRAPHIFY_GRAPH_REL_PATH)).exists()).toBe(true);
      expect(
        await Bun.file(path.join(tmp, "graphify-out", "cache", "stat-index.json")).exists(),
      ).toBe(false);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  test("records skipped when --skip-graphify is used and no graph.json exists yet", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "harness-graphify-empty-"));
    try {
      await runGit(tmp, ["init"]);
      const meta = await runGraphify(tmp, { skip: true });
      expect(meta.status).toBe("skipped");
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
