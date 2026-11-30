import { describe, expect, test } from "bun:test";
import { enrichmentNamesFrom, type NameLookup } from "./enrichmentNames";

const action = { key: "normalize-cnpj", outputs: [{ key: "cnpj" }, { key: "isValid" }] };

function lookup(messages: Record<string, string>): NameLookup {
  const t = (key: string) => messages[key] ?? key;
  return Object.assign(t, { has: (key: string) => key in messages });
}

describe("enrichmentNamesFrom", () => {
  test("reads the action and output names from the catalog", () => {
    const t = lookup({
      "agentservice.actions.normalize-cnpj.name": "Normalizar CNPJ",
      "agentservice.actions.normalize-cnpj.outputs.cnpj.name": "CNPJ normalizado",
      "agentservice.actions.normalize-cnpj.outputs.isValid.name": "CNPJ válido",
    });
    expect(enrichmentNamesFrom(t, "agentservice", action)).toEqual({
      action: "Normalizar CNPJ",
      outputs: { cnpj: "CNPJ normalizado", isValid: "CNPJ válido" },
    });
  });

  test("leaves out what the catalog does not have, so the English name stays", () => {
    const t = lookup({ "agentservice.actions.normalize-cnpj.outputs.cnpj.name": "CNPJ normalizado" });
    expect(enrichmentNamesFrom(t, "agentservice", action)).toEqual({
      outputs: { cnpj: "CNPJ normalizado" },
    });
  });

  test("returns nothing for an integration the catalog does not know", () => {
    expect(enrichmentNamesFrom(lookup({}), "apollo", action)).toEqual({ outputs: {} });
  });
});

describe("enrichmentNamesFrom, a column named after an account", () => {
  const first = { key: "linkedin-first-connection", outputs: [{ key: "result" }] };
  /** Like next-intl: {placeholders} are filled from the values given. */
  function withValues(messages: Record<string, string>): NameLookup {
    const t = (key: string, values?: Record<string, string>) =>
      (messages[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => values?.[name] ?? `{${name}}`);
    return Object.assign(t, { has: (key: string) => key in messages });
  }
  const t = withValues({
    "agentservice.actions.linkedin-first-connection.name": "1ª conexão",
    "agentservice.actions.linkedin-first-connection.columnName": "1ª conexão - {account}",
  });

  test("the column name carries the account, in the language of whoever creates it", () => {
    expect(enrichmentNamesFrom(t, "agentservice", first, { account: "Ana Lima" }).action).toBe("1ª conexão - Ana Lima");
  });

  test("without an account the plain action name stays", () => {
    expect(enrichmentNamesFrom(t, "agentservice", first).action).toBe("1ª conexão");
  });

  test("an action with no account-based name keeps its plain name even when an account is given", () => {
    const plain = withValues({ "agentservice.actions.normalize-cnpj.name": "Normalizar CNPJ" });
    expect(enrichmentNamesFrom(plain, "agentservice", action, { account: "Ana Lima" }).action).toBe("Normalizar CNPJ");
  });

  test("the account name is used as it is: it is the person's data, not text to translate", () => {
    expect(enrichmentNamesFrom(t, "agentservice", first, { account: "{account} & Co" }).action).toBe("1ª conexão - {account} & Co");
  });
});
