import { describe, expect, test } from "bun:test";
import {
  bumpVersion,
  classifyBump,
  extractChangelogSection,
  groupSubjects,
  parseArgs,
  prependChangelog,
  renderChangelogSection,
} from "../../scripts/release.ts";

describe("release script logic", () => {
  test("classifyBump derives the bump from conventional commits", () => {
    expect(classifyBump([])).toBeNull();
    expect(classifyBump(["fix: typo"])).toBe("patch");
    expect(classifyBump(["docs: update readme", "chore: bump deps"])).toBe("patch");
    expect(classifyBump(["feat: new doctor check", "fix: typo"])).toBe("minor");
    expect(classifyBump(["feat(tracker)!: drop rest interface"])).toBe("major");
    expect(classifyBump(["fix: handle BREAKING CHANGE in legacy config"])).toBe("major");
    // major wins even when features are present
    expect(classifyBump(["feat: a", "feat(scope)!: b"])).toBe("major");
  });

  test("bumpVersion follows semver rules with optional v prefix", () => {
    expect(bumpVersion("0.1.0", "patch")).toBe("0.1.1");
    expect(bumpVersion("0.1.9", "minor")).toBe("0.2.0");
    expect(bumpVersion("v1.2.3", "minor")).toBe("1.3.0");
    expect(bumpVersion("1.2.3", "major")).toBe("2.0.0");
    expect(() => bumpVersion("not-semver", "patch")).toThrow(/semver/);
  });

  test("groupSubjects buckets commits into changelog sections", () => {
    const groups = groupSubjects([
      "feat: display receipts",
      "fix(cli): parse dir positional",
      "feat(api)!: drop legacy schema",
      "docs: explain release flow",
    ]);
    expect(groups.breaking).toEqual(["drop legacy schema"]);
    expect(groups.features).toEqual(["display receipts"]);
    expect(groups.fixes).toEqual(["parse dir positional"]);
    expect(groups.other).toEqual(["docs: explain release flow"]);
  });

  test("renderChangelogSection renders only non-empty groups", () => {
    const section = renderChangelogSection("0.2.0", "2026-12-07", {
      breaking: [],
      features: ["display receipts"],
      fixes: [],
      other: ["docs: x"],
    });
    expect(section).toContain("## v0.2.0 — 2026-12-07");
    expect(section).toContain("### Features");
    expect(section).toContain("- display receipts");
    expect(section).toContain("### Other");
    expect(section).not.toContain("### Breaking");
    expect(section).not.toContain("### Fixes");
  });

  test("prependChangelog creates the file and keeps older sections", () => {
    const created = prependChangelog(null, "## v0.2.0 — 2026-12-07\n\n### Features\n\n- x\n");
    expect(created.startsWith("# Changelog")).toBe(true);
    expect(created).toContain("## v0.2.0");

    const older = "# Changelog\n\n## v0.1.0 — 2026-11-01\n\n### Other\n\n- seed\n";
    const merged = prependChangelog(older, "## v0.2.0 — 2026-12-07\n");
    expect(merged.indexOf("v0.2.0")).toBeLessThan(merged.indexOf("v0.1.0"));
    expect(merged).toContain("## v0.1.0");
  });

  test("parseArgs accepts the documented flags", () => {
    const options = parseArgs(["--dry-run", "--yes", "--push", "--minor", "--skip-checks"]);
    expect(options).toEqual({
      dryRun: true,
      yes: true,
      push: true,
      gh: false,
      skipChecks: true,
      bumpOverride: "minor",
      help: false,
    });
    expect(parseArgs(["--gh"]).gh).toBe(true);
    expect(() => parseArgs(["--nope"])).toThrow(/Unknown option/);
  });

  test("extractChangelogSection pulls the section body for release notes", () => {
    const changelog = [
      "# Changelog",
      "",
      "## v0.2.0 — 2026-12-08",
      "",
      "### Features",
      "",
      "- new thing",
      "",
      "## v0.1.0 — 2026-12-07",
      "",
      "### Features",
      "",
      "- old thing",
      "",
    ].join("\n");
    expect(extractChangelogSection(changelog, "0.2.0")).toContain("- new thing");
    expect(extractChangelogSection(changelog, "0.2.0")).not.toContain("old thing");
    expect(extractChangelogSection(changelog, "0.1.0")).toContain("- old thing");
    expect(extractChangelogSection(changelog, "9.9.9")).toBeNull();
  });
});
