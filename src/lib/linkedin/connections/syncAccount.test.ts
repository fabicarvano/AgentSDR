import { describe, expect, test } from "bun:test";
import { syncAccount, type AccountToSync } from "./syncAccount";
import { REVIEW_AFTER_MS, RelationsRateLimitError, type ConnectionsSyncState, type RelationsPage, type StepResult } from "./syncStep";

const NOW = new Date("2026-12-01T12:00:00Z");
const at = (ms: number) => new Date(NOW.getTime() + ms);

function account(over: Partial<AccountToSync> = {}, state: Partial<ConnectionsSyncState> = {}): AccountToSync {
  return {
    id: "acc1",
    linkedinId: "unipile-acc1",
    status: "CONNECTED",
    state: { status: "running", cursor: "c1", failures: 0, startedAt: at(-1000), syncedAt: null, nextAt: at(-1), ...state },
    ...over,
  };
}

/** Records everything the orchestration does, with no database and no Unipile. */
function harness(page: RelationsPage | Error = { slugs: ["a"], skipped: 0, nextCursor: "c2" }) {
  const fetched: { account: string; cursor: string | null }[] = [];
  const saved: StepResult[] = [];
  const states: ConnectionsSyncState[] = [];
  return {
    fetched,
    saved,
    states,
    deps: (withinHours: boolean) => ({
      withinHours,
      random: () => 0,
      fetchPage: async (linkedinId: string, cursor: string | null) => {
        fetched.push({ account: linkedinId, cursor });
        if (page instanceof Error) throw page;
        return page;
      },
      saveStep: async (result: StepResult) => void saved.push(result),
      saveState: async (state: ConnectionsSyncState) => void states.push(state),
    }),
  };
}

describe("syncAccount", () => {
  test("an account that is not connected pauses: nothing is asked, nothing is changed", async () => {
    const h = harness();
    const out = await syncAccount(account({ status: "DISCONNECTED" }), NOW, h.deps(true));
    expect(out).toBe("paused");
    expect(h.fetched).toEqual([]);
    expect(h.saved).toEqual([]);
    expect(h.states).toEqual([]);
  });

  test("outside the working hours nothing is asked", async () => {
    const h = harness();
    expect(await syncAccount(account(), NOW, h.deps(false))).toBe("outside-hours");
    expect(h.fetched).toEqual([]);
    expect(h.saved).toEqual([]);
  });

  test("outside the working hours a list that is due for review is still marked, so it starts at the next opening", async () => {
    const h = harness();
    const stale = account({}, { status: "completed", cursor: null, syncedAt: at(-REVIEW_AFTER_MS - 1), nextAt: null });
    expect(await syncAccount(stale, NOW, h.deps(false))).toBe("outside-hours");
    expect(h.fetched).toEqual([]);
    expect(h.states.map((s) => s.status)).toEqual(["pending"]);
  });

  test("an account that never asked is left alone", async () => {
    const h = harness();
    const out = await syncAccount(account({}, { status: "not_requested", cursor: null }), NOW, h.deps(true));
    expect(out).toBe("not-due");
    expect(h.fetched).toEqual([]);
    expect(h.saved).toEqual([]);
  });

  test("a due account asks for exactly one page, with its own Unipile id and its saved cursor, and stores the result", async () => {
    const h = harness();
    const out = await syncAccount(account(), NOW, h.deps(true));
    expect(out).toBe("page");
    expect(h.fetched).toEqual([{ account: "unipile-acc1", cursor: "c1" }]);
    expect(h.saved).toHaveLength(1);
    expect(h.saved[0]!.seen).toEqual(["a"]);
    expect(h.saved[0]!.state.cursor).toBe("c2");
  });

  test("a 429 stops after that one request and is stored as a failure", async () => {
    const h = harness(new RelationsRateLimitError());
    const out = await syncAccount(account(), NOW, h.deps(true));
    expect(out).toBe("failed");
    expect(h.fetched).toHaveLength(1);
    expect(h.saved[0]!.state.status).toBe("failed");
    expect(h.saved[0]!.state.cursor).toBe("c1");
  });

  test("a review that is due and inside the hours starts at once, from the beginning, in the same tick", async () => {
    const h = harness({ slugs: ["z"], skipped: 0, nextCursor: null });
    const stale = account({}, { status: "completed", cursor: null, syncedAt: at(-REVIEW_AFTER_MS - 1), nextAt: null });
    const out = await syncAccount(stale, NOW, h.deps(true));
    expect(out).toBe("page");
    expect(h.states.map((s) => s.status)).toEqual(["pending"]);
    expect(h.fetched).toEqual([{ account: "unipile-acc1", cursor: null }]);
    expect(h.saved[0]!.completed).toBe(true);
  });
});
