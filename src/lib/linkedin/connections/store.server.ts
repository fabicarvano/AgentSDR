import "server-only";

import { and, eq, inArray, lt, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { linkedInAccounts } from "@/lib/linkedin/schema";
import { currentOrganizationId, inOrg } from "@/lib/tenancy/scope";
import { linkedinAccountConnections as connections } from "./schema";
import type { ConnectionsSyncState, ConnectionsSyncStatus, StepResult } from "./syncStep";

/** A connection missing from this many full passes in a row is no longer one. */
export const MISSED_RUNS_BEFORE_REMOVAL = 2;

type AccountRow = typeof linkedInAccounts.$inferSelect;

export function toState(
  row: Pick<
    AccountRow,
    | "connectionsSyncStatus"
    | "connectionsSyncCursor"
    | "connectionsSyncFailures"
    | "connectionsSyncStartedAt"
    | "connectionsSyncedAt"
    | "connectionsSyncNextAt"
  >,
): ConnectionsSyncState {
  return {
    status: row.connectionsSyncStatus as ConnectionsSyncStatus,
    cursor: row.connectionsSyncCursor,
    failures: row.connectionsSyncFailures,
    startedAt: row.connectionsSyncStartedAt,
    syncedAt: row.connectionsSyncedAt,
    nextAt: row.connectionsSyncNextAt,
  };
}

const stateColumns = (state: ConnectionsSyncState) => ({
  connectionsSyncStatus: state.status,
  connectionsSyncCursor: state.cursor,
  connectionsSyncFailures: state.failures,
  connectionsSyncStartedAt: state.startedAt,
  connectionsSyncedAt: state.syncedAt,
  connectionsSyncNextAt: state.nextAt,
});

/** The database clock, so every stamp of a tick comes from one clock. */
export async function dbNow(): Promise<Date> {
  const rows = (await db.execute(sql`select now() as now`)) as unknown as { now: Date }[];
  return new Date(rows[0]!.now);
}

/** The sync state of one account of the current organization, or null if it is not theirs. */
export async function connectionsStateOf(
  accountId: string,
): Promise<(ConnectionsSyncState & { accountStatus: AccountRow["status"] }) | null> {
  const [row] = await db
    .select()
    .from(linkedInAccounts)
    .where(and(inOrg(linkedInAccounts), eq(linkedInAccounts.id, accountId)))
    .limit(1);
  return row ? { ...toState(row), accountStatus: row.status } : null;
}

/** The first column of the function for an account asks for its list; later ones change nothing. */
export async function requestConnectionsSync(accountId: string): Promise<void> {
  await db
    .update(linkedInAccounts)
    .set({ connectionsSyncStatus: "pending" })
    .where(
      and(inOrg(linkedInAccounts), eq(linkedInAccounts.id, accountId), eq(linkedInAccounts.connectionsSyncStatus, "not_requested")),
    );
}

export async function saveState(accountId: string, state: ConnectionsSyncState): Promise<void> {
  await db
    .update(linkedInAccounts)
    .set(stateColumns(state))
    .where(and(inOrg(linkedInAccounts), eq(linkedInAccounts.id, accountId)));
}

/**
 * Stores one step: the slugs it saw and the new state, in one transaction.
 * When the pass finished, whoever it did not see misses a run, and whoever
 * missed enough runs in a row is removed (the cursor is positional, so a long
 * pass can skip people that are still connections).
 */
export async function saveStep(accountId: string, result: StepResult, now: Date): Promise<void> {
  const organizationId = currentOrganizationId();
  await db.transaction(async (tx) => {
    // The account first, and only if it is this organization's: nothing below
    // is written for another organization's account id.
    const updated = await tx
      .update(linkedInAccounts)
      .set(stateColumns(result.state))
      .where(and(inOrg(linkedInAccounts), eq(linkedInAccounts.id, accountId)))
      .returning({ id: linkedInAccounts.id });
    if (updated.length === 0) throw new Error("LinkedIn account not found in this organization");

    if (result.seen.length > 0) {
      await tx
        .insert(connections)
        .values(result.seen.map((slug) => ({ organizationId, linkedinAccountId: accountId, slug, lastSeenAt: now })))
        .onConflictDoUpdate({
          target: [connections.linkedinAccountId, connections.slug],
          set: { lastSeenAt: now, missedRuns: 0 },
        });
    }
    if (result.completed && result.state.startedAt) {
      const scope = and(inOrg(connections), eq(connections.linkedinAccountId, accountId));
      await tx
        .update(connections)
        .set({ missedRuns: sql`${connections.missedRuns} + 1` })
        .where(and(scope, lt(connections.lastSeenAt, result.state.startedAt)));
      await tx.delete(connections).where(and(scope, gte(connections.missedRuns, MISSED_RUNS_BEFORE_REMOVAL)));
    }
  });
}

/** A new connection from the webhook. Ignored for an account that never asked for its list. */
export async function addConnectionSlug(accountId: string, slug: string, now: Date): Promise<boolean> {
  const [account] = await db
    .select({ status: linkedInAccounts.connectionsSyncStatus })
    .from(linkedInAccounts)
    .where(and(inOrg(linkedInAccounts), eq(linkedInAccounts.id, accountId)))
    .limit(1);
  if (!account || account.status === "not_requested") return false;
  await db
    .insert(connections)
    .values({ organizationId: currentOrganizationId(), linkedinAccountId: accountId, slug, lastSeenAt: now })
    .onConflictDoUpdate({
      target: [connections.linkedinAccountId, connections.slug],
      set: { lastSeenAt: now, missedRuns: 0 },
    });
  return true;
}

/** Which of these slugs are connections of the account. A local read: no call to Unipile. */
export async function slugsInList(accountId: string, slugs: string[]): Promise<Set<string>> {
  if (slugs.length === 0) return new Set();
  const rows = await db
    .select({ slug: connections.slug })
    .from(connections)
    .where(and(inOrg(connections), eq(connections.linkedinAccountId, accountId), inArray(connections.slug, slugs)));
  return new Set(rows.map((row) => row.slug));
}

/** The account was removed from AgentSDR: its list goes, and the state starts over. */
export async function resetConnections(accountId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(connections).where(and(inOrg(connections), eq(connections.linkedinAccountId, accountId)));
    await tx
      .update(linkedInAccounts)
      .set({
        connectionsSyncStatus: "not_requested",
        connectionsSyncCursor: null,
        connectionsSyncFailures: 0,
        connectionsSyncStartedAt: null,
        connectionsSyncedAt: null,
        connectionsSyncNextAt: null,
      })
      .where(and(inOrg(linkedInAccounts), eq(linkedInAccounts.id, accountId)));
  });
}
