/**
 * LinkedIn accounts of an organization that Unipile no longer lists.
 *
 * `seenIds` are the LinkedInAccount row ids the sync just matched or created,
 * so an account that came back under a new Unipile id (matched by username) is
 * still "seen". Only CONNECTED rows are returned: those are the ghosts that
 * stay selectable in campaigns, search and messages.
 */
export const staleAccountIds = (
  rows: ReadonlyArray<{ id: string; status: string }>,
  seenIds: ReadonlySet<string>,
): string[] => rows.filter((r) => r.status === "CONNECTED" && !seenIds.has(r.id)).map((r) => r.id);
