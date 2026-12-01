import { describe, expect, test } from "bun:test";
import { AGENTSERVICE } from "./definition";

describe("AgentService definition", () => {
  test("every input accepts a blank cell, so an empty row gets an answer instead of an error", () => {
    for (const action of AGENTSERVICE.actions) {
      for (const input of action.inputs) expect(input.allowEmpty).toBe(true);
    }
  });

  test("it is offered as a function, in two groups", () => {
    expect(AGENTSERVICE.kind).toBe("function");
    const extract = AGENTSERVICE.actions.filter((action) => action.category === "extract").map((action) => action.key);
    expect(extract).toEqual(["site-domain", "company-domain-from-email", "linkedin-first-connection"]);
    for (const action of AGENTSERVICE.actions) expect(["normalize", "extract"]).toContain(action.category);
  });

  test("only the 1st connection function asks for a LinkedIn account, and it keeps its id under a stable key", () => {
    const withAccount = AGENTSERVICE.actions.filter((action) => action.accountParam);
    expect(withAccount.map((action) => action.key)).toEqual(["linkedin-first-connection"]);
    expect(withAccount[0]!.accountParam).toEqual({ kind: "linkedin-account", key: "linkedinAccountId" });
  });

  test("the 1st connection function takes one URL column and reads an empty cell as a result, not an error", () => {
    const action = AGENTSERVICE.actions.find((a) => a.key === "linkedin-first-connection")!;
    expect(action.inputs.map((input) => input.key)).toEqual(["profile"]);
    expect(action.inputs[0]).toMatchObject({ required: true, allowEmpty: true });
    expect(action.outputs.map((output) => output.key)).toEqual(["result"]);
    expect(action.implemented).toBe(true);
  });

  test("every default output is an output of its action", () => {
    for (const action of AGENTSERVICE.actions) {
      const keys = action.outputs.map((output) => output.key);
      for (const key of action.defaultOutputs ?? []) expect(keys).toContain(key);
    }
  });
});
