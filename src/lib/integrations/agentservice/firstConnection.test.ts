import { describe, expect, test } from "bun:test";
import type { ConnectionsSyncState } from "@/lib/linkedin/connections/syncStep";
import type { EnrichmentConfig } from "@/lib/grid/types";
import {
  FIRST_CONNECTION_POLL_JITTER_MS,
  FIRST_CONNECTION_POLL_MS,
  runFirstConnection,
  type FirstConnectionDeps,
} from "./firstConnection";

const NOW = new Date("2026-12-10T12:00:00Z");
const sync = (over: Partial<ConnectionsSyncState> = {}): ConnectionsSyncState => ({
  status: "completed", cursor: null, failures: 0, startedAt: null, syncedAt: new Date("2026-12-09T00:00:00Z"), nextAt: null, ...over,
});

function config(over: Partial<EnrichmentConfig> = {}): EnrichmentConfig {
  return {
    integrationKey: "agentservice",
    actionKey: "linkedin-first-connection",
    handlerKey: "agentservice.linkedinFirstConnection",
    inputs: { profile: { source: "column", columnKey: "c_url" } },
    outputs: {},
    connectionId: "virtual",
    params: { linkedinAccountId: "acc1" },
    ...over,
  };
}

function harness(over: Partial<FirstConnectionDeps> = {}) {
  const requested: string[] = [];
  const deps: FirstConnectionDeps = {
    now: () => NOW,
    random: () => 0,
    loadAccount: async () => ({ status: "CONNECTED", sync: sync() }),
    unipileConnected: async () => true,
    requestSync: async (id) => void requested.push(id),
    isInList: async (_account, slug) => slug === "ana-lima",
    ...over,
  };
  return { deps, requested };
}

const run = (h: ReturnType<typeof harness>, inputs: Record<string, unknown>, extra: Partial<Parameters<typeof runFirstConnection>[0]> = {}) =>
  runFirstConnection({ config: config(), inputs, providerState: null, ...extra }, h.deps);

describe("runFirstConnection", () => {
  test("a profile in the list gives yes, stored as a stable code", async () => {
    const out = await run(harness(), { profile: "https://www.linkedin.com/in/Ana-Lima/" });
    expect("pending" in out).toBe(false);
    expect((out as { value: unknown }).value).toBe("yes");
    expect((out as { provider: string }).provider).toBe("agentservice");
    expect((out as { costCents: number }).costCents).toBe(0);
  });

  test.each([
    ["https://www.linkedin.com/in/bruno-reis", "no"],
    ["", "no_linkedin"],
    ["Ana Lima", "not_verifiable"],
    ["https://www.linkedin.com/sales/lead/ACwAAB1234567890abcdefgh", "not_verifiable"],
  ])("%p gives %p", async (profile, expected) => {
    const out = await run(harness(), { profile });
    expect((out as { value: unknown }).value).toBe(expected);
  });

  test("the answer is also placed in the extra column when the person kept one", async () => {
    const out = await run(harness(), { profile: "https://www.linkedin.com/in/ana-lima" }, { config: config({ outputs: { result: "c_extra" } }) });
    expect((out as { outputs: Record<string, unknown> }).outputs).toEqual({ c_extra: "yes" });
  });

  test("the account comes from the column's own settings and is the one looked up", async () => {
    const asked: string[] = [];
    const h = harness({ loadAccount: async (id) => (asked.push(id), { status: "CONNECTED", sync: sync() }) });
    await run(h, { profile: "https://www.linkedin.com/in/ana-lima" }, { config: config({ params: { linkedinAccountId: "acc2" } }) });
    expect(asked).toEqual(["acc2"]);
  });

  test("a column with no account chosen cannot run", async () => {
    await expect(run(harness(), { profile: "x" }, { config: config({ params: undefined }) })).rejects.toThrow(/account/i);
  });

  test("an account that is gone cannot run", async () => {
    const h = harness({ loadAccount: async () => null });
    await expect(run(h, { profile: "https://www.linkedin.com/in/ana-lima" })).rejects.toThrow(/no longer available/i);
  });

  describe("before the first list is finished", () => {
    const never = (over: Partial<ConnectionsSyncState> = {}) => sync({ status: "running", syncedAt: null, ...over });

    test("a profile waits: processing, checked again later, with when it began to wait", async () => {
      const h = harness({ loadAccount: async () => ({ status: "CONNECTED", sync: never() }) });
      const out = await run(h, { profile: "https://www.linkedin.com/in/ana-lima" });
      expect(out).toEqual({ pending: true, state: { waitingSince: NOW.toISOString() }, pollAfterMs: FIRST_CONNECTION_POLL_MS });
    });

    test("cells made together do not all ask again at the same instant: the wait varies", async () => {
      const h = harness({ random: () => 1, loadAccount: async () => ({ status: "CONNECTED", sync: never() }) });
      const out = await run(h, { profile: "https://www.linkedin.com/in/ana-lima" });
      expect((out as { pollAfterMs: number }).pollAfterMs).toBe(FIRST_CONNECTION_POLL_MS + FIRST_CONNECTION_POLL_JITTER_MS);
    });

    test("the start of the wait is kept between runs", async () => {
      const since = "2026-12-08T00:00:00.000Z";
      const h = harness({ loadAccount: async () => ({ status: "CONNECTED", sync: never() }) });
      const out = await run(h, { profile: "https://www.linkedin.com/in/ana-lima" }, { providerState: { waitingSince: since } });
      expect(out).toEqual({ pending: true, state: { waitingSince: since }, pollAfterMs: FIRST_CONNECTION_POLL_MS });
    });

    test("an empty cell does not wait for the list", async () => {
      const h = harness({ loadAccount: async () => ({ status: "CONNECTED", sync: never() }) });
      const out = await run(h, { profile: "" });
      expect((out as { value: unknown }).value).toBe("no_linkedin");
      expect(h.requested).toEqual([]);
    });

    test("an account that never asked for its list asks for it now", async () => {
      const h = harness({ loadAccount: async () => ({ status: "CONNECTED", sync: never({ status: "not_requested" }) }) });
      await run(h, { profile: "https://www.linkedin.com/in/ana-lima" });
      expect(h.requested).toEqual(["acc1"]);
    });

    test("an account whose list is already coming does not ask again", async () => {
      const h = harness({ loadAccount: async () => ({ status: "CONNECTED", sync: never({ status: "pending" }) }) });
      await run(h, { profile: "https://www.linkedin.com/in/ana-lima" });
      expect(h.requested).toEqual([]);
    });

    test("with a finished list, Unipile turned off or a disconnected account keep answering from it", async () => {
      const off = harness({ unipileConnected: async () => false });
      expect(((await run(off, { profile: "https://www.linkedin.com/in/ana-lima" })) as { value: unknown }).value).toBe("yes");
      const gone = harness({ loadAccount: async () => ({ status: "DISCONNECTED", sync: sync() }) });
      expect(((await run(gone, { profile: "https://www.linkedin.com/in/ana-lima" })) as { value: unknown }).value).toBe("yes");
    });

    test.each([
      ["Unipile turned off", { unipileConnected: async () => false, loadAccount: async () => ({ status: "CONNECTED" as const, sync: never() }) }, /unipile/i],
      ["a disconnected account", { loadAccount: async () => ({ status: "DISCONNECTED" as const, sync: never() }) }, /disconnected|reconnect/i],
      ["three failed attempts", { loadAccount: async () => ({ status: "CONNECTED" as const, sync: never({ status: "failed", failures: 3 }) }) }, /run the column again/i],
    ])("%s is a permanent error", async (_label, override, message) => {
      const h = harness(override);
      await expect(run(h, { profile: "https://www.linkedin.com/in/ana-lima" })).rejects.toThrow(message);
    });
  });

  test("the answer never comes from a request to Unipile: only the local list is asked", async () => {
    const calls: string[] = [];
    const h = harness({ isInList: async (account, slug) => (calls.push(`${account}:${slug}`), true) });
    await run(h, { profile: "https://www.linkedin.com/in/ana-lima" });
    expect(calls).toEqual(["acc1:ana-lima"]);
  });
});
