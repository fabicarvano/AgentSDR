import { dueForReview, runSyncStep, type ConnectionsSyncState, type RelationsPage, type StepResult } from "./syncStep";

/**
 * What the job decides for one LinkedIn account in one tick, with every
 * outside thing (Unipile, the database, the clock of working hours) passed in:
 * the part that protects the account is testable without any of them.
 */
export type AccountToSync = {
  id: string;
  /** The account's id in Unipile. */
  linkedinId: string;
  status: "CONNECTED" | "DISCONNECTED";
  state: ConnectionsSyncState;
};

export type SyncAccountDeps = {
  /** Whether `now` is inside this account's working hours. */
  withinHours: boolean;
  random: () => number;
  fetchPage: (linkedinId: string, cursor: string | null) => Promise<RelationsPage>;
  saveStep: (result: StepResult) => Promise<void>;
  saveState: (state: ConnectionsSyncState) => Promise<void>;
};

export type SyncAccountOutcome = "paused" | "outside-hours" | "not-due" | "page" | "failed";

export async function syncAccount(account: AccountToSync, now: Date, deps: SyncAccountDeps): Promise<SyncAccountOutcome> {
  // A disconnected account pauses: no request, and its list is kept.
  if (account.status !== "CONNECTED") return "paused";

  // A week-old list is marked for review even outside the hours, so it starts at the next opening.
  const state = dueForReview(account.state, now);
  if (state !== account.state) await deps.saveState(state);

  if (!deps.withinHours) return "outside-hours";

  // At most one page, and nothing is retried after a failure: the step stops by itself.
  const result = await runSyncStep(state, now, {
    fetchPage: (cursor) => deps.fetchPage(account.linkedinId, cursor),
    random: deps.random,
  });
  if (result.state === state) return "not-due";
  await deps.saveStep(result);
  return result.state.status === "failed" ? "failed" : "page";
}
