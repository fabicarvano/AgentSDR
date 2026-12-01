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
});
