import { describe, expect, test } from "bun:test";
import path from "node:path";
import { getHarnessToolRoot } from "../../src/lib/paths.ts";
import { loadGenericDocs, loadGenericSkills, renderAgentsContent } from "../../src/lib/renderer.ts";
import type { ProjectConfig } from "../../src/lib/types.ts";

describe("generic docs, skills, and AGENTS.md renderer", () => {
  test("loads all 4 expected workflow skills with valid frontmatter", async () => {
    const skills = await loadGenericSkills();
    const names = skills.map((s) => s.name).sort();
    expect(names).toEqual(["harness-audit", "harness-onboard", "harness-prework", "harness-work"]);
    for (const skill of skills) {
      expect(skill.description.length).toBeGreaterThan(20);
      expect(skill.content.startsWith("---\n")).toBe(true);
    }
  });

  test("loads generic operating docs", async () => {
    const docs = await loadGenericDocs();
    const names = docs.map((d) => d.name).sort();
    expect(names).toEqual(["evidence-spec.md", "feature-map-spec.md", "operating-model.md"]);
  });

  test("renders AGENTS.md deterministically with zero leftover template placeholders", async () => {
    const rtk = await Bun.file(path.join(getHarnessToolRoot(), "templates", "RTK.md")).text();
    const skills = await loadGenericSkills();
    const config: ProjectConfig = {
      schemaVersion: 1,
      projectName: "sample-project",
      languages: ["TypeScript", "SQL"],
      linear: { teams: ["ACME"], project: "SAMPLE" },
      commands: {
        lint: "make lint",
        "test:unit": "make test",
        "custom:check": "just check",
      },
      verification: {
        commands: ["make smoke"],
        baseUrl: "http://localhost:3000",
        notes: "Capture screenshots or API response logs.",
      },
      glossary: { Widget: "A user-configurable dashboard panel." },
    };

    const renderedA = await renderAgentsContent(config, rtk, skills, false);
    const renderedB = await renderAgentsContent(config, rtk, skills, false);

    expect(renderedA).toBe(renderedB);
    expect(renderedA).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
    expect(renderedA).toContain("sample-project");
    expect(renderedA).toContain("TypeScript, SQL");
    expect(renderedA).toContain("custom:check");
    expect(renderedA).toContain("make smoke");
    expect(renderedA).toContain("teams `ACME`");
    expect(renderedA).toContain("SAMPLE");
    expect(renderedA).toContain("Widget");
    expect(renderedA).toContain("Shell Discipline (RTK)");
    expect(renderedA).toContain("harness-work");
  });
});
