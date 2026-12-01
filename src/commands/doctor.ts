import { readdir } from "node:fs/promises";
import path from "node:path";
import { getHeadCommit, resolveGitRoot } from "../lib/git.ts";
import { readGraphifyMeta } from "../lib/graphify.ts";
import { loadGenericSkills } from "../lib/renderer.ts";
import { scanRepository } from "../lib/scanner.ts";
import {
  CONFIG_REL_PATH,
  type DiagnosticCheck,
  type DoctorResult,
  FEATURES_INDEX_REL_PATH,
  GRAPHIFY_GRAPH_REL_PATH,
  assertProjectConfig,
} from "../lib/types.ts";
import { runVerify } from "./verify.ts";

export async function runDoctor(targetDir: string): Promise<DoctorResult> {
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
  const scan = await scanRepository(repoRoot);

  // 2. Plane MCP project configuration
  const hasPlane = Boolean(config.plane.projectSlug || config.plane.projectId);
  checks.push({
    id: "inventory.plane",
    label: "Plane project",
    status: hasPlane ? "ok" : "warn",
    detail: hasPlane
      ? `Configured (${[config.plane.workspace, config.plane.projectSlug ?? config.plane.projectId].filter(Boolean).join("/")}).`
      : "Plane project not configured in .harness/config.json (set plane.workspace & plane.projectSlug).",
  });

  // 3. Inverted Pyramid base: deterministic static checks
  const configuredStatic: string[] = [];
  if (config.commands.lint) configuredStatic.push("lint");
  if (config.commands.typecheck) configuredStatic.push("typecheck");
  if (config.commands.test) configuredStatic.push("test");
  checks.push({
    id: "pyramid.static_checks",
    label: "Static checks (lint/types/tests)",
    status: configuredStatic.includes("lint") && configuredStatic.includes("test") ? "ok" : "warn",
    detail:
      configuredStatic.length > 0
        ? `Configured: ${configuredStatic.join(", ")}.`
        : "No lint/typecheck/test commands configured in .harness/config.json.",
  });

  // 4. Runtime verification tool (especially for UI repos)
  if (scan.hasUi || config.verification.tool) {
    checks.push({
      id: "pyramid.verification",
      label: "Runtime verification",
      status: config.verification.tool ? "ok" : "warn",
      detail: config.verification.tool
        ? `Configured tool: ${config.verification.tool}${config.verification.baseUrl ? ` (${config.verification.baseUrl})` : ""}.`
        : "UI dependencies detected, but no runtime verification tool (e.g. playwright) configured.",
    });
  }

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
        `Missing ${GRAPHIFY_GRAPH_REL_PATH}. Run \`harness refresh --graphify\` or \`graphify extract . --code-only --out .harness\`.`,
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

  const ok = checks.every((c) => c.status !== "fail");
  return { ok, checks };
}
