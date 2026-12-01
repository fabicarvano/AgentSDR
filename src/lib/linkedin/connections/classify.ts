import { connectionSlug } from "./slug";
import { MAX_INITIAL_FAILURES, type ConnectionsSyncState } from "./syncStep";

import type { FirstConnectionValue } from "./values";

export type { FirstConnectionValue };

export type FirstConnectionErrorCode = "unipile_off" | "account_unavailable" | "sync_failed" | "timeout";

export type FirstConnectionOutcome =
  | { kind: "value"; value: FirstConnectionValue }
  /** The list is not finished for the first time: the cell stays processing. */
  | { kind: "pending" }
  | { kind: "error"; code: FirstConnectionErrorCode };

/** How long a cell may wait for the very first load of a list. */
export const FIRST_CONNECTION_WAIT_LIMIT_MS = 3 * 24 * 3_600_000;

export type ClassifyInput = {
  /** The value of the input column for this row. */
  cell: unknown;
  accountStatus: "CONNECTED" | "DISCONNECTED";
  unipileConnected: boolean;
  sync: ConnectionsSyncState;
  /** When this cell began waiting for the first load (carried between runs); null on the first run. */
  waitingSince: Date | null;
  now: Date;
  /** A local read of the account's list: no request to Unipile or LinkedIn. */
  isInList: (slug: string) => Promise<boolean>;
};

const isBlank = (cell: unknown) => cell === null || cell === undefined || (typeof cell === "string" && cell.trim() === "");

/**
 * The result for one row. Yes and no are only answered from a list that has
 * finished at least once: until then the cell waits (or fails for a reason
 * that will not go away), never answering "no" from an incomplete list. A
 * review in progress, a failed review, a disconnected account or Unipile turned
 * off do not take answers away: the last finished list keeps answering.
 */
export async function classifyFirstConnection(input: ClassifyInput): Promise<FirstConnectionOutcome> {
  if (isBlank(input.cell)) return { kind: "value", value: "no_linkedin" };

  const slug = typeof input.cell === "string" ? connectionSlug(input.cell) : null;
  if (!slug) return { kind: "value", value: "not_verifiable" };

  if (input.sync.syncedAt) {
    return { kind: "value", value: (await input.isInList(slug)) ? "yes" : "no" };
  }

  if (!input.unipileConnected) return { kind: "error", code: "unipile_off" };
  if (input.accountStatus !== "CONNECTED") return { kind: "error", code: "account_unavailable" };
  if (input.sync.failures >= MAX_INITIAL_FAILURES) return { kind: "error", code: "sync_failed" };
  if (input.waitingSince && input.now.getTime() - input.waitingSince.getTime() > FIRST_CONNECTION_WAIT_LIMIT_MS) {
    return { kind: "error", code: "timeout" };
  }
  return { kind: "pending" };
}
