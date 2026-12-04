import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CNPJ_FIELDS } from "./definition";
import {
  CnpjRejectedError,
  CnpjUnavailableError,
  createGate,
  lookupCnpj,
  toCnpjRecord,
  type CnpjSource,
  type Gate,
} from "./sources";

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dir, "__fixtures__", name), "utf8")) as Record<string, unknown>;
const MINHA_RECEITA = fixture("minhareceita-33000167000101.json");
const BRASIL_API = fixture("brasilapi-33000167000101.json");

const BASES = { primary: "https://primary.test", fallback: "https://reserve.test" };
const CNPJ = "33000167000101";
const PRIMARY_URL = `${BASES.primary}/${CNPJ}`;
const RESERVE_URL = `${BASES.fallback}/api/cnpj/v1/${CNPJ}`;

const noGate: Gate = { run: (task) => task() };
const GATES: Record<CnpjSource, Gate> = { minhareceita: noGate, brasilapi: noGate };

type Reply = { status: number; body?: unknown } | "network" | "timeout";

/** A fetch that answers each URL from a script, in order, and remembers what was asked. */
function scripted(script: Record<string, Reply[]>) {
  const calls: string[] = [];
  const fetchFake = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    const reply = script[url]?.shift();
    if (!reply) throw new Error(`unexpected call to ${url}`);
    if (reply === "network") throw new TypeError("fetch failed");
    if (reply === "timeout") {
      const error = new Error("aborted");
      error.name = "AbortError";
      throw error;
    }
    void init;
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  }) as typeof fetch;
  return { fetch: fetchFake, calls };
}

const deps = (fetchFake: typeof fetch) => ({ fetch: fetchFake, gates: GATES, baseUrls: BASES });

describe("toCnpjRecord", () => {
  test("the two sources give the same object", () => {
    expect(toCnpjRecord(MINHA_RECEITA)).toEqual(toCnpjRecord(BRASIL_API));
  });

  test("has the 48 fields in order, the partners under socios and no qsa", () => {
    const record = toCnpjRecord(MINHA_RECEITA);
    expect(Object.keys(record)).toEqual(CNPJ_FIELDS.map((field) => field.key));
    expect(CNPJ_FIELDS).toHaveLength(48);
    expect("qsa" in record).toBe(false);
    expect((record.socios as unknown[]).length).toBe((MINHA_RECEITA.qsa as unknown[]).length);
  });

  test("lists stay lists, one item per element, with the partner's fields", () => {
    const record = toCnpjRecord(MINHA_RECEITA);
    expect(Array.isArray(record.socios)).toBe(true);
    expect(Array.isArray(record.cnaes_secundarios)).toBe(true);
    expect(Array.isArray(record.regime_tributario)).toBe(true);
    const first = (record.socios as Array<Record<string, unknown>>)[0]!;
    expect(first.nome_socio).toBe("ANGELICA GARCIA COBAS LAUREANO");
    expect(first.qualificacao_socio).toBe("Diretor");
    expect(first.data_entrada_sociedade).toBe("2025-07-29");
  });

  test("a missing field is null, a missing list is an empty list, the CNPJ stays text", () => {
    const record = toCnpjRecord({ cnpj: 191, razao_social: "ACME" });
    expect(record.nome_fantasia).toBeNull();
    expect(record.socios).toEqual([]);
    expect(record.cnaes_secundarios).toEqual([]);
    expect(record.cnpj).toBe("191");
  });

  test("a field the sources add later is kept after the known ones", () => {
    const record = toCnpjRecord({ ...MINHA_RECEITA, novo_campo: "x" });
    expect(Object.keys(record).at(-1)).toBe("novo_campo");
  });
});

describe("lookupCnpj", () => {
  test("found on the main source: the reserve is not asked", async () => {
    const { fetch: fetchFake, calls } = scripted({ [PRIMARY_URL]: [{ status: 200, body: MINHA_RECEITA }] });
    const result = await lookupCnpj(CNPJ, deps(fetchFake));
    expect(result.status).toBe("found");
    expect(result.source).toBe("minhareceita");
    expect(result.url).toBe(PRIMARY_URL);
    expect(calls).toEqual([PRIMARY_URL]);
  });

  test("404 on the main source is Not found, with no new attempt and no reserve", async () => {
    const { fetch: fetchFake, calls } = scripted({ [PRIMARY_URL]: [{ status: 404 }] });
    const result = await lookupCnpj(CNPJ, deps(fetchFake));
    expect(result).toEqual({ status: "notFound", source: "minhareceita", url: PRIMARY_URL });
    expect(calls).toEqual([PRIMARY_URL]);
  });

  for (const status of [429, 500, 502, 503]) {
    test(`${status} on the main source: two attempts, then the reserve`, async () => {
      const { fetch: fetchFake, calls } = scripted({
        [PRIMARY_URL]: [{ status }, { status }],
        [RESERVE_URL]: [{ status: 200, body: BRASIL_API }],
      });
      const result = await lookupCnpj(CNPJ, deps(fetchFake));
      expect(result.status).toBe("found");
      expect(result.source).toBe("brasilapi");
      expect(calls).toEqual([PRIMARY_URL, PRIMARY_URL, RESERVE_URL]);
    });
  }

  test("a main source that recovers on the second attempt does not call the reserve", async () => {
    const { fetch: fetchFake, calls } = scripted({ [PRIMARY_URL]: [{ status: 503 }, { status: 200, body: MINHA_RECEITA }] });
    const result = await lookupCnpj(CNPJ, deps(fetchFake));
    expect(result.source).toBe("minhareceita");
    expect(calls).toEqual([PRIMARY_URL, PRIMARY_URL]);
  });

  test("a timeout and a network error go to the reserve", async () => {
    for (const failure of ["timeout", "network"] as const) {
      const { fetch: fetchFake, calls } = scripted({
        [PRIMARY_URL]: [failure, failure],
        [RESERVE_URL]: [{ status: 200, body: BRASIL_API }],
      });
      const result = await lookupCnpj(CNPJ, deps(fetchFake));
      expect(result.source).toBe("brasilapi");
      expect(calls).toHaveLength(3);
    }
  });

  test("the reserve's 404 after a failure of the main source is Not found", async () => {
    const { fetch: fetchFake } = scripted({ [PRIMARY_URL]: [{ status: 500 }, { status: 500 }], [RESERVE_URL]: [{ status: 404 }] });
    expect(await lookupCnpj(CNPJ, deps(fetchFake))).toEqual({ status: "notFound", source: "brasilapi", url: RESERVE_URL });
  });

  test("both sources down: an unavailable error, after two attempts on each", async () => {
    const { fetch: fetchFake, calls } = scripted({
      [PRIMARY_URL]: [{ status: 500 }, { status: 500 }],
      [RESERVE_URL]: [{ status: 503 }, "timeout"],
    });
    await expect(lookupCnpj(CNPJ, deps(fetchFake))).rejects.toBeInstanceOf(CnpjUnavailableError);
    expect(calls).toHaveLength(4);
  });

  test("another 4xx on the main source is a refusal, with no reserve", async () => {
    const { fetch: fetchFake, calls } = scripted({ [PRIMARY_URL]: [{ status: 400 }] });
    await expect(lookupCnpj(CNPJ, deps(fetchFake))).rejects.toBeInstanceOf(CnpjRejectedError);
    expect(calls).toEqual([PRIMARY_URL]);
  });

  test("an answer that is not a record counts as the source being unavailable", async () => {
    const { fetch: fetchFake } = scripted({
      [PRIMARY_URL]: [{ status: 200, body: [] }, { status: 200, body: "x" }],
      [RESERVE_URL]: [{ status: 200, body: BRASIL_API }],
    });
    expect((await lookupCnpj(CNPJ, deps(fetchFake))).source).toBe("brasilapi");
  });

  test("a caller that gave up is not turned into a fallback and makes no call", async () => {
    const controller = new AbortController();
    controller.abort();
    const { fetch: fetchFake, calls } = scripted({ [PRIMARY_URL]: [{ status: 200, body: MINHA_RECEITA }] });
    await expect(lookupCnpj(CNPJ, { ...deps(fetchFake), signal: controller.signal })).rejects.toBeDefined();
    // A cell that was already cancelled calls nobody.
    expect(calls).toHaveLength(0);
  });
});

describe("time budget", () => {
  test("a main source that eats its half of the budget still leaves the reserve an attempt", async () => {
    const calls: string[] = [];
    const slowThenReserve = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url === PRIMARY_URL) {
        // Hangs until the attempt's own timeout aborts it.
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        });
      }
      return new Response(JSON.stringify(BRASIL_API), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await lookupCnpj(CNPJ, { ...deps(slowThenReserve), timeoutMs: 200, budgetMs: 500 });
    expect(result.source).toBe("brasilapi");
    // 500 ms budget, 200 ms kept for the reserve: the main source gets 300 ms, so one full attempt and a short one.
    // The scale is large on purpose: a loaded machine delays timers, and a 100 ms budget made this test flaky.
    expect(calls.filter((url) => url === PRIMARY_URL).length).toBeGreaterThanOrEqual(1);
    expect(calls.at(-1)).toBe(RESERVE_URL);
  });
});

describe("createGate", () => {
  test("never runs more than the limit at once", async () => {
    const gate = createGate(2, 0, async () => {});
    let active = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 8 }, () =>
        gate.run(async () => {
          active++;
          peak = Math.max(peak, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active--;
        }),
      ),
    );
    expect(peak).toBe(2);
  });

  test("spaces the starts of two calls by the minimum gap", async () => {
    const waits: number[] = [];
    const gate = createGate(2, 300, async (ms) => {
      waits.push(ms);
    });
    await Promise.all([gate.run(async () => 1), gate.run(async () => 2), gate.run(async () => 3)]);
    // The first starts at once; the next two are pushed 300 ms and 600 ms after it.
    expect(waits).toHaveLength(2);
    expect(waits[0]!).toBeGreaterThan(200);
    expect(waits[0]!).toBeLessThanOrEqual(300);
    expect(waits[1]!).toBeGreaterThan(500);
    expect(waits[1]!).toBeLessThanOrEqual(600);
  });

  test("a failing task frees its slot", async () => {
    const gate = createGate(1, 0, async () => {});
    await expect(gate.run(async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(await gate.run(async () => "ok")).toBe("ok");
  });
});
