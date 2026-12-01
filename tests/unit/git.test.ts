import { describe, expect, test } from "bun:test";
import { applyExcludeBlock, stripExcludeBlock } from "../../src/lib/git.ts";
import { EXCLUDE_MARKER_END, EXCLUDE_MARKER_START } from "../../src/lib/types.ts";

describe("git exclude block management", () => {
  test("inserts managed block into empty file with leading slashes", () => {
    const out = applyExcludeBlock("", ["AGENTS.md", "RTK.md", "/.harness/"]);
    expect(out).toBe(
      `${EXCLUDE_MARKER_START}\n/AGENTS.md\n/RTK.md\n/.harness/\n${EXCLUDE_MARKER_END}\n`,
    );
  });

  test("preserves existing user exclude rules and is idempotent", () => {
    const existing = "# user excludes\n*.local\n.env.secret\n";
    const first = applyExcludeBlock(existing, ["/AGENTS.md", "/.harness/"]);
    const second = applyExcludeBlock(first, ["/AGENTS.md", "/.harness/"]);

    expect(first).toBe(second);
    expect(first).toContain("# user excludes\n*.local\n.env.secret\n");
    expect(first).toContain("/AGENTS.md\n/.harness/");
  });

  test("replaces an existing managed block in place without duplicating markers", () => {
    const existing = [
      "*.log",
      "",
      EXCLUDE_MARKER_START,
      "/AGENTS.md",
      EXCLUDE_MARKER_END,
      "",
      "custom/",
      "",
    ].join("\n");

    const updated = applyExcludeBlock(existing, ["/RTK.md", "/.harness/"]);
    expect(updated.match(new RegExp(EXCLUDE_MARKER_START, "g"))?.length).toBe(1);
    expect(updated).toContain("*.log");
    expect(updated).toContain("custom/");
    expect(updated).toContain("/RTK.md\n/.harness/");
    expect(updated).not.toContain("/AGENTS.md");
  });

  test("strips managed block cleanly while keeping surrounding user rules", () => {
    const existing = [
      "*.log",
      "",
      EXCLUDE_MARKER_START,
      "/AGENTS.md",
      "/.harness/",
      EXCLUDE_MARKER_END,
      "",
      "scratch/",
      "",
    ].join("\n");

    const { content, removed } = stripExcludeBlock(existing);
    expect(removed).toBe(true);
    expect(content).toBe("*.log\n\nscratch/\n");
  });
});
