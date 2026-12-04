import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { EnrichmentConfig } from "@/lib/grid/types";
import { PermanentRunError, RetryableRunError } from "@/lib/grid/runners/types";
import { valueAtJsonPointer } from "@/lib/grid/json-pointer";
import { getIntegrationAction } from "../catalog";
import { getIntegrationActionHandler } from "../server/registry";
import { CNPJ_FIELDS } from "./definition";
import { nullsToEmpty, runCnpjLookup } from "./actions";
import type { Gate } from "./sources";

const MINHA_RECEITA = JSON.parse(readFileSync(join(import.meta.dir, "__fixtures__", "minhareceita-33000167000101.json"), "utf8"));
const BASES = { primary: "https://primary.test", fallback: "https://reserve.test" };
const noGate: Gate = { run: (task) => task() };
const GATES = { minhareceita: noGate, brasilapi: noGate };

const action = getIntegrationAction("cnpj", "lookup-cnpj")!;

function context(cnpj: unknown, outputs: Record<string, string> = {}) {
  return {
    config: { outputs } as unknown as EnrichmentConfig,
    action,
    inputs: { cnpj },
    credentials: {},
    connectionId: "virtual",
    timeoutMs: 30_000,
  };
}

function fakeFetch(replies: Array<{ status: number; body?: unknown }>) {
  const calls: string[] = [];
  const fetchFake = (async (input: string | URL | Request) => {
    calls.push(String(input));
    const reply = replies.shift();
    if (!reply) throw new Error("unexpected call");
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  }) as typeof fetch;
  return { deps: { fetch: fetchFake, gates: GATES, baseUrls: BASES }, calls };
}

describe("cnpj catalog entry", () => {
  test("is the provider CNPJ, with no account and one action whose handler is registered", () => {
    expect(action.handlerKey).toBe("cnpj.lookup");
    expect(getIntegrationActionHandler("cnpj.lookup")).not.toBeNull();
  });

  test("share capital is a currency column and the list columns show as Found", () => {
    expect(action.outputs.find((output) => output.key === "capital_social")?.columnType).toBe("currency");
    expect(action.outputs.find((output) => output.key === "capital_social")?.currency).toBe("BRL");
    expect(action.listsAsFound).toBe(true);
    // Other providers keep showing their lists as JSON until each one opts in.
    expect(getIntegrationAction("snov", "profile-by-email")?.listsAsFound).toBeUndefined();
  });

  test("the outputs are the 48 fields of the record", () => {
    expect(action.outputs.map((output) => output.key)).toEqual(CNPJ_FIELDS.map((field) => field.key));
  });

  test("the input takes a text or number column and is not allowed to be empty", () => {
    const input = action.inputs[0]!;
    expect(input.acceptedColumnTypes).toEqual(["text", "number"]);
    expect(input.required).toBe(true);
    expect(input.allowEmpty).toBeUndefined();
  });
});

describe("runCnpjLookup", () => {
  test("Found: the cell says Found, the request names the source and the answer is the whole record", async () => {
    const { deps, calls } = fakeFetch([{ status: 200, body: MINHA_RECEITA }]);
    const result = await runCnpjLookup(context("33.000.167/0001-01"), deps);
    expect(result.value).toBe("Found");
    expect(result.outcome).toBe("hit");
    expect(result.provider).toBe("cnpj");
    expect(result.costCents).toBe(0);
    expect(calls).toEqual(["https://primary.test/33000167000101"]);
    expect(result.request).toEqual({
      action: "cnpj.lookup",
      inputKeys: ["cnpj"],
      source: "minhareceita",
      url: "https://primary.test/33000167000101",
    });
    const response = result.response as Record<string, unknown>;
    expect(Object.keys(response)).toHaveLength(48);
    expect(response.razao_social).toBe("PETROLEO BRASILEIRO S A PETROBRAS");
  });

  test("the request tells the reserve when the reserve answered", async () => {
    const { deps } = fakeFetch([{ status: 503 }, { status: 503 }, { status: 200, body: MINHA_RECEITA }]);
    const result = await runCnpjLookup(context("33000167000101"), deps);
    expect((result.request as { source: string }).source).toBe("brasilapi");
  });

  test("Not found: 404 gives Not found / miss and no output values", async () => {
    const { deps } = fakeFetch([{ status: 404 }]);
    const result = await runCnpjLookup(context("33000167000101", { razao_social: "col_a" }), deps);
    expect(result.value).toBe("Not found");
    expect(result.outcome).toBe("miss");
    expect(result.outputs).toEqual({ col_a: null });
  });

  test("a field of the root becomes a column value", async () => {
    const { deps } = fakeFetch([{ status: 200, body: MINHA_RECEITA }]);
    const result = await runCnpjLookup(context("33000167000101", { razao_social: "col_a", capital_social: "col_b" }), deps);
    expect(result.outputs).toEqual({ col_a: "PETROLEO BRASILEIRO S A PETROBRAS", col_b: 205431960000 });
  });

  test("a field inside an item of the list of partners becomes a column value, one column per partner", async () => {
    const { deps } = fakeFetch([{ status: 200, body: MINHA_RECEITA }]);
    const result = await runCnpjLookup(
      context("33000167000101", {
        "response:/socios/0/nome_socio": "col_a",
        "response:/socios/1/nome_socio": "col_b",
        "response:/cnaes_secundarios/0/descricao": "col_c",
      }),
      deps,
    );
    const partners = MINHA_RECEITA.qsa as Array<{ nome_socio: string }>;
    expect(result.outputs).toEqual({
      col_a: partners[0]!.nome_socio,
      col_b: partners[1]!.nome_socio,
      col_c: MINHA_RECEITA.cnaes_secundarios[0].descricao,
    });
    // The panel resolves the same pointers on the stored answer.
    expect(valueAtJsonPointer(result.response, "/socios/1/nome_socio")).toBe(partners[1]!.nome_socio);
  });

  test("null and empty text show as empty, never as the word null", async () => {
    const { deps } = fakeFetch([{ status: 200, body: MINHA_RECEITA }]);
    const result = await runCnpjLookup(context("33000167000101"), deps);
    const response = result.response as Record<string, unknown>;
    expect(response.email).toBe("");
    expect(response.pais).toBe("");
    expect(JSON.stringify(response)).not.toContain("null");
    expect((response.socios as Array<Record<string, unknown>>)[0]!.pais).toBe("");
  });

  test("an invalid CNPJ is an error with no call to any source", async () => {
    const { deps, calls } = fakeFetch([]);
    for (const bad of ["33000167000102", "123", "abc", "00000000000000", 12345, { cnpj: 1 }, null]) {
      await expect(runCnpjLookup(context(bad), deps)).rejects.toBeInstanceOf(PermanentRunError);
    }
    expect(calls).toHaveLength(0);
  });

  test("an alphanumeric CNPJ, in lower case and masked, is looked up in upper case without punctuation", async () => {
    const { deps, calls } = fakeFetch([{ status: 404 }]);
    const result = await runCnpjLookup(context("12.abc.345/01de-35"), deps);
    expect(result.value).toBe("Not found");
    expect(calls).toEqual(["https://primary.test/12ABC34501DE35"]);
  });

  test("a number cell gets its leading zeros back before the lookup", async () => {
    const { deps, calls } = fakeFetch([{ status: 404 }]);
    await runCnpjLookup(context(191), deps);
    expect(calls).toEqual(["https://primary.test/00000000000191"]);
  });

  test("both sources down is a retryable error that says so", async () => {
    const { deps } = fakeFetch([{ status: 500 }, { status: 500 }, { status: 503 }, { status: 503 }]);
    const error = await runCnpjLookup(context("33000167000101"), deps).catch((caught) => caught);
    expect(error).toBeInstanceOf(RetryableRunError);
    expect((error as Error).message).toContain("Both CNPJ sources are unavailable");
  });

  test("a refusal of the main source is a permanent error", async () => {
    const { deps } = fakeFetch([{ status: 400 }]);
    await expect(runCnpjLookup(context("33000167000101"), deps)).rejects.toBeInstanceOf(PermanentRunError);
  });
});

describe("nullsToEmpty", () => {
  test("replaces null at any depth and leaves the rest alone", () => {
    expect(nullsToEmpty({ a: null, b: [null, { c: null, d: 0 }], e: false, f: "x" })).toEqual({ a: "", b: ["", { c: "", d: 0 }], e: false, f: "x" });
  });
});
