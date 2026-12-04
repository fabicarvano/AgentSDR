export type RemoveAccountOutcome =
  | { kind: "removed" }
  | { kind: "removed_local_only" }
  | { kind: "unipile_error"; error: unknown };

/**
 * Removes a LinkedIn account: first from Unipile, then from AgentSDR.
 *
 * - Unipile not connected here (no credentials): nothing can be asked of it, so
 *   the account is removed locally only. This is how an expired or orphaned
 *   account gets out of the list.
 * - Any other Unipile failure keeps the row: if the account is still alive
 *   there, the next sync would bring it back, so the person is asked to retry.
 */
export async function removeAccount(deps: {
  deleteRemote: () => Promise<void>;
  deleteLocal: () => Promise<void>;
  isNotConnectedError: (error: unknown) => boolean;
}): Promise<RemoveAccountOutcome> {
  let localOnly = false;
  try {
    await deps.deleteRemote();
  } catch (error) {
    if (!deps.isNotConnectedError(error)) return { kind: "unipile_error", error };
    localOnly = true;
  }
  await deps.deleteLocal();
  return localOnly ? { kind: "removed_local_only" } : { kind: "removed" };
}
