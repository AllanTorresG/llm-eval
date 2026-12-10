import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runDoctor } from "../../src/commands/doctor.ts";
import { runInstall } from "../../src/commands/install.ts";
import {
  blockEvidence,
  captureEvidence,
  extractAcDeclarations,
  extractAcIds,
  formatVisualEvidenceEmbed,
  hasVisualAttachments,
  isImageEvidencePath,
  isVisualEvidencePath,
  markEvidenceDisplayed,
  scanEvidenceLinks,
} from "../../src/lib/evidence.ts";
import { evaluateEvidenceGate } from "../../src/lib/gate.ts";
import { resolveGitRoot, runGit } from "../../src/lib/git.ts";
import { getHarnessToolRoot } from "../../src/lib/paths.ts";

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

  test("QA defect evidence (D-<n>) is coupled to a QA session doc and requires a display receipt", async () => {
    const repo = await createTempGitRepo("harness-qa-defect-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      const repoRoot = await resolveGitRoot(repo);
      await Bun.write(path.join(repo, "bug.png"), "fake-png");

      // Defect capture without a QA session doc is rejected.
      await expect(
        captureEvidence({ repoRoot, slug: "qa-2026-12-09", acId: "D-1", command: "echo x" }),
      ).rejects.toThrow(/\.harness\/qa/);

      // Unknown id shapes are rejected with a clear message.
      await expect(
        captureEvidence({ repoRoot, slug: "qa-2026-12-09", acId: "X-1", command: "echo x" }),
      ).rejects.toThrow(/Invalid evidence id/);

      await Bun.write(
        path.join(repo, ".harness", "qa", "qa-2026-12-09.md"),
        "# QA sweep\n\n- D-1: login button overflows on mobile\n",
      );
      const captured = await captureEvidence({
        repoRoot,
        slug: "qa-2026-12-09",
        acId: "d-1",
        command: "echo repro",
        attachments: ["bug.png"],
      });
      expect(captured.ok).toBe(true);
      expect(captured.entry.acId).toBe("D-1");
      expect(captured.entry.logPath).toBe(".harness/evidence/qa-2026-12-09/D-1.log");
      expect(hasVisualAttachments(captured.entry)).toBe(true);

      // Visual defect evidence still follows "show, don't file".
      const before = await runDoctor(repo);
      expect(before.checks.find((c) => c.id === "evidence.display")?.status).toBe("fail");
      await markEvidenceDisplayed({ repoRoot, slug: "qa-2026-12-09", acId: "D-1" });
      const after = await runDoctor(repo);
      expect(after.checks.find((c) => c.id === "evidence.display")?.status).toBe("ok");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("evidence block records an explicit gap with reason; doctor keeps it visible", async () => {
    const repo = await createTempGitRepo("harness-evidence-block-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(
        repo,
        "time-off",
        "# Time Off\n\n- [ ] AC-1: approve works\n- [ ] AC-2: reject is blocked upstream\n",
      );
      const repoRoot = await resolveGitRoot(repo);

      // Empty reason is rejected
      await expect(
        blockEvidence({ repoRoot, slug: "time-off", acId: "AC-2", reason: "  " }),
      ).rejects.toThrow(/block reason is required/);

      const blocked = await blockEvidence({
        repoRoot,
        slug: "time-off",
        acId: "AC-2",
        reason: "staging DB unreachable from dev machine",
      });
      expect(blocked.entry.status).toBe("blocked");
      expect(blocked.entry.blockReason).toContain("staging DB unreachable");
      expect(await Bun.file(path.join(repo, blocked.entry.logPath)).exists()).toBe(true);

      await captureEvidence({ repoRoot, slug: "time-off", acId: "AC-1", command: "echo ok" });

      // Doctor: coupling stays ok (blocked satisfies coverage) but the reason is surfaced
      const result = await runDoctor(repo);
      const coupling = result.checks.find((c) => c.id === "evidence.coupling");
      expect(coupling?.status).toBe("ok");
      expect(coupling?.detail).toContain("blocked");
      expect(coupling?.detail).toContain("staging DB unreachable");

      // Capture real evidence later replaces the blocked entry
      await captureEvidence({ repoRoot, slug: "time-off", acId: "AC-2", command: "echo ok" });
      const after = await runDoctor(repo);
      const fixed = after.checks.find((c) => c.id === "evidence.coupling");
      expect(fixed?.status).toBe("ok");
      expect(fixed?.detail).not.toContain("blocked");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("strict doctor escalates evidence gaps and undeclared ACs to failures", async () => {
    const repo = await createTempGitRepo("harness-doctor-strict-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(
        repo,
        "time-off",
        "# Time Off\n\n- [ ] AC-1: approve works\n- [ ] AC-2: reject works\n",
      );
      await writeFeatureFile(repo, "no-acs", "# No ACs\n\nJust prose.\n");

      // Default: gaps warn, doctor may still be ok
      const loose = await runDoctor(repo);
      expect(loose.checks.find((c) => c.id === "evidence.coupling")?.status).toBe("warn");
      expect(loose.checks.find((c) => c.id === "evidence.ac_declaration")?.status).toBe("warn");

      // Strict: both become failures and doctor is not ok
      const strict = await runDoctor(repo, { strict: true });
      expect(strict.checks.find((c) => c.id === "evidence.coupling")?.status).toBe("fail");
      expect(strict.checks.find((c) => c.id === "evidence.ac_declaration")?.status).toBe("fail");
      expect(strict.ok).toBe(false);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("evidence gate blocks completion claims without evidence and passes with captures or blocks", async () => {
    const repo = await createTempGitRepo("harness-tracker-gate-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(
        repo,
        "time-off",
        "# Time Off\n\n- [ ] AC-1: approve works\n- [ ] AC-2: reject works\n",
      );
      const repoRoot = await resolveGitRoot(repo);

      // No evidence yet -> gate fails
      const empty = await evaluateEvidenceGate(repoRoot, "time-off");
      expect(empty.ok).toBe(false);
      expect(empty.rows.every((r) => r.state === "missing")).toBe(true);

      // Unknown slug -> throws
      await expect(evaluateEvidenceGate(repoRoot, "ghost")).rejects.toThrow(
        /Missing \.harness\/features\/ghost\.md/,
      );

      // Failing command does not satisfy the gate
      await captureEvidence({ repoRoot, slug: "time-off", acId: "AC-1", command: "exit 7" });
      const failing = await evaluateEvidenceGate(repoRoot, "time-off");
      expect(failing.rows.find((r) => r.acId === "AC-1")?.state).toBe("failed");
      expect(failing.ok).toBe(false);

      // Passing capture + explicit block -> gate passes, blocked row visible
      await captureEvidence({ repoRoot, slug: "time-off", acId: "AC-1", command: "echo ok" });
      await blockEvidence({
        repoRoot,
        slug: "time-off",
        acId: "AC-2",
        reason: "reject endpoint down",
      });
      const satisfied = await evaluateEvidenceGate(repoRoot, "time-off");
      expect(satisfied.ok).toBe(true);
      expect(satisfied.rows.find((r) => r.acId === "AC-2")?.state).toBe("blocked");

      // Stale evidence (HEAD moved after capture) fails the gate.
      // NB: write to a tracked file — .harness/ is git-excluded by the harness.
      await Bun.write(path.join(repo, "README.md"), "# Temp Repo\n\nchanged\n");
      await runGit(repo, ["add", "README.md"]);
      await runGit(repo, ["commit", "-m", "move HEAD"]);
      const stale = await evaluateEvidenceGate(repoRoot, "time-off");
      expect(stale.rows.find((r) => r.acId === "AC-1")?.state).toBe("stale");
      expect(stale.ok).toBe(false);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("evidence gate requires visual evidence to be displayed in-session", async () => {
    const repo = await createTempGitRepo("harness-gate-display-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(repo, "ui-flow", "# UI\n\n- [ ] AC-1: screenshot proof\n");
      const repoRoot = await resolveGitRoot(repo);
      await Bun.write(path.join(repo, "shot.png"), "fake-png");
      await captureEvidence({
        repoRoot,
        slug: "ui-flow",
        acId: "AC-1",
        command: "echo visual",
        attachments: ["shot.png"],
      });

      const before = await evaluateEvidenceGate(repoRoot, "ui-flow");
      expect(before.rows[0]?.state).toBe("undisplayed");
      expect(before.ok).toBe(false);

      await markEvidenceDisplayed({ repoRoot, slug: "ui-flow", acId: "AC-1" });
      const after = await evaluateEvidenceGate(repoRoot, "ui-flow");
      expect(after.ok).toBe(true);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("evidence gate refuses features with no declared acceptance criteria", async () => {
    const repo = await createTempGitRepo("harness-gate-noac-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(repo, "no-acs", "# No ACs\n\nJust prose.\n");
      const repoRoot = await resolveGitRoot(repo);

      const gate = await evaluateEvidenceGate(repoRoot, "no-acs");
      expect(gate.ok).toBe(false);
      expect(gate.rows[0]?.detail).toContain("no AC-<n>");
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

describe("evidence type coupling ([exec]/[ui]/[both])", () => {
  test("extractAcDeclarations parses ids with optional type markers", () => {
    const decls = extractAcDeclarations(
      [
        "- [ ] AC-1 `[exec]`: approve works",
        "- [ ] AC-2 [ui]: screenshot proof",
        "- [ ] AC-3 [BOTH]: both proofs",
        "- [ ] AC-4: undeclared",
        "see AC-1 again without marker",
      ].join("\n"),
    );
    expect(decls).toEqual([
      { id: "AC-1", evidence: "exec" },
      { id: "AC-2", evidence: "ui" },
      { id: "AC-3", evidence: "both" },
      { id: "AC-4", evidence: null },
    ]);
    expect(extractAcDeclarations("no criteria here")).toEqual([]);
  });

  test("capture rejects executable-only evidence for [ui] ACs and records --script", async () => {
    const repo = await createTempGitRepo("harness-type-coupling-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(
        repo,
        "billing",
        "# Billing\n\n- [ ] AC-1 [exec]: invoice total\n- [ ] AC-2 [ui]: checkout screen shows totals\n",
      );
      const repoRoot = await resolveGitRoot(repo);

      // The v0.2.0 incident: mocked/executable-only capture for a UI AC is rejected.
      await expect(
        captureEvidence({ repoRoot, slug: "billing", acId: "AC-2", command: "echo mocked" }),
      ).rejects.toThrow(/visual evidence is required/);

      // Executable ACs still capture normally (backward compatible).
      const exec = await captureEvidence({
        repoRoot,
        slug: "billing",
        acId: "AC-1",
        command: "echo ok",
      });
      expect(exec.ok).toBe(true);

      // Visual capture with attachment + verification script works.
      await Bun.write(path.join(repo, "shot.png"), "fake-png");
      await Bun.write(path.join(repo, "verify.sh"), "#!/bin/sh\necho verify\n");
      const visual = await captureEvidence({
        repoRoot,
        slug: "billing",
        acId: "AC-2",
        command: "sh verify.sh",
        attachments: ["shot.png"],
        script: "verify.sh",
      });
      expect(visual.ok).toBe(true);
      expect(visual.entry.scriptPath).toContain(".harness/evidence/billing/AC-2.script.sh");
      expect(visual.entry.scriptSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(await Bun.file(path.join(repo, visual.entry.scriptPath ?? "")).exists()).toBe(true);

      // Missing script file is rejected.
      await expect(
        captureEvidence({
          repoRoot,
          slug: "billing",
          acId: "AC-2",
          command: "sh verify.sh",
          attachments: ["shot.png"],
          script: "ghost.sh",
        }),
      ).rejects.toThrow(/Verification script not found/);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("gate fails wrong-type when a [ui] AC carries executable-only evidence", async () => {
    const repo = await createTempGitRepo("harness-gate-type-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      const repoRoot = await resolveGitRoot(repo);

      // Capture while declared [exec], then tighten the declaration to [ui].
      await writeFeatureFile(repo, "billing", "# Billing\n\n- [ ] AC-1 [exec]: totals\n");
      await captureEvidence({ repoRoot, slug: "billing", acId: "AC-1", command: "echo ok" });
      await writeFeatureFile(repo, "billing", "# Billing\n\n- [ ] AC-1 [ui]: totals\n");

      const gate = await evaluateEvidenceGate(repoRoot, "billing");
      expect(gate.rows[0]?.state).toBe("wrong-type");
      expect(gate.rows[0]?.declaredType).toBe("ui");
      expect(gate.ok).toBe(false);

      // Fixing it: real visual capture + display receipt passes the gate.
      await Bun.write(path.join(repo, "shot.png"), "fake-png");
      await captureEvidence({
        repoRoot,
        slug: "billing",
        acId: "AC-1",
        command: "echo ok",
        attachments: ["shot.png"],
      });
      const undisplayed = await evaluateEvidenceGate(repoRoot, "billing");
      expect(undisplayed.rows[0]?.state).toBe("undisplayed");
      await markEvidenceDisplayed({ repoRoot, slug: "billing", acId: "AC-1" });
      const fixed = await evaluateEvidenceGate(repoRoot, "billing");
      expect(fixed.ok).toBe(true);
      expect(fixed.rows[0]?.state).toBe("captured");
      expect(fixed.rows[0]?.detail).toContain("visual displayed");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("doctor fails declared-type mismatches, warns on undeclared types, renders the matrix", async () => {
    const repo = await createTempGitRepo("harness-doctor-type-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      const repoRoot = await resolveGitRoot(repo);

      // Create a mismatch: captured while [exec], declaration tightened to [ui].
      await writeFeatureFile(repo, "billing", "# Billing\n\n- [ ] AC-1 [exec]: totals\n");
      await captureEvidence({ repoRoot, slug: "billing", acId: "AC-1", command: "echo mocked" });
      await writeFeatureFile(repo, "billing", "# Billing\n\n- [ ] AC-1 [ui]: totals\n");

      const mismatch = await runDoctor(repo);
      const typeCheck = mismatch.checks.find((c) => c.id === "evidence.type_coupling");
      expect(typeCheck?.status).toBe("fail");
      expect(typeCheck?.detail).toContain("billing/AC-1");
      expect(mismatch.ok).toBe(false);

      const matrix = mismatch.checks.find((c) => c.id === "evidence.matrix");
      expect(matrix?.status).toBe("ok");
      expect(matrix?.detail).toContain("billing/AC-1 [ui]");
      expect(matrix?.detail).toContain("executable");

      // Undeclared type = declaration debt: warn by default, fail under --strict.
      await writeFeatureFile(repo, "billing", "# Billing\n\n- [ ] AC-1: totals\n");
      const loose = await runDoctor(repo);
      expect(loose.checks.find((c) => c.id === "evidence.type_coupling")?.status).toBe("warn");
      const strict = await runDoctor(repo, { strict: true });
      expect(strict.checks.find((c) => c.id === "evidence.type_coupling")?.status).toBe("fail");

      // Declared [ui] + visual capture + receipt: everything ok.
      await Bun.write(path.join(repo, "shot.png"), "fake-png");
      await writeFeatureFile(repo, "billing", "# Billing\n\n- [ ] AC-1 [ui]: totals\n");
      await captureEvidence({
        repoRoot,
        slug: "billing",
        acId: "AC-1",
        command: "echo ok",
        attachments: ["shot.png"],
      });
      await markEvidenceDisplayed({ repoRoot, slug: "billing", acId: "AC-1" });
      const clean = await runDoctor(repo);
      expect(clean.checks.find((c) => c.id === "evidence.type_coupling")?.status).toBe("ok");
      const cleanMatrix = clean.checks.find((c) => c.id === "evidence.matrix");
      expect(cleanMatrix?.detail).toContain("billing/AC-1 [ui]");
      expect(cleanMatrix?.detail).toContain("visual, displayed");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("QA passing checks (Q-<n>) require captured, displayed evidence even with no defects", async () => {
    const repo = await createTempGitRepo("harness-qa-checks-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      const repoRoot = await resolveGitRoot(repo);
      await Bun.write(
        path.join(repo, ".harness", "qa", "qa-run.md"),
        "# QA run\n\n- Q-1 [ui]: board loads\n- Q-2 [exec]: API health\n",
      );
      await Bun.write(path.join(repo, "ok.png"), "fake-png");

      // Q-1 is [ui]: executable-only capture is rejected.
      await expect(
        captureEvidence({ repoRoot, slug: "qa-run", acId: "Q-1", command: "echo ok" }),
      ).rejects.toThrow(/visual evidence is required/);

      // Nothing captured yet -> coverage fails (a clean sweep still needs evidence).
      const missing = await runDoctor(repo);
      const missingCheck = missing.checks.find((c) => c.id === "evidence.qa_coverage");
      expect(missingCheck?.status).toBe("fail");
      expect(missingCheck?.detail).toContain("Q-1");

      await captureEvidence({ repoRoot, slug: "qa-run", acId: "Q-2", command: "echo health" });
      await captureEvidence({
        repoRoot,
        slug: "qa-run",
        acId: "Q-1",
        command: "echo ok",
        attachments: ["ok.png"],
      });

      // Visual Q evidence must be shown inline (receipt) too.
      const undisplayed = await runDoctor(repo);
      const undisplayedCheck = undisplayed.checks.find((c) => c.id === "evidence.qa_coverage");
      expect(undisplayedCheck?.status).toBe("fail");
      expect(undisplayedCheck?.detail).toContain("never shown inline");

      await markEvidenceDisplayed({ repoRoot, slug: "qa-run", acId: "Q-1" });
      const clean = await runDoctor(repo);
      expect(clean.checks.find((c) => c.id === "evidence.qa_coverage")?.status).toBe("ok");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("screenshots attached to an [exec] AC still require an inline display receipt", async () => {
    const repo = await createTempGitRepo("harness-exec-visual-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(repo, "products", "# Products\n\n- [ ] AC-1 [exec]: create product\n");
      const repoRoot = await resolveGitRoot(repo);
      await Bun.write(path.join(repo, "shot.png"), "fake-png");

      const captured = await captureEvidence({
        repoRoot,
        slug: "products",
        acId: "AC-1",
        command: "echo ok",
        attachments: ["shot.png"],
      });
      expect(captured.ok).toBe(true);
      expect(hasVisualAttachments(captured.entry)).toBe(true);

      const before = await runDoctor(repo);
      expect(before.checks.find((c) => c.id === "evidence.display")?.status).toBe("fail");

      await markEvidenceDisplayed({ repoRoot, slug: "products", acId: "AC-1" });
      const after = await runDoctor(repo);
      expect(after.checks.find((c) => c.id === "evidence.display")?.status).toBe("ok");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("UI-facing features without a visual AC are surfaced by doctor (advisory, gate unaffected)", async () => {
    const repo = await createTempGitRepo("harness-ui-criterion-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(
        repo,
        "projects",
        "# Projects\n\n## Entry Points & Reachability\n- UI: `/projects`.\n\n## Verification Criteria & Evidence\n- [ ] AC-1 [exec]: API creates project\n",
      );
      const repoRoot = await resolveGitRoot(repo);

      // The gate only evaluates declared ACs: a UI-route feature with [exec] ACs
      // is not blocked (executable-only proof stays valid for those ACs).
      const gate = await evaluateEvidenceGate(repoRoot, "projects");
      expect(gate.rows.map((r) => r.acId)).toEqual(["AC-1"]);

      const doctor = await runDoctor(repo);
      expect(doctor.checks.find((c) => c.id === "evidence.ui_criteria")?.status).toBe("warn");
      const strictDoctor = await runDoctor(repo, { strict: true });
      expect(strictDoctor.checks.find((c) => c.id === "evidence.ui_criteria")?.status).toBe("fail");

      // Declaring a visual AC silences the advisory warning.
      await writeFeatureFile(
        repo,
        "projects",
        "# Projects\n\n## Entry Points & Reachability\n- UI: `/projects`.\n\n## Verification Criteria & Evidence\n- [ ] AC-1 [exec]: API creates project\n- [ ] AC-2 [both]: create project in the UI\n",
      );
      const doctorAfter = await runDoctor(repo);
      expect(doctorAfter.checks.find((c) => c.id === "evidence.ui_criteria")?.status).toBe("ok");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("scanEvidenceLinks flags evidence referenced from OS temp; doctor fails it", async () => {
    const repo = await createTempGitRepo("harness-temp-evidence-");
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await Bun.write(
        path.join(repo, ".harness", "qa", "qa-sweep.md"),
        "# QA\n\nEvidencia: %TEMP%\\dogfood\\screenshots\\fix-1.png\n",
      );

      const scan = await scanEvidenceLinks(repo, path.join(repo, ".harness", "features"));
      expect(scan.external).toHaveLength(1);
      expect(scan.external[0]?.ref).toContain("fix-1.png");
      expect(scan.external[0]?.fromFile).toBe(".harness/qa/qa-sweep.md");

      const doctor = await runDoctor(repo);
      const location = doctor.checks.find((c) => c.id === "evidence.location");
      expect(location?.status).toBe("fail");
      expect(location?.detail).toContain("fix-1.png");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("formatVisualEvidenceEmbed formats images as ![...](file:///...) and videos as links, encoding spaces", () => {
    expect(isImageEvidencePath(".harness/evidence/ui/shot.png")).toBe(true);
    expect(isImageEvidencePath(".harness/evidence/ui/shot.JPEG")).toBe(true);
    expect(isImageEvidencePath(".harness/evidence/ui/demo.webm")).toBe(false);
    expect(isImageEvidencePath(".harness/evidence/ui/AC-1.log")).toBe(false);

    const repoWithSpaces = path.join(os.tmpdir(), "Nutrix - Managment");
    const imgEmbed = formatVisualEvidenceEmbed(
      repoWithSpaces,
      "AC-2",
      ".harness/evidence/ui-brand/layout 3.png",
    );
    expect(imgEmbed).toMatch(
      /^!\[AC-2 — layout 3\.png\]\(file:\/\/\/.+Nutrix%20-%20Managment\/\.harness\/evidence\/ui-brand\/layout%203\.png\)$/,
    );

    const videoEmbed = formatVisualEvidenceEmbed(
      repoWithSpaces,
      "AC-3",
      ".harness/evidence/ui-brand/walkthrough.webm",
    );
    expect(videoEmbed).toMatch(
      /^\[AC-3 — walkthrough\.webm\]\(file:\/\/\/.+Nutrix%20-%20Managment\/\.harness\/evidence\/ui-brand\/walkthrough\.webm\)$/,
    );
    expect(videoEmbed.startsWith("!")).toBe(false);

    const bracketEmbed = formatVisualEvidenceEmbed(
      repoWithSpaces,
      "AC-4",
      ".harness/evidence/ui-brand/shot[1].webp",
    );
    expect(bracketEmbed).toMatch(/^!\[AC-4 — shot1\.webp\]\(file:\/\/\//);
  });

  test("CLI capture, gate, and display emit ready-to-paste file:/// embeds even with spaces in repo path", async () => {
    const repo = await createTempGitRepo("harness display space - ");
    const prevOrca = process.env.ORCA_CHAT_SCRATCH_DIR;
    process.env.ORCA_CHAT_SCRATCH_DIR = "";
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(repo, "ui-brand", "# UI Brand\n\n- [ ] AC-1 [ui]: login renders\n");
      const repoRoot = await resolveGitRoot(repo);
      await Bun.write(path.join(repo, "layout3.png"), "fake-png");
      await Bun.write(path.join(repo, "walkthrough.webm"), "fake-webm");

      const cliPath = path.join(getHarnessToolRoot(), "src", "cli.ts");
      const runCli = (args: string[]) => {
        const proc = Bun.spawnSync(["bun", "run", cliPath, ...args], {
          cwd: repoRoot,
          env: { ...process.env, ORCA_CHAT_SCRATCH_DIR: "" },
          stdout: "pipe",
          stderr: "pipe",
        });
        return {
          exitCode: proc.exitCode,
          stdout: proc.stdout.toString(),
          stderr: proc.stderr.toString(),
        };
      };

      const cap = runCli([
        "evidence",
        "capture",
        "ui-brand",
        "AC-1",
        "--attach",
        "layout3.png",
        "--attach",
        "walkthrough.webm",
        "--",
        "echo",
        "captured",
      ]);
      expect(cap.exitCode).toBe(0);
      expect(cap.stdout).toContain("1. inspect each file with your native image tool:");
      expect(cap.stdout).toContain("2. put this on its own line in your reply to the human:");
      expect(cap.stdout).toContain(
        formatVisualEvidenceEmbed(repoRoot, "AC-1", ".harness/evidence/ui-brand/layout3.png"),
      );
      expect(cap.stdout).toContain(
        formatVisualEvidenceEmbed(repoRoot, "AC-1", ".harness/evidence/ui-brand/walkthrough.webm"),
      );
      expect(cap.stdout).toContain("3. record the receipt: harness evidence display ui-brand AC-1");
      expect(cap.stdout).toContain("%20-%20");

      // Gate reports undisplayed with ready-to-paste embed
      const gateBefore = await evaluateEvidenceGate(repoRoot, "ui-brand");
      expect(gateBefore.ok).toBe(false);
      expect(gateBefore.rows[0]?.state).toBe("undisplayed");
      expect(gateBefore.rows[0]?.detail).toContain("![AC-1 — layout3.png](file:///");

      // Display prints embed reminder and JSON includes embeds
      const disp = runCli(["evidence", "display", "ui-brand", "AC-1"]);
      expect(disp.exitCode).toBe(0);
      expect(disp.stdout).toContain(
        `embed: ${formatVisualEvidenceEmbed(repoRoot, "AC-1", ".harness/evidence/ui-brand/layout3.png")}`,
      );
      expect(disp.stdout).toContain(
        `embed: ${formatVisualEvidenceEmbed(repoRoot, "AC-1", ".harness/evidence/ui-brand/walkthrough.webm")}`,
      );

      const dispJson = runCli(["evidence", "display", "ui-brand", "AC-1", "--json"]);
      expect(dispJson.exitCode).toBe(0);
      const parsed = JSON.parse(dispJson.stdout) as {
        embeds: string[];
        entry: { displayedAt: string };
      };
      expect(parsed.entry.displayedAt).toBeDefined();
      expect(parsed.embeds).toHaveLength(2);
      expect(parsed.embeds[0]).toMatch(/^!\[AC-1 — layout3\.png\]\(file:\/\/\//);
      expect(parsed.embeds[1]).toMatch(/^\[AC-1 — walkthrough\.webm\]\(file:\/\/\//);
    } finally {
      process.env.ORCA_CHAT_SCRATCH_DIR = prevOrca ?? "";
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("CLI emits an Orca ::orca-visual page when ORCA_CHAT_SCRATCH_DIR is set", async () => {
    const repo = await createTempGitRepo("harness orca visual - ");
    const scratch = await mkdtemp(path.join(os.tmpdir(), "orca-scratch-"));
    const prevOrca = process.env.ORCA_CHAT_SCRATCH_DIR;
    process.env.ORCA_CHAT_SCRATCH_DIR = scratch;
    try {
      await runInstall({ targetDir: repo, nonInteractive: true, skipGraphify: true });
      await writeFeatureFile(repo, "ui-brand", "# UI Brand\n\n- [ ] AC-1 [ui]: login renders\n");
      const repoRoot = await resolveGitRoot(repo);
      await Bun.write(path.join(repo, "layout 3.png"), "fake-png");

      const cliPath = path.join(getHarnessToolRoot(), "src", "cli.ts");
      const runCli = (args: string[]) => {
        const proc = Bun.spawnSync(["bun", "run", cliPath, ...args], {
          cwd: repoRoot,
          env: { ...process.env, ORCA_CHAT_SCRATCH_DIR: scratch },
          stdout: "pipe",
          stderr: "pipe",
        });
        return {
          exitCode: proc.exitCode,
          stdout: proc.stdout.toString(),
          stderr: proc.stderr.toString(),
        };
      };

      const cap = runCli([
        "evidence",
        "capture",
        "ui-brand",
        "AC-1",
        "--attach",
        "layout 3.png",
        "--",
        "echo",
        "captured",
      ]);
      expect(cap.exitCode).toBe(0);
      expect(cap.stdout).toContain("::orca-visual{file=");

      const pageName = cap.stdout.match(/::orca-visual\{file="([^"]+)"/)?.[1];
      expect(pageName).toBeDefined();
      const pageAbs = path.join(scratch, pageName as string);
      expect(await Bun.file(pageAbs).exists()).toBe(true);
      const html = await Bun.file(pageAbs).text();
      expect(html).toContain("<img");
      expect(html).toContain("layout%203.png");
      expect(html).not.toContain("data:image");

      // The gate points at the Orca directive, not a Markdown embed.
      const gateBefore = await evaluateEvidenceGate(repoRoot, "ui-brand");
      expect(gateBefore.ok).toBe(false);
      expect(gateBefore.rows[0]?.state).toBe("undisplayed");
      expect(gateBefore.rows[0]?.detail).toContain("::orca-visual{file=");
      expect(gateBefore.rows[0]?.detail).not.toContain("![AC-1");
    } finally {
      process.env.ORCA_CHAT_SCRATCH_DIR = prevOrca ?? "";
      await rm(repo, { recursive: true, force: true });
      await rm(scratch, { recursive: true, force: true });
    }
  });
});
