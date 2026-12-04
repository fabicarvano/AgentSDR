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

/**
 * True when Unipile answered 401 or 403: the saved API key was revoked or is
 * not valid any more, so nothing can be asked of Unipile with it. Treated like
 * "not connected" so an account is never stuck behind a dead key. The status
 * sits in different places depending on how the SDK raised the error.
 */
export function isCredentialsRejected(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { status?: unknown; body?: { status?: unknown }; response?: { status?: unknown } };
  return [e.status, e.body?.status, e.response?.status].some((status) => status === 401 || status === 403);
}
