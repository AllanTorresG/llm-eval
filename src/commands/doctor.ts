import { readdir } from "node:fs/promises";
import path from "node:path";
import { getHeadCommit, resolveGitRoot } from "../lib/git.ts";
import { readGraphifyMeta } from "../lib/graphify.ts";
import { loadGenericSkills } from "../lib/renderer.ts";
import {
  CONFIG_REL_PATH,
  type DiagnosticCheck,
  type DoctorResult,
  FEATURES_INDEX_REL_PATH,
  GRAPHIFY_GRAPH_REL_PATH,
  GRAPHIFY_OUT_REL_DIR,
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

  // 2. Linear MCP tracker configuration
  const { teams, project } = config.linear;
  const hasLinear = teams.length > 0 || Boolean(project);
  const linearParts = [
    teams.length > 0 ? `teams ${teams.join(", ")}` : null,
    project ? `project ${project}` : null,
  ].filter(Boolean);
  checks.push({
    id: "inventory.linear",
    label: "Linear tracker",
    status: hasLinear ? "ok" : "warn",
    detail: hasLinear
      ? `Configured (${linearParts.join("; ")}).`
      : "Linear not configured in .harness/config.json (set linear.teams and/or linear.project).",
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

  const ok = checks.every((c) => c.status !== "fail");
  return { ok, checks };
}
