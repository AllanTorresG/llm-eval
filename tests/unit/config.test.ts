import { describe, expect, it } from "bun:test";
import { assertProjectConfig } from "../../src/lib/types.ts";

const base = {
  schemaVersion: 1,
  projectName: "sample",
  commands: {},
  verification: { commands: [] },
  glossary: {},
};

describe("assertProjectConfig tracker configuration", () => {
  it("parses a full tracker-agnostic config (e.g. Plane over REST/HTTP)", () => {
    const config = assertProjectConfig({
      ...base,
      tracker: {
        provider: " plane ",
        interface: "rest",
        workspace: "acme",
        project: "WFM",
        teams: ["WFM2", " ", 7, "PAY"],
        baseUrl: "https://plane.example.com/api/v1",
        authEnv: ["PLANE_API_KEY", " "],
        operations: {
          read: 'curl -sH "X-API-Key: $PLANE_API_KEY" $BASE/work-items/<id>/',
          empty: "   ",
        },
        notes: "Inspect states before moving a work item.",
      },
    });
    expect(config.tracker).toEqual({
      provider: "plane",
      interface: "rest",
      workspace: "acme",
      project: "WFM",
      teams: ["WFM2", "PAY"],
      baseUrl: "https://plane.example.com/api/v1",
      authEnv: ["PLANE_API_KEY"],
      operations: {
        read: 'curl -sH "X-API-Key: $PLANE_API_KEY" $BASE/work-items/<id>/',
      },
      notes: "Inspect states before moving a work item.",
    });
  });

  it("migrates a legacy linear config into tracker", () => {
    const config = assertProjectConfig({
      ...base,
      linear: { teams: ["WFM2", " ", 7, "PAY"], project: "Benefits" },
    });
    expect(config.tracker).toEqual({
      provider: "linear",
      interface: "mcp",
      teams: ["WFM2", "PAY"],
      project: "Benefits",
      authEnv: [],
      operations: {},
    });
    expect(config).not.toHaveProperty("linear");
  });

  it("migrates a legacy plane config into tracker", () => {
    const config = assertProjectConfig({
      ...base,
      plane: { workspaceSlug: "acme", projectSlug: "OLD" },
    });
    expect(config.tracker).toEqual({
      provider: "plane",
      interface: "mcp",
      workspace: "acme",
      project: "OLD",
      teams: [],
      authEnv: [],
      operations: {},
    });
    expect(config).not.toHaveProperty("plane");
  });

  it("defaults to an empty tracker when omitted", () => {
    const config = assertProjectConfig(base);
    expect(config.tracker).toEqual({
      teams: [],
      authEnv: [],
      operations: {},
    });
  });

  it("rejects non-object tracker or tracker.operations values", () => {
    expect(() => assertProjectConfig({ ...base, tracker: "plane" })).toThrow(
      "tracker must be an object",
    );
    expect(() =>
      assertProjectConfig({ ...base, tracker: { provider: "jira", operations: "curl" } }),
    ).toThrow("tracker.operations must be an object");
  });
});
