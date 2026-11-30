import { PermanentRunError } from "@/lib/grid/runners/types";
import type { CellResult, PendingCellResult } from "@/lib/grid/types";
import { classifyFirstConnection, type FirstConnectionErrorCode } from "@/lib/linkedin/connections/classify";
import type { ConnectionsSyncState } from "@/lib/linkedin/connections/syncStep";
import { mapConfiguredOutputs } from "../server/helpers";
import type { IntegrationActionContext } from "../server/types";

/**
 * "1st connection": whether the person behind a LinkedIn URL is a 1st-degree
 * connection of one of the organization's LinkedIn accounts. It only reads the
 * account's list kept in the database (src/lib/linkedin/connections/): no
 * request to Unipile or LinkedIn is made for a row.
 *
 * The cell holds a stable code (yes, no, no_linkedin, not_verifiable); the
 * label comes from an i18n key when it is shown.
 */

/** Checked again every 5 minutes while the first list is loading: a local read, with no request to Unipile. */
export const FIRST_CONNECTION_POLL_MS = 5 * 60_000;
/** Up to this much is added to each wait, so cells made together do not all ask again at the same instant. */
export const FIRST_CONNECTION_POLL_JITTER_MS = 60_000;

export type FirstConnectionDeps = {
  now: () => Date;
  /** 0 to 1; injected so the variation can be tested. */
  random: () => number;
  /** The account, only if it is the current organization's. */
  loadAccount: (accountId: string) => Promise<{ status: "CONNECTED" | "DISCONNECTED"; sync: ConnectionsSyncState } | null>;
  unipileConnected: () => Promise<boolean>;
  requestSync: (accountId: string) => Promise<void>;
  isInList: (accountId: string, slug: string) => Promise<boolean>;
};

const ERROR_MESSAGES: Record<FirstConnectionErrorCode, string> = {
  unipile_off: "Unipile is not connected. Connect it in Settings, LinkedIn.",
  account_unavailable: "The LinkedIn account is disconnected. Reconnect it in Settings, LinkedIn.",
  sync_failed: "Could not load this account's connections. Run the column again later.",
  timeout: "The connection list took too long to load. Run the column again later.",
};

function waitingSince(providerState: IntegrationActionContext["providerState"]): Date | null {
  const raw = providerState?.waitingSince;
  if (typeof raw !== "string") return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function runFirstConnection(
  context: Pick<IntegrationActionContext, "config" | "inputs" | "providerState">,
  deps: FirstConnectionDeps,
): Promise<CellResult | PendingCellResult> {
  const started = Date.now();
  const accountId = context.config.params?.linkedinAccountId;
  if (!accountId) throw new PermanentRunError("Choose a LinkedIn account for this column");

  const account = await deps.loadAccount(accountId);
  if (!account) throw new PermanentRunError("The LinkedIn account of this column is no longer available");

  const now = deps.now();
  const since = waitingSince(context.providerState);
  const outcome = await classifyFirstConnection({
    cell: context.inputs.profile,
    accountStatus: account.status,
    unipileConnected: await deps.unipileConnected(),
    sync: account.sync,
    waitingSince: since,
    now,
    isInList: (slug) => deps.isInList(accountId, slug),
  });

  if (outcome.kind === "error") throw new PermanentRunError(ERROR_MESSAGES[outcome.code]);

  if (outcome.kind === "pending") {
    // The first column for an account is what asks for its list; running one that somehow has not asked does.
    if (account.sync.status === "not_requested") await deps.requestSync(accountId);
    return {
      pending: true,
      state: { waitingSince: (since ?? now).toISOString() },
      pollAfterMs: FIRST_CONNECTION_POLL_MS + Math.round(deps.random() * FIRST_CONNECTION_POLL_JITTER_MS),
    };
  }

  const logical = { result: outcome.value };
  return {
    value: outcome.value,
    outputs: mapConfiguredOutputs(context.config, logical, logical),
    provider: "agentservice",
    outcome: "hit",
    costCents: 0,
    latencyMs: Date.now() - started,
    request: { inputKeys: Object.keys(context.inputs) },
    response: logical,
  };
}
