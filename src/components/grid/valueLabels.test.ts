import { describe, expect, test } from "bun:test";
import { valueLabelKey } from "./valueLabels";

const first = { integrationKey: "agentservice", actionKey: "linkedin-first-connection" };

describe("valueLabelKey", () => {
  test.each(["yes", "no", "no_linkedin", "not_verifiable"])("the stored code %p has a label key of its own", (code) => {
    expect(valueLabelKey(first, code)).toBe(`firstConnection.${code}`);
  });

  test.each([["maybe"], [""], [null], [undefined], [42], [true], [{ value: "yes" }]])(
    "%p is not one of the codes: it is shown as it is",
    (value) => {
      expect(valueLabelKey(first, value)).toBeNull();
    },
  );

  test("only the 1st connection function labels its values: another action keeps showing its raw text", () => {
    expect(valueLabelKey({ integrationKey: "agentservice", actionKey: "normalize-phone" }, "yes")).toBeNull();
    expect(valueLabelKey({ integrationKey: "hunter", actionKey: "linkedin-first-connection" }, "yes")).toBeNull();
  });

  test("a column with no action behind it has no labels", () => {
    expect(valueLabelKey(null, "yes")).toBeNull();
    expect(valueLabelKey(undefined, "yes")).toBeNull();
    expect(valueLabelKey({}, "yes")).toBeNull();
  });

  test("the Found / Not found status of any action has a label key; the stored word stays English", () => {
    for (const config of [first, { integrationKey: "cnpj", actionKey: "lookup-cnpj" }, { integrationKey: "snov", actionKey: "profile-by-email" }, null]) {
      expect(valueLabelKey(config, "Found")).toBe("status.found");
      expect(valueLabelKey(config, "Not found")).toBe("status.notFound");
    }
    expect(valueLabelKey({ integrationKey: "cnpj", actionKey: "lookup-cnpj" }, "found")).toBeNull();
  });
});
