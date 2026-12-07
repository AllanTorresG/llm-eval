import { lstat, mkdir, readdir, readlink, rmdir, symlink, unlink } from "node:fs/promises";
import path from "node:path";
import { isTracked } from "./git.ts";
import { createFileEntry, createSymlinkEntry } from "./manifest.ts";
import { getHarnessToolRoot, toPosixPath } from "./paths.ts";
import { type ManifestEntry, type ProjectConfig, SKILL_LINK_DIRS } from "./types.ts";

export interface SkillDescriptor {
  name: string;
  /** Directory name of the skill under the harness `skills/` folder. */
  dirName: string;
  description: string;
  relSourcePath: string;
  content: string;
}

/**
 * Reads a harness tool file (docs, skills, templates) with LF-normalized line endings, so
 * content written to target repos — and its manifest hashes — never depend on the
 * platform's git checkout settings (e.g. core.autocrlf=true on Windows).
 */
async function readToolTextFile(absPath: string): Promise<string> {
  const raw = await Bun.file(absPath).text();
  return raw.replace(/\r\n/g, "\n");
}

export interface RenderOptions {
  repoRoot: string;
  config: ProjectConfig;
  existingAgentsTracked: boolean;
  existingRtkTracked: boolean;
  existingClaudeLocalTracked: boolean;
  /** Skill link paths that are safe to (re)create; see planSkillLinks. */
  skillLinks: string[];
}

export interface RenderOutput {
  managedEntries: ManifestEntry[];
  agentsRelPath: string;
  rtkRelPath: string;
  claudeLocalCreated: boolean;
}

function parseSkillFrontmatter(
  content: string,
  fallbackName: string,
): {
  name: string;
  description: string;
} {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match?.[1]) {
    return { name: fallbackName, description: "Harness workflow skill." };
  }
  const block = match[1];
  const nameMatch = block.match(/^name:\s*(.+)$/m);
  const descMatch = block.match(/^description:\s*(.+)$/m);
  return {
    name: nameMatch?.[1]?.trim().replace(/^["']|["']$/g, "") || fallbackName,
    description: descMatch?.[1]?.trim().replace(/^["']|["']$/g, "") || "Harness workflow skill.",
  };
}

export async function loadGenericDocs(): Promise<Array<{ name: string; content: string }>> {
  const docsDir = path.join(getHarnessToolRoot(), "docs");
  const entries = await readdir(docsDir, { withFileTypes: true }).catch(() => []);
  const files = entries
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  const docs: Array<{ name: string; content: string }> = [];
  for (const name of files) {
    const content = await readToolTextFile(path.join(docsDir, name));
    docs.push({ name, content });
  }
  return docs;
}

export async function loadGenericSkills(): Promise<SkillDescriptor[]> {
  const skillsDir = path.join(getHarnessToolRoot(), "skills");
  const entries = await readdir(skillsDir, { withFileTypes: true }).catch(() => []);
  const dirs = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  const skills: SkillDescriptor[] = [];
  for (const dirName of dirs) {
    const skillFile = path.join(skillsDir, dirName, "SKILL.md");
    const file = Bun.file(skillFile);
    if (!(await file.exists())) {
      continue;
    }
    const content = await readToolTextFile(skillFile);
    const meta = parseSkillFrontmatter(content, dirName);
    skills.push({
      name: meta.name,
      dirName,
      description: meta.description,
      relSourcePath: toPosixPath(path.join(dirName, "SKILL.md")),
      content,
    });
  }
  return skills;
}

function formatTrackerSections(config: ProjectConfig): {
  inline: string;
  block: string;
  access: string;
} {
  const {
    provider,
    interface: iface,
    workspace,
    project,
    teams,
    baseUrl,
    authEnv,
    operations,
    notes,
  } = config.tracker;
  const scopeParts: string[] = [];
  if (workspace) scopeParts.push(`workspace \`${workspace}\``);
  if (project) scopeParts.push(`project \`${project}\``);
  if (teams.length > 0) scopeParts.push(`teams ${teams.map((t) => `\`${t}\``).join(", ")}`);

  const headerParts: string[] = [];
  if (provider) headerParts.push(provider);
  if (iface) headerParts.push(`via \`${iface}\``);
  const summaryParts = [...(headerParts.length > 0 ? [headerParts.join(" ")] : []), ...scopeParts];

  const operationEntries = Object.entries(operations).sort(([a], [b]) => a.localeCompare(b));
  const hasAny =
    summaryParts.length > 0 ||
    Boolean(baseUrl) ||
    authEnv.length > 0 ||
    operationEntries.length > 0 ||
    Boolean(notes);

  if (!hasAny) {
    return {
      inline: "",
      block:
        "- **Issue tracker:** Not configured yet. Set `tracker` in `.harness/config.json` (provider, interface, scope, and—for non-MCP tools—operations/notes) and run `harness refresh`.",
      access:
        "- No issue tracker configured yet. Run `harness-onboard` or populate `tracker` in `.harness/config.json` (supports any tracker—Plane, Linear, Jira, GitHub Issues, etc.—via MCP, CLI, REST/HTTP, or GraphQL).",
    };
  }

  const accessLines: string[] = [];
  if (provider || iface) {
    const label = provider ?? "Custom tracker";
    accessLines.push(
      iface ? `- **Provider / interface:** ${label} (\`${iface}\`)` : `- **Provider:** ${label}`,
    );
  }
  if (scopeParts.length > 0) {
    accessLines.push(`- **Scope:** ${scopeParts.join(" · ")}`);
  }
  if (baseUrl) {
    accessLines.push(`- **Base URL:** \`${baseUrl}\``);
  }
  if (authEnv.length > 0) {
    accessLines.push(
      `- **Auth env vars:** ${authEnv.map((e) => `\`${e}\``).join(", ")} *(read from environment; never commit secrets)*`,
    );
  }
  for (const [opName, opCmd] of operationEntries) {
    accessLines.push(`- **Operation \`${opName}\`:** \`${opCmd}\``);
  }
  if (notes) {
    accessLines.push(`- **Usage notes:** ${notes}`);
  }
  if (iface && iface.toLowerCase() !== "mcp" && operationEntries.length === 0 && !notes) {
    accessLines.push(
      `- **Action needed:** Interface \`${iface}\` is non-MCP; add \`tracker.operations\` or \`tracker.notes\` in \`.harness/config.json\` so agents know exactly how to read, comment, and transition issues.`,
    );
  }

  return {
    inline: summaryParts.length > 0 ? ` (${summaryParts.join(" · ")})` : "",
    block: `- **Issue tracker:** ${summaryParts.length > 0 ? summaryParts.join(" · ") : "Configured (see Issue Tracker Access below)"}`,
    access: accessLines.join("\n"),
  };
}

function formatCommandsSection(config: ProjectConfig): string {
  const entries = Object.entries(config.commands).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) {
    return "- No commands configured yet. Inspect `.harness/scan.json` (and CI/hook files), populate `commands` in `.harness/config.json`, and run `harness refresh`.";
  }
  return entries.map(([name, cmd]) => `- **${name}:** \`${cmd}\``).join("\n");
}

function formatVerificationSection(config: ProjectConfig): string {
  const lines: string[] = [];
  if (config.verification.commands.length > 0) {
    for (const cmd of config.verification.commands) {
      lines.push(`- **Verify command:** \`${cmd}\``);
    }
  }
  if (config.verification.baseUrl) {
    lines.push(`- **Local URL:** \`${config.verification.baseUrl}\``);
  }
  if (config.verification.notes) {
    lines.push(`- **Notes:** ${config.verification.notes}`);
  }
  if (lines.length === 0) {
    lines.push(
      "- No runtime verification commands or notes configured yet. Document how to run and prove behavior in `verification` inside `.harness/config.json`.",
    );
  }
  lines.push("- **Evidence folder:** `.harness/evidence/<slug>/`");
  return lines.join("\n");
}

function formatGlossarySection(config: ProjectConfig): string {
  const entries = Object.entries(config.glossary).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) {
    return "- No domain terms defined yet. Add terms to `glossary` in `.harness/config.json` (or run `harness-onboard`) and run `harness refresh`.";
  }
  return entries.map(([term, def]) => `- **${term}:** ${def}`).join("\n");
}

function formatExistingInstructionsSection(existingAgentsTracked: boolean): string {
  const lines: string[] = ["", "### Pre-existing Repository Instructions", ""];
  if (existingAgentsTracked) {
    lines.push(
      "- **Note:** This repository already tracks `AGENTS.md` in Git. The harness never modifies tracked files; this rendered entry point lives at `.harness/AGENTS.md` and `CLAUDE.local.md` points here.",
    );
  }
  lines.push(
    "- Inspect `.harness/scan.json` (`rootMarkdownFiles`, `dotFiles`) for any repository-tracked docs or agent instruction files. Treat them as project documentation for repo-specific conventions while deferring to this harness for operating workflow and invisibility.",
  );
  return `${lines.join("\n")}\n`;
}

function formatSkillsSection(skills: SkillDescriptor[]): string {
  if (skills.length === 0) {
    return "- *(No harness skills installed yet.)*";
  }
  return skills
    .map((s) => `- **\`${s.name}\`** (\`.harness/skills/${s.relSourcePath}\`) — ${s.description}`)
    .join("\n");
}

export async function renderAgentsContent(
  config: ProjectConfig,
  rtkContent: string,
  skills: SkillDescriptor[],
  existingAgentsTracked: boolean,
): Promise<string> {
  const templatePath = path.join(getHarnessToolRoot(), "templates", "AGENTS.template.md");
  const template = await readToolTextFile(templatePath);
  const tracker = formatTrackerSections(config);

  const languagesSection =
    config.languages.length > 0
      ? `- **Languages:** ${config.languages.join(", ")}`
      : "- **Languages:** *(not specified)*";

  const replacements: Record<string, string> = {
    "{{PROJECT_NAME}}": config.projectName,
    "{{TRACKER_INLINE}}": tracker.inline,
    "{{TRACKER_SECTION}}": tracker.block,
    "{{TRACKER_ACCESS_SECTION}}": tracker.access,
    "{{LANGUAGES_SECTION}}": languagesSection,
    "{{COMMANDS_SECTION}}": formatCommandsSection(config),
    "{{VERIFICATION_SECTION}}": formatVerificationSection(config),
    "{{GLOSSARY_SECTION}}": formatGlossarySection(config),
    "{{EXISTING_INSTRUCTIONS_SECTION}}": formatExistingInstructionsSection(existingAgentsTracked),
    "{{SKILLS_SECTION}}": formatSkillsSection(skills),
    "{{RTK_CONTENT}}": rtkContent.trimEnd(),
  };

  let output = template;
  for (const [token, value] of Object.entries(replacements)) {
    output = output.split(token).join(value);
  }
  return output.endsWith("\n") ? output : `${output}\n`;
}

async function writeManagedFile(
  repoRoot: string,
  relPath: string,
  content: string,
): Promise<ManifestEntry> {
  const absPath = path.join(repoRoot, relPath);
  await mkdir(path.dirname(absPath), { recursive: true });
  await Bun.write(absPath, content);
  return createFileEntry(relPath, "managed", content);
}

async function writeManagedSymlink(
  repoRoot: string,
  relPath: string,
  target: string,
): Promise<ManifestEntry> {
  const absPath = path.join(repoRoot, relPath);
  const existing = await lstat(absPath).catch(() => null);
  if (existing) {
    await unlink(absPath);
  }
  await symlink(target, absPath);
  return createSymlinkEntry(relPath, "managed", target);
}

function skillLinkTarget(dirName: string): string {
  return `../../.harness/skills/${dirName}`;
}

/**
 * Returns the `<skill-link-dir>/<skill>` paths the harness may own across every
 * skill discovery dir (`.claude/skills`, `.agents/skills`). A path is skipped when
 * the repo tracks it in Git or something other than the harness's own symlink sits there,
 * so team-owned skills are never touched. Call before writing the exclude block.
 */
export async function planSkillLinks(repoRoot: string): Promise<string[]> {
  const skills = await loadGenericSkills();
  const links: string[] = [];
  for (const linkDir of SKILL_LINK_DIRS) {
    for (const skill of skills) {
      const relPath = `${linkDir}/${skill.dirName}`;
      if (await isTracked(repoRoot, relPath)) continue;
      const absPath = path.join(repoRoot, relPath);
      const existing = await lstat(absPath).catch(() => null);
      if (existing) {
        if (!existing.isSymbolicLink()) continue;
        if (toPosixPath(await readlink(absPath)) !== skillLinkTarget(skill.dirName)) continue;
      }
      links.push(relPath);
    }
  }
  return links;
}

/** Removes skill link dirs and their empty parents (`.claude/`, `.agents/`); never removes content. */
export async function pruneEmptySkillDirs(repoRoot: string): Promise<void> {
  for (const rel of [...SKILL_LINK_DIRS, ".claude", ".agents"]) {
    await rmdir(path.join(repoRoot, rel)).catch(() => undefined);
  }
}

export async function renderManagedArtifacts(options: RenderOptions): Promise<RenderOutput> {
  const {
    repoRoot,
    config,
    existingAgentsTracked,
    existingRtkTracked,
    existingClaudeLocalTracked,
    skillLinks,
  } = options;
  const toolRoot = getHarnessToolRoot();

  const rtkTemplate = await readToolTextFile(path.join(toolRoot, "templates", "RTK.md"));
  const docs = await loadGenericDocs();
  const skills = await loadGenericSkills();
  const agentsContent = await renderAgentsContent(
    config,
    rtkTemplate,
    skills,
    existingAgentsTracked,
  );

  const managedEntries: ManifestEntry[] = [];

  // 1. RTK.md (fallback to .harness/RTK.md if root RTK.md is already Git-tracked)
  const rtkRelPath = existingRtkTracked ? ".harness/RTK.md" : "RTK.md";
  managedEntries.push(await writeManagedFile(repoRoot, rtkRelPath, rtkTemplate));

  // 2. AGENTS.md (fallback to .harness/AGENTS.md if root AGENTS.md is already Git-tracked)
  const agentsRelPath = existingAgentsTracked ? ".harness/AGENTS.md" : "AGENTS.md";
  managedEntries.push(await writeManagedFile(repoRoot, agentsRelPath, agentsContent));

  // 3. CLAUDE.local.md -> symlink to generated AGENTS.md (never overwrite if tracked)
  let claudeLocalCreated = false;
  if (!existingClaudeLocalTracked) {
    managedEntries.push(await writeManagedSymlink(repoRoot, "CLAUDE.local.md", agentsRelPath));
    claudeLocalCreated = true;
  }

  // 4. Generic docs under .harness/docs/
  for (const doc of docs) {
    const relPath = toPosixPath(path.join(".harness", "docs", doc.name));
    managedEntries.push(await writeManagedFile(repoRoot, relPath, doc.content));
  }

  // 5. Managed skills under .harness/skills/<name>/SKILL.md
  for (const skill of skills) {
    const relPath = toPosixPath(path.join(".harness", "skills", skill.relSourcePath));
    managedEntries.push(await writeManagedFile(repoRoot, relPath, skill.content));
  }

  // 6. Expose skills to skill discovery dirs (Claude Code, Agent Skills spec agents like pi):
  //    <skill-link-dir>/<skill> -> ../../.harness/skills/<skill>
  const allowedLinks = new Set(skillLinks);
  for (const linkDir of SKILL_LINK_DIRS) {
    for (const skill of skills) {
      const relPath = `${linkDir}/${skill.dirName}`;
      if (!allowedLinks.has(relPath)) continue;
      await mkdir(path.join(repoRoot, linkDir), { recursive: true });
      managedEntries.push(
        await writeManagedSymlink(repoRoot, relPath, skillLinkTarget(skill.dirName)),
      );
    }
  }

  return {
    managedEntries,
    agentsRelPath,
    rtkRelPath,
    claudeLocalCreated,
  };
}

export async function renderInitialFeaturesIndex(projectName: string): Promise<string> {
  const templatePath = path.join(getHarnessToolRoot(), "templates", "features-index.template.md");
  const template = await readToolTextFile(templatePath);
  return template.split("{{PROJECT_NAME}}").join(projectName);
}
