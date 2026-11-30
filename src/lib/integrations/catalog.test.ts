import { describe, expect, test } from "bun:test";
import {
  INTEGRATIONS,
  defaultOutputKeys,
  extraOutputs,
  getIntegration,
  functionDefinitions,
  getIntegrationAction,
  integrationDefinitions,
  integrationKind,
  isFunctionKey,
  mainOutput,
  validateInputValue,
} from "./catalog";

describe("validateInputValue textOrNumber", () => {
  test("accepts text and finite numbers", () => {
    expect(validateInputValue("textOrNumber", "(21) 98654-5481")).toBeNull();
    expect(validateInputValue("textOrNumber", 21986545481)).toBeNull();
  });

  test("refuses NaN, Infinity and other shapes", () => {
    expect(validateInputValue("textOrNumber", Number.NaN)).not.toBeNull();
    expect(validateInputValue("textOrNumber", Number.POSITIVE_INFINITY)).not.toBeNull();
    expect(validateInputValue("textOrNumber", { phone: "1" })).not.toBeNull();
    expect(validateInputValue("textOrNumber", true)).not.toBeNull();
  });
});

describe("integration kind", () => {
  test("AgentService is the only function and every provider is an integration", () => {
    expect(functionDefinitions().map((definition) => definition.key)).toEqual(["agentservice"]);
    for (const definition of INTEGRATIONS) {
      expect(integrationKind(definition)).toBe(definition.key === "agentservice" ? "function" : "integration");
    }
  });

  test("the two lists split the registry without losing or repeating a definition", () => {
    const integrations = integrationDefinitions().map((definition) => definition.key);
    const functions = functionDefinitions().map((definition) => definition.key);
    expect(integrations.length).toBeGreaterThan(0);
    expect(integrations.filter((key) => functions.includes(key))).toEqual([]);
    expect([...integrations, ...functions].sort()).toEqual(INTEGRATIONS.map((definition) => definition.key).sort());
  });

  test("a function stays in the registry, so saved columns and the runner still resolve it", () => {
    expect(INTEGRATIONS.some((definition) => definition.key === "agentservice")).toBe(true);
    expect(getIntegrationAction("agentservice", "normalize-phone")).not.toBeNull();
  });

  test("isFunctionKey is false for a provider, an unknown key and no key", () => {
    expect(isFunctionKey("agentservice")).toBe(true);
    expect(isFunctionKey("apollo")).toBe(false);
    expect(isFunctionKey("not-a-key")).toBe(false);
    expect(isFunctionKey(undefined)).toBe(false);
  });
});

describe("function outputs", () => {
  const output = (key: string) => ({ key, name: key, columnType: "text" as const });
  const outputs = [output("a"), output("b"), output("c")];

  test("the main result is the first output and the rest are extras", () => {
    expect(mainOutput({ outputs })?.key).toBe("a");
    expect(extraOutputs({ outputs }).map((o) => o.key)).toEqual(["b", "c"]);
    expect(mainOutput({ outputs: [] })).toBeNull();
    expect(extraOutputs({ outputs: [output("a")] })).toEqual([]);
  });

  test("no extra is ticked unless the action declares one, and never the main result", () => {
    expect(defaultOutputKeys({ outputs })).toEqual([]);
    expect(defaultOutputKeys({ outputs, defaultOutputs: ["c", "a", "gone"] })).toEqual(["c"]);
  });

  test("every AgentService function has a main result, and the name one still offers first and last name", () => {
    for (const action of getIntegration("agentservice")!.actions) expect(mainOutput(action)).not.toBeNull();
    const name = getIntegrationAction("agentservice", "normalize-name")!;
    expect(mainOutput(name)?.key).toBe("firstName");
    expect(defaultOutputKeys(name)).toEqual(["lastName"]);
  });
});
