import { describe, expect, test } from "bun:test";
import path from "node:path";
import { getHarnessToolRoot } from "../../src/lib/paths.ts";
import {
  loadGenericDocs,
  loadGenericSkills,
  renderAgentsContent,
  renderInitialFeaturesIndex,
} from "../../src/lib/renderer.ts";
import type { ProjectConfig } from "../../src/lib/types.ts";

describe("generic docs, skills, and AGENTS.md renderer", () => {
  test("loads all 8 expected workflow skills with valid frontmatter", async () => {
    const skills = await loadGenericSkills();
    const names = skills.map((s) => s.name).sort();
    expect(names).toEqual([
      "harness-audit",
      "harness-close",
      "harness-discovery",
      "harness-onboard",
      "harness-prework",
      "harness-qa",
      "harness-verify",
      "harness-work",
    ]);
    for (const skill of skills) {
      expect(skill.description.length).toBeGreaterThan(20);
      expect(skill.content.startsWith("---\n")).toBe(true);
    }
  });

  test("loads generic operating docs", async () => {
    const docs = await loadGenericDocs();
    const names = docs.map((d) => d.name).sort();
    expect(names).toEqual([
      "evidence-spec.md",
      "feature-map-spec.md",
      "harness-evidence-gaps.md",
      "operating-model.md",
    ]);
    // Tool content must be LF-normalized regardless of the platform's git checkout settings,
    // so files written to target repos (and their manifest hashes) stay platform-independent.
    expect(docs.every((d) => !d.content.includes("\r"))).toBe(true);
  });

  test("renderInitialFeaturesIndex emits LF-normalized content", async () => {
    const content = await renderInitialFeaturesIndex("sample-project");
    expect(content).toContain("sample-project");
    expect(content).not.toContain("\r");
  });

  test("renders AGENTS.md deterministically with zero leftover template placeholders", async () => {
    const rtk = await Bun.file(path.join(getHarnessToolRoot(), "templates", "RTK.md")).text();
    const skills = await loadGenericSkills();
    const config: ProjectConfig = {
      schemaVersion: 1,
      projectName: "sample-project",
      languages: ["TypeScript", "SQL"],
      tracker: {
        provider: "Plane",
        interface: "rest",
        workspace: "acme-ws",
        project: "SAMPLE",
        teams: ["ACME"],
        baseUrl: "https://plane.example.com/api/v1",
        authEnv: ["PLANE_API_KEY"],
        operations: {
          read: "curl -sH 'X-API-Key: $PLANE_API_KEY' https://plane.example.com/api/v1/issues/<id>",
        },
        notes: "Use REST API because no MCP is installed.",
      },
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
    expect(renderedA).toContain("Plane");
    expect(renderedA).toContain("via `rest`");
    expect(renderedA).toContain("workspace `acme-ws`");
    expect(renderedA).toContain("teams `ACME`");
    expect(renderedA).toContain("SAMPLE");
    expect(renderedA).toContain("PLANE_API_KEY");
    expect(renderedA).toContain("Operation `read`");
    expect(renderedA).toContain("Use REST API because no MCP is installed.");
    expect(renderedA).toContain("Widget");
    expect(renderedA).toContain("Shell Discipline (RTK)");
    expect(renderedA).toContain("harness-discovery");
    expect(renderedA).toContain("harness-work");
  });
});
