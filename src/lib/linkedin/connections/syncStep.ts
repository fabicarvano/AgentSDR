import { connectionSlug } from "./slug";

/**
 * One step of the connection-list sync, with no database and no Unipile in it:
 * the caller reads the account's state, gives this a page fetcher, and stores
 * what comes back. One call fetches at most one page.
 */

export type ConnectionsSyncStatus = "not_requested" | "pending" | "running" | "completed" | "failed";

export type ConnectionsSyncState = {
  status: ConnectionsSyncStatus;
  /** Where the next page starts; null at the beginning of a pass. */
  cursor: string | null;
  /** Failed attempts since the list last completed (drives the back-off). */
  failures: number;
  /** When the current pass began (database clock). */
  startedAt: Date | null;
  /** When a pass last completed; null until the first one does. */
  syncedAt: Date | null;
  /** Earliest time the next page may be asked for. */
  nextAt: Date | null;
};

export type RelationsPage = {
  slugs: string[];
  /** Items with no usable public profile URL. */
  skipped: number;
  nextCursor: string | null;
};

/** Page spacing, back-off and review interval: starting values, to calibrate with a real probe. */
export const PAGE_DELAY_MIN_MS = 3 * 60_000;
export const PAGE_DELAY_MAX_MS = 8 * 60_000;
export const BACKOFF_FIRST_MS = 6 * 3_600_000;
export const BACKOFF_NEXT_MS = 24 * 3_600_000;
export const REVIEW_AFTER_MS = 7 * 24 * 3_600_000;
/** After this many failures without ever completing, a waiting cell becomes an error. */
export const MAX_INITIAL_FAILURES = 3;
/**
 * How many times a pass may start over because Unipile refused its cursor
 * before that counts as a plain failure (long wait). Each restart is a failure
 * too, so a cursor that is always refused cannot keep the account asking forever.
 */
export const MAX_CURSOR_RESTARTS = 2;

export class RelationsRateLimitError extends Error {
  constructor() {
    super("Unipile answered 429 for the relations list");
    this.name = "RelationsRateLimitError";
  }
}
export class RelationsServerError extends Error {
  constructor() {
    super("Unipile answered 5xx for the relations list");
    this.name = "RelationsServerError";
  }
}
/** The saved cursor is no longer accepted: the pass starts again from the beginning. */
export class RelationsCursorInvalidError extends Error {
  constructor() {
    super("Unipile no longer accepts the saved relations cursor");
    this.name = "RelationsCursorInvalidError";
  }
}

export type StepDeps = {
  fetchPage: (cursor: string | null) => Promise<RelationsPage>;
  /** 0 to 1; injected so the spacing can be tested. */
  random: () => number;
};

export type StepResult = {
  state: ConnectionsSyncState;
  /** Slugs seen on this page, to upsert. */
  seen: string[];
  /** The pass finished: the caller now settles who is no longer a connection. */
  completed: boolean;
};

/** The slugs of the items that carry a public profile URL, and how many did not. */
export function slugsFromRelations(items: ReadonlyArray<{ public_profile_url?: string | null }>): {
  slugs: string[];
  skipped: number;
} {
  const slugs: string[] = [];
  let skipped = 0;
  for (const item of items) {
    const slug = connectionSlug(item.public_profile_url);
    if (slug) slugs.push(slug);
    else skipped += 1;
  }
  return { slugs, skipped };
}

const pageDelay = (random: () => number) =>
  PAGE_DELAY_MIN_MS + Math.round(random() * (PAGE_DELAY_MAX_MS - PAGE_DELAY_MIN_MS));

function isDue(state: ConnectionsSyncState, now: Date): boolean {
  if (state.status === "pending") return true;
  if (state.status !== "running" && state.status !== "failed") return false;
  return !state.nextAt || state.nextAt.getTime() <= now.getTime();
}

export async function runSyncStep(state: ConnectionsSyncState, now: Date, deps: StepDeps): Promise<StepResult> {
  if (!isDue(state, now)) return { state, seen: [], completed: false };

  const fresh = state.status === "pending";
  const cursor = fresh ? null : state.cursor;
  const startedAt = fresh ? now : (state.startedAt ?? now);
  const after = (ms: number) => new Date(now.getTime() + ms);

  let page: RelationsPage;
  try {
    page = await deps.fetchPage(cursor);
  } catch (error) {
    if (error instanceof RelationsCursorInvalidError && state.failures < MAX_CURSOR_RESTARTS) {
      return {
        state: {
          ...state,
          status: "running",
          cursor: null,
          startedAt: now,
          failures: state.failures + 1,
          nextAt: after(pageDelay(deps.random)),
        },
        seen: [],
        completed: false,
      };
    }
    // A refused cursor is not worth keeping: after hours of waiting it would
    // still be refused, and the pass would never start over.
    const refused = error instanceof RelationsCursorInvalidError;
    return {
      state: {
        ...state,
        status: "failed",
        cursor: refused ? null : cursor,
        startedAt: refused ? now : startedAt,
        failures: state.failures + 1,
        nextAt: after(state.failures === 0 ? BACKOFF_FIRST_MS : BACKOFF_NEXT_MS),
      },
      seen: [],
      completed: false,
    };
  }

  if (page.nextCursor === null) {
    return {
      state: { status: "completed", cursor: null, failures: 0, startedAt, syncedAt: now, nextAt: null },
      seen: page.slugs,
      completed: true,
    };
  }
  return {
    state: {
      ...state,
      status: "running",
      cursor: page.nextCursor,
      startedAt,
      // A page read from a saved cursor is progress: earlier failures stop counting, so "failures" means failures
      // in a row. The first page of a pass does not clear them, or a cursor refused again and again would loop.
      failures: cursor !== null ? 0 : state.failures,
      nextAt: after(pageDelay(deps.random)),
    },
    seen: page.slugs,
    completed: false,
  };
}

/** A completed list older than a week is read again. Until it finishes, the old list keeps answering. */
export function dueForReview(state: ConnectionsSyncState, now: Date): ConnectionsSyncState {
  if (state.status !== "completed" || !state.syncedAt) return state;
  if (now.getTime() - state.syncedAt.getTime() <= REVIEW_AFTER_MS) return state;
  return { ...state, status: "pending", cursor: null, nextAt: null };
}
