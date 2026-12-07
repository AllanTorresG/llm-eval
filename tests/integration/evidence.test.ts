import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runDoctor } from "../../src/commands/doctor.ts";
import { runInstall } from "../../src/commands/install.ts";
import {
  captureEvidence,
  extractAcIds,
  hasVisualAttachments,
  isVisualEvidencePath,
  markEvidenceDisplayed,
  scanEvidenceLinks,
} from "../../src/lib/evidence.ts";
import { resolveGitRoot } from "../../src/lib/git.ts";
import { runGit } from "../../src/lib/git.ts";

async function createTempGitRepo(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  await runGit(dir, ["init"]);
  await runGit(dir, ["config", "user.email", "test@example.com"]);
  await runGit(dir, ["config", "user.name", "Harness Test"]);
  await Bun.write(path.join(dir, "README.md"), "# Temp Repo\n");
  await runGit(dir, ["add", "."]);
  await runGit(dir, ["commit", "-m", "initial commit"]);
  return dir;
}

async function writeFeatureFile(repo: string, slug: string, content: string): Promise<void> {
  await Bun.write(path.join(repo, ".harness", "features", `${slug}.md`), content);
}

describe("evidence capture and coupling", () => {
  test("extractAcIds finds stable criterion ids", () => {
    expect(extractAcIds("- [ ] AC-1: first\n- [ ] AC-12: twelve\n- AC-1 again")).toEqual([
      "AC-1",
      "AC-12",
    ]);
    expect(extractAcIds("no criteria here")).toEqual([]);
  });

  test("capture records command output, exit code, and manifest", async () => {
    const repo = await createTempGitRepo("harness-evidence-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(
        repo,
        "time-off",
        "# Time Off\n\n- [ ] AC-1: approve works\n- [ ] AC-2: double approve is 409\n",
      );
      const repoRoot = await resolveGitRoot(repo);

      const ok = await captureEvidence({
        repoRoot,
        slug: "time-off",
        acId: "AC-1",
        command: "echo approved",
      });
      expect(ok.ok).toBe(true);
      expect(ok.entry.exitCode).toBe(0);
      expect(await Bun.file(path.join(repo, ok.entry.logPath)).exists()).toBe(true);

      const bad = await captureEvidence({
        repoRoot,
        slug: "time-off",
        acId: "AC-2",
        command: "exit 3",
      });
      expect(bad.ok).toBe(false);
      expect(bad.entry.exitCode).toBe(3);

      // Manifest holds both entries with checksums
      const manifestRaw = await Bun.file(
        path.join(repo, ".harness/evidence/time-off/manifest.json"),
      ).json();
      expect(manifestRaw.entries).toHaveLength(2);
      expect(manifestRaw.entries.map((e: { acId: string }) => e.acId).sort()).toEqual([
        "AC-1",
        "AC-2",
      ]);

      // Re-capturing the same AC replaces its entry (no duplicates)
      await captureEvidence({ repoRoot, slug: "time-off", acId: "AC-1", command: "echo again" });
      const manifest2 = await Bun.file(
        path.join(repo, ".harness/evidence/time-off/manifest.json"),
      ).json();
      expect(manifest2.entries).toHaveLength(2);
      expect(manifest2.entries.find((e: { acId: string }) => e.acId === "AC-1").command).toBe(
        "echo again",
      );
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("capture rejects unknown slugs and malformed AC ids", async () => {
    const repo = await createTempGitRepo("harness-evidence-bad-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      const repoRoot = await resolveGitRoot(repo);

      expect(
        captureEvidence({ repoRoot, slug: "ghost", acId: "AC-1", command: "echo x" }),
      ).rejects.toThrow(/Missing \.harness\/features\/ghost\.md/);

      await writeFeatureFile(repo, "time-off", "# Time Off\n");
      expect(
        captureEvidence({ repoRoot, slug: "time-off", acId: "criteria-1", command: "echo x" }),
      ).rejects.toThrow(/AC-<n>/);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("attachments are copied into the evidence folder", async () => {
    const repo = await createTempGitRepo("harness-evidence-attach-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(repo, "ui-flow", "# UI\n\n- [ ] AC-1: screenshot proof\n");
      const repoRoot = await resolveGitRoot(repo);
      await Bun.write(path.join(repo, "shot.png"), "fake-png");

      const result = await captureEvidence({
        repoRoot,
        slug: "ui-flow",
        acId: "AC-1",
        command: "echo visual",
        attachments: ["shot.png"],
      });
      const attachmentPath = result.entry.attachments[0]?.path;
      expect(attachmentPath).toBeDefined();
      expect(await Bun.file(path.join(repo, attachmentPath ?? "")).exists()).toBe(true);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("doctor fails on phantom evidence links and warns on uncoupled ACs", async () => {
    const repo = await createTempGitRepo("harness-doctor-evidence-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });

      // Feature file references an artifact that was never captured (phantom)
      await writeFeatureFile(
        repo,
        "time-off",
        [
          "# Time Off\n",
          "- [ ] AC-1: approve works\n",
          "- [ ] AC-2: reject works\n",
          "**Evidence:** `.harness/evidence/time-off/2026-12-05-after-reject.png`\n",
        ].join("\n"),
      );

      const phantom = await runDoctor(repo);
      const linksCheck = phantom.checks.find((c) => c.id === "evidence.links");
      expect(linksCheck?.status).toBe("fail");
      expect(linksCheck?.detail).toContain("2026-12-05-after-reject.png");
      expect(phantom.ok).toBe(false);

      // Fix the phantom link, capture only AC-1 -> coupling warns about AC-2
      await writeFeatureFile(
        repo,
        "time-off",
        [
          "# Time Off\n",
          "- [ ] AC-1: approve works\n",
          "- [ ] AC-2: reject works\n",
          "**Evidence:** see manifest\n",
        ].join("\n"),
      );
      const repoRoot = await resolveGitRoot(repo);
      await captureEvidence({ repoRoot, slug: "time-off", acId: "AC-1", command: "echo ok" });

      const partial = await runDoctor(repo);
      const coupling = partial.checks.find((c) => c.id === "evidence.coupling");
      expect(coupling?.status).toBe("warn");
      expect(coupling?.detail).toContain("AC-2 has no captured evidence");
      expect(partial.checks.find((c) => c.id === "evidence.links")?.status).toBe("ok");

      // Capture AC-2 as well -> coupling ok
      await captureEvidence({ repoRoot, slug: "time-off", acId: "AC-2", command: "echo ok" });
      const complete = await runDoctor(repo);
      expect(complete.checks.find((c) => c.id === "evidence.coupling")?.status).toBe("ok");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("visual evidence requires a display receipt; doctor gates on it", async () => {
    const repo = await createTempGitRepo("harness-display-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(repo, "ui-flow", "# UI\n\n- [ ] AC-1: screenshot proof\n");
      const repoRoot = await resolveGitRoot(repo);
      await Bun.write(path.join(repo, "shot.png"), "fake-png");

      // Classifiers
      expect(isVisualEvidencePath(".harness/evidence/ui-flow/shot.png")).toBe(true);
      expect(isVisualEvidencePath(".harness/evidence/ui-flow/clip.webm")).toBe(true);
      expect(isVisualEvidencePath(".harness/evidence/ui-flow/AC-1.log")).toBe(false);

      const captured = await captureEvidence({
        repoRoot,
        slug: "ui-flow",
        acId: "AC-1",
        command: "echo visual",
        attachments: ["shot.png"],
      });
      expect(hasVisualAttachments(captured.entry)).toBe(true);
      expect(captured.entry.displayedAt).toBeUndefined();

      // Doctor fails: captured but never shown
      const before = await runDoctor(repo);
      const displayCheck = before.checks.find((c) => c.id === "evidence.display");
      expect(displayCheck?.status).toBe("fail");
      expect(displayCheck?.detail).toContain("ui-flow/AC-1");
      expect(displayCheck?.detail).toContain("harness evidence display");
      expect(before.ok).toBe(false);

      // Non-visual entries need no receipt: markEvidenceDisplayed refuses them
      expect(markEvidenceDisplayed({ repoRoot, slug: "ui-flow", acId: "AC-9" })).rejects.toThrow(
        /No captured evidence/,
      );

      // Display receipt -> doctor passes the display gate again
      const displayed = await markEvidenceDisplayed({ repoRoot, slug: "ui-flow", acId: "ac-1" });
      expect(displayed.entry.displayedAt).toBeDefined();
      const after = await runDoctor(repo);
      const fixedCheck = after.checks.find((c) => c.id === "evidence.display");
      expect(fixedCheck?.status).toBe("ok");

      // Re-capturing replaces the entry and clears the receipt
      await captureEvidence({
        repoRoot,
        slug: "ui-flow",
        acId: "AC-1",
        command: "echo visual-2",
        attachments: ["shot.png"],
      });
      const recaptured = await runDoctor(repo);
      expect(recaptured.checks.find((c) => c.id === "evidence.display")?.status).toBe("fail");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("scanEvidenceLinks resolves relative and repo-relative references", async () => {
    const repo = await createTempGitRepo("harness-scan-evidence-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      const featureDir = path.join(repo, ".harness", "features");
      await Bun.write(
        path.join(featureDir, "time-off.md"),
        "# Time Off\n\n- ok: `../../evidence/time-off/AC-1.log`\n- phantom: `.harness/evidence/time-off/gone.png`\n",
      );
      await Bun.write(path.join(repo, ".harness", "evidence", "time-off", "AC-1.log"), "x");

      const scan = await scanEvidenceLinks(repo, featureDir);
      expect(scan.referenced).toHaveLength(2);
      expect(scan.missing.map((m) => m.ref)).toEqual([".harness/evidence/time-off/gone.png"]);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});
