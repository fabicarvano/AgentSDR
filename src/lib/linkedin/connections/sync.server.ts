import "server-only";

import { and, eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { channelRules } from "@/lib/channels/rules.server";
import { linkedInAccounts } from "@/lib/linkedin/schema";
import { unipileOrganizationIds } from "@/lib/linkedin/organizations.server";
import { isWithinWorkingHours, withOrganizationHours } from "@/lib/linkedin/workingHours";
import { isPlatformConnected } from "@/lib/platform/credentials";
import { serializeError } from "@/lib/linkedin/serializeError";
import { getRelationsPage } from "@/services/unipile.service";
import { inOrg, runInOrganization } from "@/lib/tenancy/scope";
import { dbNow, saveState, saveStep, toState } from "./store.server";
import { syncAccount } from "./syncAccount";

export type ConnectionsSyncTick = { organizations: number; pages: number; failed: number };

/**
 * The platform job: for each organization with Unipile connected, at most one
 * page per LinkedIn account that asked for its connection list. The per-account
 * rules (pause when disconnected, working hours, spacing, stop on error) are in
 * syncAccount and syncStep.
 */
export async function runConnectionsSyncTick(): Promise<ConnectionsSyncTick> {
  const tick: ConnectionsSyncTick = { organizations: 0, pages: 0, failed: 0 };
  const now = await dbNow();
  for (const organizationId of await unipileOrganizationIds()) {
    try {
      await runInOrganization(organizationId, () => syncOrganization(now, tick));
      tick.organizations += 1;
    } catch (error) {
      console.error(`[connections-sync] Organization ${organizationId} failed: ${serializeError(error)}`);
    }
  }
  return tick;
}

async function syncOrganization(now: Date, tick: ConnectionsSyncTick): Promise<void> {
  if (!(await isPlatformConnected("unipile"))) return;
  const rules = await channelRules("linkedin");
  const accounts = await db
    .select()
    .from(linkedInAccounts)
    .where(and(inOrg(linkedInAccounts), ne(linkedInAccounts.connectionsSyncStatus, "not_requested"), eq(linkedInAccounts.status, "CONNECTED")));

  for (const account of accounts) {
    try {
      const outcome = await syncAccount({ id: account.id, linkedinId: account.linkedinId, status: account.status, state: toState(account) }, now, {
        withinHours: isWithinWorkingHours(withOrganizationHours(account, rules.workingHours), now),
        random: Math.random,
        fetchPage: getRelationsPage,
        saveStep: (result) => saveStep(account.id, result, now),
        saveState: (state) => saveState(account.id, state),
      });
      if (outcome === "page") tick.pages += 1;
      if (outcome === "failed") tick.failed += 1;
    } catch (error) {
      console.error(`[connections-sync] Account ${account.id} failed: ${serializeError(error)}`);
    }
  }
}
