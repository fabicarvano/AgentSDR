import { describe, expect, test } from "bun:test";
import { buildEnrichmentConfig } from "./enrichmentConfig";

const base = {
  integrationKey: "agentservice",
  action: { key: "linkedin-first-connection", handlerKey: "agentservice.linkedinFirstConnection" },
  bindings: { profile: { source: "column" as const, columnKey: "c_url" } },
  outputKeys: new Map<string, string>(),
  connectionId: "virtual",
};

describe("buildEnrichmentConfig", () => {
  test("carries the settings of the column when it has any", () => {
    const config = buildEnrichmentConfig({ ...base, params: { linkedinAccountId: "acc-ana" } });
    expect(config.params).toEqual({ linkedinAccountId: "acc-ana" });
    expect(config.actionKey).toBe("linkedin-first-connection");
    expect(config.handlerKey).toBe("agentservice.linkedinFirstConnection");
  });

  test("a column without settings has no params key at all", () => {
    const config = buildEnrichmentConfig({ ...base });
    expect("params" in config).toBe(false);
  });

  test("an edit keeps the account chosen when the column was made: the previous settings are passed on", () => {
    const created = buildEnrichmentConfig({ ...base, params: { linkedinAccountId: "acc-ana" } });
    const edited = buildEnrichmentConfig({ ...base, params: created.params, runCondition: "  c_x != ''  ", delaySeconds: 5 });
    expect(edited.params).toEqual({ linkedinAccountId: "acc-ana" });
    expect(edited.runCondition).toBe("c_x != ''");
    expect(edited.delaySeconds).toBe(5);
  });

  test("the outputs and the run options are kept as before", () => {
    const config = buildEnrichmentConfig({
      ...base,
      outputKeys: new Map([["result", "c_result"]]),
      runInBatches: true,
      runCondition: "   ",
    });
    expect(config.outputs).toEqual({ result: "c_result" });
    expect(config.runInBatches).toBe(true);
    expect(config.runCondition).toBeUndefined();
  });
});
