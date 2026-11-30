import {
  defaultOutputKeys,
  extraOutputs,
  getIntegrationAction,
  integrationDefinitions,
  isFunctionKey,
} from "@/lib/integrations/catalog";
import type { IntegrationActionDefinition } from "@/lib/integrations/types";

/** "function": no catalog and no account step, opened on one action from Add column, Functions. */
export type EnrichmentDialogMode = "integration" | "function";

export type InitialAction = { integrationKey: string; actionKey: string };

/**
 * The mode the dialog runs in. A saved column decides by its own action, so a column created before functions
 * existed opens as a function too; a new column follows the action it was opened on. An action that is no
 * longer in the registry has no screen of its own to open: that falls back to the provider flow.
 */
export function dialogMode(
  saved: InitialAction | null | undefined,
  initialAction: InitialAction | null | undefined,
): EnrichmentDialogMode {
  const target = saved ?? initialAction;
  if (!target || !isFunctionKey(target.integrationKey)) return "integration";
  return getIntegrationAction(target.integrationKey, target.actionKey) ? "function" : "integration";
}

/**
 * What the dialog shows when it opens on a new column: the catalog on the first provider, or the given action.
 * An action that is not in the registry falls back to the catalog.
 */
export function initialSelection(
  initialAction: InitialAction | null | undefined,
): { integrationKey: string; actionKey: string | null } {
  if (initialAction && getIntegrationAction(initialAction.integrationKey, initialAction.actionKey)) {
    return { integrationKey: initialAction.integrationKey, actionKey: initialAction.actionKey };
  }
  return { integrationKey: integrationDefinitions()[0]?.key ?? "", actionKey: null };
}

/** Outputs ticked on a new column. A provider starts with none, a function with its defaults. */
export function initialOutputs(
  action: Pick<IntegrationActionDefinition, "outputs" | "defaultOutputs"> | null | undefined,
  mode: EnrichmentDialogMode,
): string[] {
  return action && mode === "function" ? defaultOutputKeys(action) : [];
}

/**
 * The outputs a function offers as columns: its extras. The main result is the function column itself, so it is
 * not offered, unless this column already has a column for it (created before functions showed their result):
 * that one stays listed so it can be seen and is never dropped by an edit.
 */
export function listedOutputs<T extends { key: string }>(
  action: { outputs: T[] },
  mode: EnrichmentDialogMode,
  createdKeys: Iterable<string> = [],
): T[] {
  if (mode !== "function") return action.outputs;
  const created = new Set(createdKeys);
  const extras = new Set(extraOutputs(action).map((output) => output.key));
  return action.outputs.filter((output) => extras.has(output.key) || created.has(output.key));
}

export type EnrichmentDraft = {
  integrationKey: string;
  actionKey: string;
  columnId?: string;
  /** "" for a function, which has no account: the server uses the organization's own connection. */
  connectionId: string;
  /** Input key to column key. An unmapped input ("") is left out of the request. */
  inputs: Record<string, string>;
  outputs: Iterable<string>;
  autoRun: boolean;
  runInBatches: boolean;
  conditionEnabled: boolean;
  runCondition: string;
  delayEnabled: boolean;
  delaySeconds: number;
  afterColumnId?: string;
  beforeColumnId?: string;
  /** What a function asks for besides its columns: the LinkedIn account, by id, under the key its definition names. */
  params?: Record<string, string>;
};

/** The LinkedIn accounts the dialog may offer: connected ones, by id and the name shown. */
export type AccountOption = { id: string; name: string };

/**
 * The account a new column of a function will work on. The picker shows only
 * when there is a real choice (more than one account); a single account is
 * used without asking; none means the function cannot be saved. A pick that is
 * no longer among the accounts counts as no pick.
 */
export function accountChoice(
  action: Pick<IntegrationActionDefinition, "accountParam">,
  accounts: readonly AccountOption[],
  pickedId: string,
): { needed: boolean; showPicker: boolean; effectiveId: string | null } {
  if (!action.accountParam) return { needed: false, showPicker: false, effectiveId: null };
  if (accounts.length === 0) return { needed: true, showPicker: false, effectiveId: null };
  if (accounts.length === 1) return { needed: true, showPicker: false, effectiveId: accounts[0]!.id };
  return { needed: true, showPicker: true, effectiveId: accounts.some((account) => account.id === pickedId) ? pickedId : null };
}

/** The body of POST/PATCH /api/grid/tables/:id/enrichments. */
export function enrichmentRequestBody(draft: EnrichmentDraft) {
  return {
    integrationKey: draft.integrationKey,
    actionKey: draft.actionKey,
    columnId: draft.columnId,
    // Only for a function that asks for settings: every other request keeps the body it always had.
    ...(draft.params ? { params: draft.params } : {}),
    connectionId: draft.connectionId || undefined,
    inputs: Object.fromEntries(Object.entries(draft.inputs).filter(([, columnKey]) => Boolean(columnKey))),
    selectedOutputs: [...draft.outputs],
    autoRun: draft.autoRun,
    runInBatches: draft.runInBatches,
    runCondition: draft.conditionEnabled ? draft.runCondition : undefined,
    delaySeconds: draft.delayEnabled ? draft.delaySeconds : 0,
    afterColumnId: draft.afterColumnId,
    beforeColumnId: draft.beforeColumnId,
  };
}
