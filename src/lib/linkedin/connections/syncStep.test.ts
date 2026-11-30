import { describe, expect, test } from "bun:test";
import {
  BACKOFF_FIRST_MS,
  BACKOFF_NEXT_MS,
  MAX_CURSOR_RESTARTS,
  MAX_INITIAL_FAILURES,
  PAGE_DELAY_MAX_MS,
  PAGE_DELAY_MIN_MS,
  REVIEW_AFTER_MS,
  RelationsCursorInvalidError,
  RelationsRateLimitError,
  RelationsServerError,
  dueForReview,
  runSyncStep,
  slugsFromRelations,
  type ConnectionsSyncState,
  type RelationsPage,
} from "./syncStep";

const NOW = new Date("2026-12-01T12:00:00Z");
const at = (ms: number) => new Date(NOW.getTime() + ms);

function state(over: Partial<ConnectionsSyncState> = {}): ConnectionsSyncState {
  return { status: "pending", cursor: null, failures: 0, startedAt: null, syncedAt: null, nextAt: null, ...over };
}

/** A fetcher that records every cursor it was asked for. */
function fetcher(result: RelationsPage | Error) {
  const calls: (string | null)[] = [];
  return {
    calls,
    fetchPage: async (cursor: string | null) => {
      calls.push(cursor);
      if (result instanceof Error) throw result;
      return result;
    },
  };
}

describe("slugsFromRelations", () => {
  test("keeps the slug of each public profile URL and counts the items it cannot use", () => {
    const out = slugsFromRelations([
      { public_profile_url: "https://www.linkedin.com/in/Ana-Lima/" },
      { public_profile_url: "https://www.linkedin.com/in/ACoAABxyz1234567890abcdefgh" },
      { public_profile_url: null },
      {},
      { public_profile_url: "https://br.linkedin.com/in/bruno-reis?x=1" },
    ]);
    expect(out.slugs).toEqual(["ana-lima", "bruno-reis"]);
    expect(out.skipped).toBe(3);
  });
});

describe("runSyncStep", () => {
  test("never fetches for an account that did not ask for the list", async () => {
    const f = fetcher({ slugs: ["x"], skipped: 0, nextCursor: null });
    const out = await runSyncStep(state({ status: "not_requested" }), NOW, { ...f, random: () => 0 });
    expect(f.calls).toEqual([]);
    expect(out.state.status).toBe("not_requested");
  });

  test("does not fetch before the next allowed time", async () => {
    const f = fetcher({ slugs: ["x"], skipped: 0, nextCursor: null });
    const s = state({ status: "running", cursor: "c1", startedAt: at(-1000), nextAt: at(60_000) });
    const out = await runSyncStep(s, NOW, { ...f, random: () => 0 });
    expect(f.calls).toEqual([]);
    expect(out.state).toEqual(s);
    expect(out.seen).toEqual([]);
  });

  test("a first run starts at the beginning and keeps the cursor for the next page, spaced irregularly", async () => {
    const f = fetcher({ slugs: ["a", "b"], skipped: 1, nextCursor: "c2" });
    const out = await runSyncStep(state(), NOW, { ...f, random: () => 0 });
    expect(f.calls).toEqual([null]);
    expect(out.state.status).toBe("running");
    expect(out.state.cursor).toBe("c2");
    expect(out.state.startedAt).toEqual(NOW);
    expect(out.seen).toEqual(["a", "b"]);
    expect(out.completed).toBe(false);
    expect(out.state.nextAt).toEqual(at(PAGE_DELAY_MIN_MS));

    const late = await runSyncStep(state(), NOW, { ...fetcher({ slugs: [], skipped: 0, nextCursor: "c" }), random: () => 1 });
    expect(late.state.nextAt).toEqual(at(PAGE_DELAY_MAX_MS));
  });

  test("a page with no cursor completes the load", async () => {
    const f = fetcher({ slugs: ["z"], skipped: 0, nextCursor: null });
    const s = state({ status: "running", cursor: "c9", startedAt: at(-3_600_000), failures: 1, nextAt: at(-1) });
    const out = await runSyncStep(s, NOW, { ...f, random: () => 0 });
    expect(f.calls).toEqual(["c9"]);
    expect(out.completed).toBe(true);
    expect(out.state).toEqual({
      status: "completed", cursor: null, failures: 0, startedAt: at(-3_600_000), syncedAt: NOW, nextAt: null,
    });
    expect(out.seen).toEqual(["z"]);
  });

  test.each([
    ["429", new RelationsRateLimitError()],
    ["500", new RelationsServerError()],
    ["an unknown error", new Error("socket hang up")],
  ])("stops at once on %s: one request, cursor kept, long wait", async (_label, error) => {
    const f = fetcher(error);
    const s = state({ status: "running", cursor: "c5", startedAt: at(-1000), nextAt: at(-1) });
    const out = await runSyncStep(s, NOW, { ...f, random: () => 0 });
    expect(f.calls).toEqual(["c5"]);
    expect(out.state.status).toBe("failed");
    expect(out.state.cursor).toBe("c5");
    expect(out.state.failures).toBe(1);
    expect(out.state.nextAt).toEqual(at(BACKOFF_FIRST_MS));
    expect(out.seen).toEqual([]);
    expect(out.completed).toBe(false);
  });

  test("a second failure waits longer", async () => {
    const f = fetcher(new RelationsRateLimitError());
    const s = state({ status: "failed", cursor: "c5", failures: 1, startedAt: at(-1000), nextAt: at(-1) });
    const out = await runSyncStep(s, NOW, { ...f, random: () => 0 });
    expect(out.state.failures).toBe(2);
    expect(out.state.nextAt).toEqual(at(BACKOFF_NEXT_MS));
  });

  test("after a failure it resumes from the saved cursor and keeps the original start", async () => {
    const f = fetcher({ slugs: ["q"], skipped: 0, nextCursor: "c6" });
    const s = state({ status: "failed", cursor: "c5", failures: 1, startedAt: at(-86_400_000), nextAt: at(-1) });
    const out = await runSyncStep(s, NOW, { ...f, random: () => 0 });
    expect(f.calls).toEqual(["c5"]);
    expect(out.state.status).toBe("running");
    expect(out.state.cursor).toBe("c6");
    expect(out.state.startedAt).toEqual(at(-86_400_000));
    // A page read from the saved cursor is progress: the failures that came before it no longer count.
    expect(out.state.failures).toBe(0);
  });

  test("a page read in the middle of a pass clears the failures: only failures in a row count", async () => {
    const f = fetcher({ slugs: ["q"], skipped: 0, nextCursor: "c4" });
    const s = state({ status: "running", cursor: "c3", failures: 2, startedAt: at(-1000), nextAt: at(-1) });
    const out = await runSyncStep(s, NOW, { ...f, random: () => 0 });
    expect(out.state.failures).toBe(0);
  });

  test("the first page of a pass does not clear them: a cursor refused again and again cannot hide behind page one", async () => {
    const f = fetcher({ slugs: ["q"], skipped: 0, nextCursor: "c2" });
    const s = state({ status: "running", cursor: null, failures: MAX_CURSOR_RESTARTS, startedAt: at(-1000), nextAt: at(-1) });
    const out = await runSyncStep(s, NOW, { ...f, random: () => 0 });
    expect(f.calls).toEqual([null]);
    expect(out.state.failures).toBe(MAX_CURSOR_RESTARTS);
  });

  test("a rate limit after many good pages is one failure, not the third", async () => {
    const f = fetcher(new RelationsRateLimitError());
    // Two cursor restarts early on, then dozens of pages read (which cleared the count), then one 429.
    const s = state({ status: "running", cursor: "c40", failures: 0, startedAt: at(-1000), nextAt: at(-1) });
    const out = await runSyncStep(s, NOW, { ...f, random: () => 0 });
    expect(out.state.failures).toBe(1);
    expect(out.state.nextAt).toEqual(at(BACKOFF_FIRST_MS));
  });

  test("an expired cursor restarts the pass from the beginning, without a second request now, and counts as a failure", async () => {
    const f = fetcher(new RelationsCursorInvalidError());
    const s = state({ status: "failed", cursor: "old", failures: 1, startedAt: at(-86_400_000), nextAt: at(-1) });
    const out = await runSyncStep(s, NOW, { ...f, random: () => 0 });
    expect(f.calls).toEqual(["old"]);
    expect(out.state.status).toBe("running");
    expect(out.state.cursor).toBeNull();
    expect(out.state.startedAt).toEqual(NOW);
    expect(out.state.failures).toBe(2);
    expect(out.state.nextAt).toEqual(at(PAGE_DELAY_MIN_MS));
    expect(out.seen).toEqual([]);
  });

  test("a cursor that keeps being refused stops the loop: after the restarts allowed it fails and backs off", async () => {
    const f = fetcher(new RelationsCursorInvalidError());
    const s = state({ status: "running", cursor: "again", failures: MAX_CURSOR_RESTARTS, startedAt: at(-1000), nextAt: at(-1) });
    const out = await runSyncStep(s, NOW, { ...f, random: () => 0 });
    expect(f.calls).toEqual(["again"]);
    expect(out.state.status).toBe("failed");
    expect(out.state.failures).toBe(MAX_CURSOR_RESTARTS + 1);
    expect(out.state.nextAt).toEqual(at(BACKOFF_NEXT_MS));
    // The refused cursor is thrown away: kept, it would be stale (and refused again) when the wait is over.
    expect(out.state.cursor).toBeNull();
    expect(out.state.startedAt).toEqual(NOW);
  });

  test("after that wait the pass starts from the beginning instead of asking for the refused cursor again", async () => {
    const f = fetcher({ slugs: ["a"], skipped: 0, nextCursor: "c2" });
    const failed = state({ status: "failed", cursor: null, failures: MAX_CURSOR_RESTARTS + 1, startedAt: at(-BACKOFF_NEXT_MS), nextAt: at(-1) });
    const out = await runSyncStep(failed, NOW, { ...f, random: () => 0 });
    expect(f.calls).toEqual([null]);
    expect(out.state.status).toBe("running");
    expect(out.state.cursor).toBe("c2");
  });

  test("a rate limit with a good cursor still keeps that cursor", async () => {
    const f = fetcher(new RelationsRateLimitError());
    const s = state({ status: "running", cursor: "good", failures: MAX_CURSOR_RESTARTS, startedAt: at(-1000), nextAt: at(-1) });
    const out = await runSyncStep(s, NOW, { ...f, random: () => 0 });
    expect(out.state.status).toBe("failed");
    expect(out.state.cursor).toBe("good");
  });
});

describe("dueForReview", () => {
  test("a completed list older than a week goes back to pending and keeps its date", () => {
    const s = state({ status: "completed", syncedAt: at(-REVIEW_AFTER_MS - 1) });
    const out = dueForReview(s, NOW);
    expect(out.status).toBe("pending");
    expect(out.cursor).toBeNull();
    expect(out.syncedAt).toEqual(s.syncedAt);
  });

  test("a recent list, or one that never asked, is left alone", () => {
    const recent = state({ status: "completed", syncedAt: at(-REVIEW_AFTER_MS + 60_000) });
    expect(dueForReview(recent, NOW)).toEqual(recent);
    const never = state({ status: "not_requested" });
    expect(dueForReview(never, NOW)).toEqual(never);
  });
});

test("three failed attempts without ever completing is the limit before a cell turns into an error", () => {
  expect(MAX_INITIAL_FAILURES).toBe(3);
});
