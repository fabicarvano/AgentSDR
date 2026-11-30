import { describe, expect, test } from "bun:test";
import { accountChoice, enrichmentRequestBody, type EnrichmentDraft } from "./enrichmentDialogState";

const plain = {};
const withAccount = { accountParam: { kind: "linkedin-account" as const, key: "linkedinAccountId" } };
const ana = { id: "a", name: "Ana Lima" };
const bruno = { id: "b", name: "Bruno Reis" };

describe("accountChoice", () => {
  test("a function that asks for no account has nothing to choose", () => {
    expect(accountChoice(plain, [ana, bruno], "")).toEqual({ needed: false, showPicker: false, effectiveId: null });
  });

  test("with no account linked it needs one and offers none", () => {
    expect(accountChoice(withAccount, [], "")).toEqual({ needed: true, showPicker: false, effectiveId: null });
  });

  test("with one account the picker stays hidden and that account is used", () => {
    expect(accountChoice(withAccount, [ana], "")).toEqual({ needed: true, showPicker: false, effectiveId: "a" });
  });

  test("with several accounts the picker shows and nothing is chosen until the person picks", () => {
    expect(accountChoice(withAccount, [ana, bruno], "")).toEqual({ needed: true, showPicker: true, effectiveId: null });
    expect(accountChoice(withAccount, [ana, bruno], "b")).toEqual({ needed: true, showPicker: true, effectiveId: "b" });
  });

  test("a pick that is no longer among the accounts counts as no pick", () => {
    expect(accountChoice(withAccount, [ana, bruno], "gone")).toEqual({ needed: true, showPicker: true, effectiveId: null });
  });
});

describe("enrichmentRequestBody and the account", () => {
  const draft: EnrichmentDraft = {
    integrationKey: "agentservice",
    actionKey: "linkedin-first-connection",
    connectionId: "",
    inputs: { profile: "c_url" },
    outputs: new Set<string>(),
    autoRun: true,
    runInBatches: false,
    conditionEnabled: false,
    runCondition: "",
    delayEnabled: false,
    delaySeconds: 30,
  };

  test("carries the chosen account under the key the function asks for", () => {
    const body = enrichmentRequestBody({ ...draft, params: { linkedinAccountId: "b" } });
    expect(body.params).toEqual({ linkedinAccountId: "b" });
  });

  test("sends no settings when there are none", () => {
    expect(enrichmentRequestBody(draft).params).toBeUndefined();
  });
});
