import { describe, expect, test } from "bun:test";
import {
  FIRST_CONNECTION_WAIT_LIMIT_MS,
  classifyFirstConnection,
  type ClassifyInput,
  type FirstConnectionOutcome,
  type FirstConnectionValue,
} from "./classify";
import { MAX_INITIAL_FAILURES, type ConnectionsSyncState } from "./syncStep";

const NOW = new Date("2026-12-10T12:00:00Z");
const at = (ms: number) => new Date(NOW.getTime() + ms);
const URL_IN = "https://www.linkedin.com/in/ana-lima";

const sync = (over: Partial<ConnectionsSyncState> = {}): ConnectionsSyncState => ({
  status: "completed", cursor: null, failures: 0, startedAt: at(-1000), syncedAt: at(-1000), nextAt: null, ...over,
});

function input(over: Partial<ClassifyInput> = {}): ClassifyInput & { asked: string[] } {
  const asked: string[] = [];
  return {
    cell: URL_IN,
    accountStatus: "CONNECTED",
    unipileConnected: true,
    sync: sync(),
    waitingSince: null,
    now: NOW,
    isInList: async (slug: string) => {
      asked.push(slug);
      return ["ana-lima"].includes(slug);
    },
    ...over,
    asked,
  } as ClassifyInput & { asked: string[] };
}

const value = (v: FirstConnectionValue): FirstConnectionOutcome => ({ kind: "value", value: v });

describe("classifyFirstConnection: the four results", () => {
  test("a profile in the list is yes", async () => {
    expect(await classifyFirstConnection(input())).toEqual(value("yes"));
  });

  test("a valid profile that is not in the list is no", async () => {
    expect(await classifyFirstConnection(input({ cell: "https://www.linkedin.com/in/bruno-reis" }))).toEqual(value("no"));
  });

  test.each([[null], [undefined], [""], ["   "]])("an empty cell (%p) is no LinkedIn", async (cell) => {
    expect(await classifyFirstConnection(input({ cell }))).toEqual(value("no_linkedin"));
  });

  test.each([
    ["Sales Navigator", "https://www.linkedin.com/sales/lead/ACwAAB1234567890abcdefgh"],
    ["a member URN", "https://www.linkedin.com/in/ACoAABxyz1234567890abcdefgh"],
    ["free text", "Ana Lima"],
    ["a bare slug", "ana-lima"],
    ["a number", 42],
    ["an object", { url: URL_IN }],
  ])("%s is not verifiable", async (_label, cell) => {
    expect(await classifyFirstConnection(input({ cell }))).toEqual(value("not_verifiable"));
  });

  test("the comparison uses the normalized slug: case, subdomain, query string and trailing slash do not matter", async () => {
    const i = input({ cell: "http://BR.linkedin.com/in/Ana-Lima/?trk=x" });
    expect(await classifyFirstConnection(i)).toEqual(value("yes"));
    expect(i.asked).toEqual(["ana-lima"]);
  });

  test("empty and not verifiable cells never touch the list", async () => {
    const empty = input({ cell: "" });
    const text = input({ cell: "Ana Lima" });
    await classifyFirstConnection(empty);
    await classifyFirstConnection(text);
    expect(empty.asked).toEqual([]);
    expect(text.asked).toEqual([]);
  });

  test("empty and not verifiable cells answer even when no load has completed", async () => {
    const never = sync({ status: "running", syncedAt: null });
    expect(await classifyFirstConnection(input({ cell: "", sync: never }))).toEqual(value("no_linkedin"));
    expect(await classifyFirstConnection(input({ cell: "Ana Lima", sync: never }))).toEqual(value("not_verifiable"));
  });
});

describe("classifyFirstConnection: never answers no from an incomplete list", () => {
  test.each(["not_requested", "pending", "running", "failed"] as const)("while the first load is %s the cell waits", async (status) => {
    const i = input({ sync: sync({ status, syncedAt: null, failures: status === "failed" ? 1 : 0 }) });
    expect(await classifyFirstConnection(i)).toEqual({ kind: "pending" });
    expect(i.asked).toEqual([]);
  });

  test("a weekly review in progress does not change the answers: the finished list still answers", async () => {
    const i = input({ sync: sync({ status: "running", syncedAt: at(-86_400_000) }) });
    expect(await classifyFirstConnection(i)).toEqual(value("yes"));
  });

  test("a failed review keeps answering from the last finished list", async () => {
    const i = input({ sync: sync({ status: "failed", failures: 2, syncedAt: at(-86_400_000) }) });
    expect(await classifyFirstConnection(i)).toEqual(value("yes"));
  });

  test("a disconnected account or Unipile turned off keeps answering from the list already there", async () => {
    expect(await classifyFirstConnection(input({ accountStatus: "DISCONNECTED" }))).toEqual(value("yes"));
    expect(await classifyFirstConnection(input({ unipileConnected: false }))).toEqual(value("yes"));
  });
});

describe("classifyFirstConnection: when waiting stops being right", () => {
  const first = (over: Partial<ClassifyInput> = {}) =>
    input({ sync: sync({ status: "running", syncedAt: null }), waitingSince: at(-3_600_000), ...over });

  test("Unipile turned off, with no list yet, is an error", async () => {
    expect(await classifyFirstConnection(first({ unipileConnected: false }))).toEqual({ kind: "error", code: "unipile_off" });
  });

  test("a disconnected account, with no list yet, is an error", async () => {
    expect(await classifyFirstConnection(first({ accountStatus: "DISCONNECTED" }))).toEqual({ kind: "error", code: "account_unavailable" });
  });

  test("failing three times without ever finishing is an error", async () => {
    const s = sync({ status: "failed", syncedAt: null, failures: MAX_INITIAL_FAILURES });
    expect(await classifyFirstConnection(first({ sync: s }))).toEqual({ kind: "error", code: "sync_failed" });
    const two = sync({ status: "failed", syncedAt: null, failures: MAX_INITIAL_FAILURES - 1 });
    expect(await classifyFirstConnection(first({ sync: two }))).toEqual({ kind: "pending" });
  });

  test("waiting more than three days is an error", async () => {
    const long = first({ waitingSince: at(-FIRST_CONNECTION_WAIT_LIMIT_MS - 1) });
    expect(await classifyFirstConnection(long)).toEqual({ kind: "error", code: "timeout" });
    const ok = first({ waitingSince: at(-FIRST_CONNECTION_WAIT_LIMIT_MS + 60_000) });
    expect(await classifyFirstConnection(ok)).toEqual({ kind: "pending" });
  });
});
