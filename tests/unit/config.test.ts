import { describe, expect, it } from "bun:test";
import { assertProjectConfig } from "../../src/lib/types.ts";

const base = {
  schemaVersion: 1,
  projectName: "sample",
  commands: {},
  verification: { commands: [] },
  glossary: {},
};

describe("assertProjectConfig linear tracker", () => {
  it("keeps Linear team keys and project", () => {
    const config = assertProjectConfig({
      ...base,
      linear: { teams: ["WFM2", " ", 7, "PAY"], project: "Benefits" },
    });
    expect(config.linear).toEqual({ teams: ["WFM2", "PAY"], project: "Benefits" });
  });

  it("accepts an older config that still carries a legacy plane key", () => {
    const config = assertProjectConfig({ ...base, plane: { projectSlug: "OLD" } });
    expect(config.linear).toEqual({ teams: [], project: undefined });
    expect(config).not.toHaveProperty("plane");
  });

  it("rejects a non-object linear value", () => {
    expect(() => assertProjectConfig({ ...base, linear: "WFM2" })).toThrow(
      "linear must be an object",
    );
  });
});
