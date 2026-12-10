import { readdir } from "node:fs/promises";
import path from "node:path";
import {
  hasVisualAttachments,
  readEvidenceManifest,
  requiresVisualEvidence,
  scanEvidenceLinks,
} from "../lib/evidence.ts";
import { getHeadCommit, resolveGitRoot } from "../lib/git.ts";
import { readGraphifyMeta } from "../lib/graphify.ts";
import { readManifest } from "../lib/manifest.ts";
import { getHarnessVersion } from "../lib/paths.ts";
import { loadGenericSkills } from "../lib/renderer.ts";
import {
  CONFIG_REL_PATH,
  type DiagnosticCheck,
  type DoctorResult,
  EVIDENCE_REL_DIR,
  FEATURES_INDEX_REL_PATH,
  GRAPHIFY_GRAPH_REL_PATH,
  GRAPHIFY_OUT_REL_DIR,
  assertProjectConfig,
} from "../lib/types.ts";
import { runVerify } from "./verify.ts";

export interface DoctorOptions {
  /**
   * Strict mode (CI gate): escalates evidence-related warnings to failures —
   * uncoupled/stale acceptance criteria and feature files without declared ACs.
   */
  strict?: boolean;
}

export async function runDoctor(
  targetDir: string,
  options: DoctorOptions = {},
): Promise<DoctorResult> {
  const strict = options.strict === true;
  const repoRoot = await resolveGitRoot(targetDir);
  const verify = await runVerify(repoRoot);
  const checks: DiagnosticCheck[] = [...verify.checks];

  // 1. Load .harness/config.json
  const configAbs = path.join(repoRoot, CONFIG_REL_PATH);
  if (!(await Bun.file(configAbs).exists())) {
    checks.push({
      id: "config.exists",
      label: "Project config",
      status: "fail",
      detail: `Missing ${CONFIG_REL_PATH}. Run \`harness install\`.`,
    });
    return { ok: false, checks };
  }

  const config = assertProjectConfig(await Bun.file(configAbs).json());

  // 1b. Harness version: the tool clone may have moved forward since this project
  //     was last installed/refreshed. Version is git-derived (no bump discipline),
  //     so a mismatch here means stale managed artifacts.
  const harnessManifest = await readManifest(repoRoot);
  const toolVersion = await getHarnessVersion();
  checks.push({
    id: "harness.version",
    label: "Harness version",
    status: harnessManifest && harnessManifest.harnessVersion === toolVersion ? "ok" : "warn",
    detail:
      harnessManifest && harnessManifest.harnessVersion === toolVersion
        ? `Project artifacts match the tool version (${toolVersion}).`
        : harnessManifest
          ? `Project was last refreshed at harness ${harnessManifest.harnessVersion}, but the tool is now at ${toolVersion}. Run \`harness refresh\` in this project.`
          : `Cannot compare: missing .harness/MANIFEST.json (tool is at ${toolVersion}). Run \`harness install\` or \`harness refresh\`.`,
  });

  // 2. Issue tracker configuration (tool-agnostic: Plane, Linear, Jira, GitHub Issues, etc.)
  const {
    provider,
    interface: trackerInterface,
    workspace,
    project,
    teams,
    baseUrl,
    operations,
    notes,
  } = config.tracker;
  const opCount = Object.keys(operations).length;
  const hasTracker = Boolean(
    provider || workspace || project || teams.length > 0 || baseUrl || opCount > 0 || notes,
  );
  const trackerParts = [
    provider ? `provider ${provider}` : null,
    trackerInterface ? `interface ${trackerInterface}` : null,
    workspace ? `workspace ${workspace}` : null,
    project ? `project ${project}` : null,
    teams.length > 0 ? `teams ${teams.join(", ")}` : null,
    opCount > 0 ? `${opCount} operation(s)` : null,
  ].filter(Boolean);

  const missingNonMcpUsage =
    hasTracker &&
    Boolean(trackerInterface) &&
    trackerInterface?.toLowerCase() !== "mcp" &&
    opCount === 0 &&
    !notes;

  checks.push({
    id: "inventory.tracker",
    label: "Issue tracker",
    status: !hasTracker || missingNonMcpUsage ? "warn" : "ok",
    detail: !hasTracker
      ? "No issue tracker configured in .harness/config.json (set tracker.provider, tracker.interface, scope, and—for non-MCP tools—operations or notes)."
      : missingNonMcpUsage
        ? `Configured (${trackerParts.join("; ")}), but non-MCP interface '${trackerInterface}' has no tracker.operations or tracker.notes instructing the agent how to invoke it.`
        : `Configured (${trackerParts.join("; ")}).`,
  });

  // 3. Inverted Pyramid base: deterministic checks (tool- and language-agnostic)
  const commandKeys = Object.keys(config.commands).sort();
  checks.push({
    id: "pyramid.static_checks",
    label: "Deterministic commands & checks",
    status: commandKeys.length > 0 ? "ok" : "warn",
    detail:
      commandKeys.length > 0
        ? `Configured (${commandKeys.length}): ${commandKeys.join(", ")}.`
        : "No commands configured in .harness/config.json. Inspect .harness/scan.json and CI configs to register checks.",
  });

  // 4. Runtime verification strategy (tool-agnostic)
  const hasVerification =
    config.verification.commands.length > 0 ||
    Boolean(config.verification.notes) ||
    Boolean(config.verification.baseUrl);
  checks.push({
    id: "pyramid.verification",
    label: "Runtime verification",
    status: hasVerification ? "ok" : "warn",
    detail: hasVerification
      ? [
          config.verification.commands.length > 0
            ? `commands: ${config.verification.commands.join(", ")}`
            : null,
          config.verification.baseUrl ? `url: ${config.verification.baseUrl}` : null,
          config.verification.notes ? `notes: ${config.verification.notes}` : null,
        ]
          .filter(Boolean)
          .join(" | ")
      : "No runtime verification strategy configured in .harness/config.json (set verification.commands, baseUrl, or notes).",
  });

  // 5. Feature Map presence & population
  const featuresIndexAbs = path.join(repoRoot, FEATURES_INDEX_REL_PATH);
  const hasIndex = await Bun.file(featuresIndexAbs).exists();
  if (!hasIndex) {
    checks.push({
      id: "inventory.feature_map",
      label: "Feature Map",
      status: "fail",
      detail: `Missing ${FEATURES_INDEX_REL_PATH}.`,
    });
  } else {
    const featureDir = path.dirname(featuresIndexAbs);
    const files = await readdir(featureDir, { withFileTypes: true }).catch(() => []);
    const featureFiles = files.filter(
      (f) => f.isFile() && f.name.endsWith(".md") && f.name !== "INDEX.md",
    );
    checks.push({
      id: "inventory.feature_map",
      label: "Feature Map",
      status: featureFiles.length > 0 ? "ok" : "warn",
      detail:
        featureFiles.length > 0
          ? `${featureFiles.length} feature document(s) mapped under .harness/features/.`
          : "INDEX.md exists, but no individual feature files mapped yet. Run `harness-onboard`.",
    });
  }

  // 6. Graphify code knowledge graph presence & freshness
  const graphAbs = path.join(repoRoot, GRAPHIFY_GRAPH_REL_PATH);
  const graphExists = await Bun.file(graphAbs).exists();
  const graphMeta = await readGraphifyMeta(repoRoot);
  const headCommit = await getHeadCommit(repoRoot);

  if (!graphExists) {
    checks.push({
      id: "inventory.graphify",
      label: "Graphify code graph",
      status: "warn",
      detail:
        graphMeta?.message ??
        `Missing ${GRAPHIFY_GRAPH_REL_PATH}. Run \`harness refresh --graphify\` or \`GRAPHIFY_OUT=${GRAPHIFY_OUT_REL_DIR} graphify extract . --code-only\`.`,
    });
  } else if (headCommit && graphMeta?.headCommit && graphMeta.headCommit !== headCommit) {
    checks.push({
      id: "inventory.graphify",
      label: "Graphify code graph",
      status: "warn",
      detail: `Graph exists but was generated at commit ${graphMeta.headCommit} (HEAD is ${headCommit}). Run \`harness refresh --graphify\`.`,
    });
  } else {
    checks.push({
      id: "inventory.graphify",
      label: "Graphify code graph",
      status: "ok",
      detail: `Fresh graph at ${GRAPHIFY_GRAPH_REL_PATH}${graphMeta?.headCommit ? ` (commit ${graphMeta.headCommit})` : ""}.`,
    });
  }

  // 7. Harness skills installed
  const expectedSkills = await loadGenericSkills();
  const missingSkills: string[] = [];
  for (const skill of expectedSkills) {
    const absSkill = path.join(repoRoot, ".harness", "skills", skill.relSourcePath);
    if (!(await Bun.file(absSkill).exists())) {
      missingSkills.push(skill.name);
    }
  }
  checks.push({
    id: "inventory.skills",
    label: "Harness workflow skills",
    status: missingSkills.length === 0 ? "ok" : "fail",
    detail:
      missingSkills.length === 0
        ? `All ${expectedSkills.length} workflow skills installed (${expectedSkills.map((s) => s.name).join(", ")}).`
        : `Missing skills in .harness/skills/: ${missingSkills.join(", ")}. Run \`harness refresh\`.`,
  });

  // 8. Evidence coupling: feature files declare AC-<n> criteria; each must have a
  //    passing entry in the evidence manifest captured by `harness evidence capture`,
  //    or an explicit blocked entry with a reason. In strict mode, gaps fail.
  const featureDirAbs = path.join(repoRoot, ".harness", "features");
  const linkScan = await scanEvidenceLinks(repoRoot, featureDirAbs);

  const acIdsBySlug = new Map(linkScan.featureAcIds.map((f) => [f.slug, f.acIds]));
  const featuresWithoutAc = linkScan.featureFiles.filter((f) => !acIdsBySlug.has(f.slug));
  checks.push({
    id: "evidence.ac_declaration",
    label: "Acceptance criteria declared",
    status: featuresWithoutAc.length === 0 ? "ok" : strict ? "fail" : "warn",
    detail:
      featuresWithoutAc.length === 0
        ? "Every feature file declares AC-<n> acceptance criteria."
        : `Feature file(s) declare no acceptance criteria: ${featuresWithoutAc
            .map((f) => f.file)
            .join(
              ", ",
            )}. Declare AC-<n> ids — they couple each criterion to a test and an evidence capture, and \`harness evidence gate\` refuses completion claims without them.${
            strict ? " (strict mode: this is a failure)" : ""
          }`,
  });

  const uiMissing = linkScan.featureUi.filter((f) => f.hasUiEntryPoint && !f.hasVisualAc);
  checks.push({
    id: "evidence.ui_criteria",
    label: "UI criteria coverage",
    status: uiMissing.length === 0 ? "ok" : strict ? "fail" : "warn",
    detail:
      uiMissing.length === 0
        ? "Every UI-facing feature declares at least one [ui]/[both] acceptance criterion."
        : `UI-facing features declare no [ui]/[both] AC: ${uiMissing
            .map((f) => f.file)
            .join(
              ", ",
            )}. Consider adding a visual criterion so the real UI flow can be captured (screenshot/recording) and shown inline — executable-only ACs never prove the UI. This is advisory: \`harness evidence gate\` still passes executable-only ACs.${
            strict ? " (strict mode: this is a failure)" : ""
          }`,
  });

  checks.push({
    id: "evidence.links",
    label: "Evidence artifact links",
    status: linkScan.missing.length === 0 ? "ok" : "fail",
    detail:
      linkScan.missing.length === 0
        ? linkScan.referenced.length > 0
          ? `All ${linkScan.referenced.length} evidence artifact reference(s) in feature/QA files exist on disk.`
          : "No evidence artifact references yet in feature/QA files."
        : `Phantom evidence — referenced but missing on disk: ${linkScan.missing
            .map((m) => `${m.ref} (in ${m.fromFile})`)
            .join("; ")}. Re-capture with \`harness evidence capture\` or fix the link.`,
  });

  // Evidence must live inside `.harness/evidence/`. Captures parked in OS temp
  // (`%TEMP%`, `/tmp`, …) bypass the manifest, are never shown inline, and vanish —
  // so an agent "intending" to provide proof silently leaves none.
  checks.push({
    id: "evidence.location",
    label: "Evidence location",
    status: linkScan.external.length === 0 ? "ok" : "fail",
    detail:
      linkScan.external.length === 0
        ? "No evidence artifacts referenced outside .harness/evidence/."
        : `Evidence referenced from OS temp instead of .harness/evidence/ (never coupled, never shown inline): ${linkScan.external
            .map((e) => `${e.ref} (in ${e.fromFile})`)
            .join(
              "; ",
            )}. Re-capture through the harness so it lands in .harness/evidence/: \`harness evidence capture <slug> <AC-n|D-n> --attach <file> -- <command>\`, then show it inline and link that path.`,
  });

  if (linkScan.featureAcIds.length === 0) {
    const noAcsDetail = "No AC-<n> acceptance criteria declared in feature files yet.";
    checks.push({
      id: "evidence.coupling",
      label: "Evidence / acceptance-criteria coupling",
      status: "ok",
      detail: noAcsDetail,
    });
    checks.push({
      id: "evidence.type_coupling",
      label: "Evidence type coupling",
      status: "ok",
      detail: noAcsDetail,
    });
    checks.push({
      id: "evidence.matrix",
      label: "Evidence matrix",
      status: "ok",
      detail: noAcsDetail,
    });
  } else {
    const gaps: string[] = [];
    const stale: string[] = [];
    const blocked: string[] = [];
    const typeMismatches: string[] = [];
    const undeclaredTypes: string[] = [];
    const matrixRows: string[] = [];
    for (const feature of linkScan.featureAcs) {
      const manifest = await readEvidenceManifest(repoRoot, feature.slug);
      const entriesByAc = new Map(manifest?.entries.map((e) => [e.acId, e]) ?? []);
      for (const { id: acId, evidence } of feature.acs) {
        const declared = evidence ?? "?";
        const entry = entriesByAc.get(acId);
        if (!entry) {
          gaps.push(`${feature.slug}: ${acId} has no captured evidence`);
          matrixRows.push(`${feature.slug}/${acId} [${declared}] → missing`);
          continue;
        }
        if (entry.status === "blocked") {
          blocked.push(`${feature.slug}/${acId}: ${entry.blockReason ?? "(no reason recorded)"}`);
          matrixRows.push(
            `${feature.slug}/${acId} [${declared}] → blocked: ${entry.blockReason ?? "(no reason recorded)"}`,
          );
          continue;
        }
        const hasVisual = hasVisualAttachments(entry);
        const kind = hasVisual ? "visual" : "executable";
        const isStale = Boolean(headCommit && entry.headCommit && entry.headCommit !== headCommit);
        if (entry.exitCode !== 0) {
          gaps.push(`${feature.slug}: ${acId} evidence command exited ${entry.exitCode}`);
        }
        if (isStale) {
          stale.push(
            `${feature.slug}/${acId} captured at ${entry.headCommit} (HEAD ${headCommit})`,
          );
        }
        // Type coupling: a [ui]/[both] criterion proved only by executable evidence
        // is the exact gap that lets mocked logs stand in for a real UI flow.
        if (requiresVisualEvidence(evidence) && !hasVisual) {
          typeMismatches.push(
            `${feature.slug}/${acId} declared [${evidence}] but evidence is executable-only`,
          );
        }
        if (evidence === null) {
          undeclaredTypes.push(`${feature.slug}/${acId}`);
        }
        const freshness = isStale
          ? `stale (captured at ${entry.headCommit}, HEAD ${headCommit})`
          : `fresh at HEAD (${entry.headCommit ?? "unknown"})`;
        const displayNote = hasVisual
          ? entry.displayedAt
            ? ", displayed"
            : ", NOT DISPLAYED"
          : "";
        matrixRows.push(
          `${feature.slug}/${acId} [${declared}] → ${entry.exitCode === 0 ? "captured" : `failed (exit ${entry.exitCode})`} ${kind}${displayNote}, ${freshness}`,
        );
      }
    }
    if (gaps.length > 0) {
      checks.push({
        id: "evidence.coupling",
        label: "Evidence / acceptance-criteria coupling",
        status: strict ? "fail" : "warn",
        detail: `${gaps.join("; ")}. Capture with \`harness evidence capture <slug> <AC-n> -- <command>\`.`,
      });
    } else if (stale.length > 0) {
      checks.push({
        id: "evidence.coupling",
        label: "Evidence / acceptance-criteria coupling",
        status: strict ? "fail" : "warn",
        detail: `All criteria covered, but evidence is stale: ${stale.join("; ")}. Re-capture after the latest commit.${
          strict ? " (strict mode: this is a failure)" : ""
        }`,
      });
    } else {
      const blockedNote =
        blocked.length > 0
          ? ` ${blocked.length} criterion/criteria explicitly blocked (see \`harness doctor --json\` manifest entries): ${blocked.join("; ")}. Blocked entries satisfy \`harness evidence gate\` but stay visible here.`
          : "";
      checks.push({
        id: "evidence.coupling",
        label: "Evidence / acceptance-criteria coupling",
        status: "ok",
        detail: `Every declared AC-<n> criterion has passing evidence captured at HEAD (${headCommit ?? "unknown"}).${blockedNote}`,
      });
    }

    checks.push({
      id: "evidence.type_coupling",
      label: "Evidence type coupling",
      status:
        typeMismatches.length > 0
          ? "fail"
          : undeclaredTypes.length > 0
            ? strict
              ? "fail"
              : "warn"
            : "ok",
      detail:
        typeMismatches.length > 0
          ? `Declared evidence type does not match captured evidence: ${typeMismatches.join("; ")}. Re-capture exercising the real flow with --attach <screenshot|recording>; executable-only logs never satisfy a [ui]/[both] criterion.`
          : undeclaredTypes.length > 0
            ? `ACs with no declared evidence type: ${undeclaredTypes.join(", ")}. Declare [exec], [ui], or [both] next to each AC id in the feature file — the gate only enforces types that are declared.${
                strict ? " (strict mode: this is a failure)" : ""
              }`
            : "Every AC's captured evidence matches its declared [exec]/[ui]/[both] type.",
    });

    checks.push({
      id: "evidence.matrix",
      label: "Evidence matrix",
      status: "ok",
      detail: [
        `One row per AC: declared type, evidence state, display receipt, freshness (HEAD ${headCommit ?? "unknown"}). Verdicts live in the coupling/type/display checks; this table is the human-auditable recap source.`,
        ...matrixRows,
      ].join("\n"),
    });
  }

  // 8b. QA coverage: a QA session doc declares `Q-<n>` checks; every declared check
  //     needs passing evidence at HEAD, and visual checks must be displayed. A clean
  //     sweep is not "nothing to file" — "all OK" is itself evidence that must be
  //     captured, shown inline, and receipted.
  {
    const gaps: string[] = [];
    for (const session of linkScan.qaChecks) {
      const manifest = await readEvidenceManifest(repoRoot, session.slug);
      const entriesByQ = new Map(manifest?.entries.map((e) => [e.acId, e]) ?? []);
      for (const { id: qId, evidence } of session.acs) {
        const entry = entriesByQ.get(qId);
        if (!entry) {
          gaps.push(`${session.slug}/${qId} has no captured QA evidence`);
          continue;
        }
        if (entry.status !== "blocked" && entry.exitCode !== 0) {
          gaps.push(`${session.slug}/${qId} evidence exited ${entry.exitCode}`);
          continue;
        }
        if (requiresVisualEvidence(evidence) && !hasVisualAttachments(entry)) {
          gaps.push(
            `${session.slug}/${qId} declared [${evidence}] but evidence is executable-only`,
          );
          continue;
        }
        if (hasVisualAttachments(entry) && !entry.displayedAt) {
          gaps.push(`${session.slug}/${qId} visual evidence was never shown inline`);
          continue;
        }
        if (headCommit && entry.headCommit && entry.headCommit !== headCommit) {
          gaps.push(`${session.slug}/${qId} evidence is stale (captured at ${entry.headCommit})`);
        }
      }
    }
    const qaChecksCount = linkScan.qaChecks.reduce((n, s) => n + s.acs.length, 0);
    const undeclaredSessions = linkScan.qaFiles.filter(
      (f) => !linkScan.qaChecks.some((c) => c.file === f.file),
    );
    const status: "ok" | "warn" | "fail" =
      gaps.length > 0 ? "fail" : undeclaredSessions.length > 0 ? (strict ? "fail" : "warn") : "ok";
    checks.push({
      id: "evidence.qa_coverage",
      label: "QA / coverage evidence",
      status,
      detail:
        gaps.length > 0
          ? `QA checks without valid evidence: ${gaps.join("; ")}. Capture each passing flow with \`harness evidence capture <slug> Q-<n> --attach <shot> -- <command>\`, show visuals inline, and record receipts — "no defects found" is still evidence.`
          : undeclaredSessions.length > 0
            ? `QA session doc(s) declare no Q-<n> checks: ${undeclaredSessions
                .map((f) => f.file)
                .join(
                  ", ",
                )}. Declare a Q-<n> per visited flow (with [exec]/[ui]/[both]) so a clean sweep has auditable evidence.${strict ? " (strict mode: this is a failure)" : ""}`
            : qaChecksCount === 0
              ? "No QA sessions documented yet."
              : `All ${qaChecksCount} declared QA check(s) have passing, displayed evidence at HEAD (${headCommit ?? "unknown"}).`,
    });
  }

  // 9. Evidence display: visual evidence (screenshots/recordings) must be rendered
  //    inline in the conversation and acknowledged with `harness evidence display`
  //    before claiming completion. Captured-but-never-shown is a hard failure.
  const evidenceDirAbs = path.join(repoRoot, EVIDENCE_REL_DIR);
  const slugDirs = (await readdir(evidenceDirAbs, { withFileTypes: true }).catch(() => [])).filter(
    (d) => d.isDirectory(),
  );
  const undisplayed: string[] = [];
  let visualEntryCount = 0;
  for (const dir of slugDirs) {
    const manifest = await readEvidenceManifest(repoRoot, dir.name);
    for (const entry of manifest?.entries ?? []) {
      if (!hasVisualAttachments(entry)) continue;
      visualEntryCount += 1;
      if (!entry.displayedAt) {
        undisplayed.push(
          `${dir.name}/${entry.acId} (${entry.attachments.map((a) => a.path).join(", ")})`,
        );
      }
    }
  }
  checks.push({
    id: "evidence.display",
    label: "Evidence display",
    status: undisplayed.length === 0 ? "ok" : "fail",
    detail:
      undisplayed.length === 0
        ? visualEntryCount > 0
          ? `All ${visualEntryCount} visual evidence entr(ies) were rendered inline and receipts recorded.`
          : "No visual evidence captured yet."
        : `Captured but never shown to the human: ${undisplayed.join("; ")}. Inspect each attachment with your native image tool, put the snippet printed by \`harness evidence display <slug> <AC-n>\` on its own line in your reply (Orca renders an inline visual page; other clients get a file:/// embed), then record the receipt.`,
  });

  const ok = checks.every((c) => c.status !== "fail");
  return { ok, checks };
}
