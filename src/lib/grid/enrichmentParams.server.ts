import "server-only";

import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { linkedInAccounts } from "@/lib/linkedin/schema";
import { isPlatformConnected } from "@/lib/platform/credentials";
import { inOrg } from "@/lib/tenancy/scope";
import type { IntegrationActionDefinition } from "@/lib/integrations/types";
import { refuse, resolveAccountParam, type AccountParamResult, type LinkedinAccountOption } from "./enrichmentParams";

/** The organization's LinkedIn accounts a column may work on: the connected ones, in the order they were linked. */
export async function connectedLinkedinAccounts(): Promise<LinkedinAccountOption[]> {
  const rows = await db
    .select({ id: linkedInAccounts.id, name: linkedInAccounts.name, username: linkedInAccounts.username })
    .from(linkedInAccounts)
    .where(and(inOrg(linkedInAccounts), eq(linkedInAccounts.status, "CONNECTED")))
    .orderBy(asc(linkedInAccounts.createdAt));
  return rows.map((row) => ({ id: row.id, name: row.name?.trim() || row.username }));
}

/**
 * The account a new column of `action` will work on, or why it cannot be made.
 * Nothing is asked of Unipile: only whether it is connected and which accounts
 * are linked. A function with no account setting passes untouched.
 */
export async function resolveEnrichmentAccount(
  action: Pick<IntegrationActionDefinition, "accountParam">,
  bodyParams: unknown,
): Promise<AccountParamResult> {
  if (!action.accountParam) return resolveAccountParam(action, bodyParams, []);
  if (!(await isPlatformConnected("unipile"))) return refuse("unipile_off");
  return resolveAccountParam(action, bodyParams, await connectedLinkedinAccounts());
}
