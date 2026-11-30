import { describe, expect, test } from "bun:test";
import { effectiveColumnType } from "./value-types";

describe("effectiveColumnType of a function column", () => {
  const fn = (actionKey: string) => ({
    type: "enrichment" as const,
    config: { integrationKey: "agentservice", actionKey, handlerKey: "", inputs: {}, outputs: {}, connectionId: "" },
  });

  test("is the value type of its main result", () => {
    expect(effectiveColumnType(fn("normalize-phone"))).toBe("text");
    expect(effectiveColumnType(fn("normalize-email"))).toBe("email");
  });

  test("a provider enrichment, or an unknown action, keeps its storage type", () => {
    expect(effectiveColumnType({ type: "enrichment", config: { ...fn("x").config, integrationKey: "apollo" } })).toBe("enrichment");
    expect(effectiveColumnType(fn("gone"))).toBe("enrichment");
  });
});
