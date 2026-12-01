/**
 * Proves the SQL of the LinkedIn connection list (src/lib/linkedin/connections/
 * store.server.ts) against a real PostgreSQL: the request, the page upserts,
 * the two-passes-before-removal rule, the webhook insert, isolation between
 * organizations, the reset and the ON DELETE CASCADE.
 *
 *   DATABASE_URL=postgres://… bun run --conditions=react-server scripts/e2e/linkedin-connections-store.ts
 *
 * Needs the schema applied (bun run db:setup, then
 * scripts/create-linkedin-account-connections.ts). It writes organizations and
 * accounts of its own, so it refuses any database that is not local.
 */
import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { organizations } from "@/lib/auth/schema";
import { linkedInAccounts } from "@/lib/linkedin/schema";
import { linkedinAccountConnections as connections } from "@/lib/linkedin/connections/schema";
import {
  addConnectionSlug,
  connectionsStateOf,
  requestConnectionsSync,
  resetConnections,
  saveStep,
  slugsInList,
} from "@/lib/linkedin/connections/store.server";
import type { ConnectionsSyncState, StepResult } from "@/lib/linkedin/connections/syncStep";
import { runInOrganization } from "@/lib/tenancy/scope";

const host = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? "").hostname;
  } catch {
    return "";
  }
})();
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
  // The host is not printed: it comes from DATABASE_URL, which may carry the address of a real database.
  console.error("Refusing to run: DATABASE_URL must point to a local database.");
  process.exit(1);
}

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}

const tag = `e2e-${Date.now()}`;
const T1 = new Date("2026-12-01T10:00:00Z");
const T2 = new Date("2026-12-08T10:00:00Z");
const T3 = new Date("2026-12-15T10:00:00Z");

const step = (state: Partial<ConnectionsSyncState>, seen: string[], completed: boolean): StepResult => ({
  state: { status: "running", cursor: null, failures: 0, startedAt: null, syncedAt: null, nextAt: null, ...state },
  seen,
  completed,
});
const done = (startedAt: Date, syncedAt: Date): Partial<ConnectionsSyncState> => ({ status: "completed", startedAt, syncedAt });

async function slugsOf(accountId: string) {
  const rows = await db.select().from(connections).where(eq(connections.linkedinAccountId, accountId));
  return rows.map((r) => `${r.slug}:${r.missedRuns}`).sort();
}

async function main() {
  const [org1, org2] = await db
    .insert(organizations)
    .values([
      { name: `${tag} one`, slug: `${tag}-1` },
      { name: `${tag} two`, slug: `${tag}-2` },
    ])
    .returning();
  const mkAccount = (organizationId: string, n: number) =>
    db
      .insert(linkedInAccounts)
      .values({ organizationId, linkedinId: `${tag}-acc-${n}`, username: `${tag}-user-${n}`, updatedAt: new Date() })
      .returning()
      .then((rows) => rows[0]!);
  const acc1 = await mkAccount(org1!.id, 1);
  const acc2 = await mkAccount(org2!.id, 2);

  try {
    await runInOrganization(org1!.id, async () => {
      // 1. a request moves an account out of not_requested once, and only once
      let s = await connectionsStateOf(acc1.id);
      check("a new account has not asked for its list", s?.status === "not_requested", s);
      await requestConnectionsSync(acc1.id);
      s = await connectionsStateOf(acc1.id);
      check("the first column asks for the list (pending)", s?.status === "pending", s);
      await saveStep(acc1.id, step({ status: "running" }, [], false), T1);
      await requestConnectionsSync(acc1.id);
      s = await connectionsStateOf(acc1.id);
      check("a second request changes nothing", s?.status === "running", s);

      // 2. a pass of two pages, then a first completed pass
      await saveStep(acc1.id, step({ cursor: "c2", startedAt: T1 }, ["a", "b"], false), T1);
      await saveStep(acc1.id, step(done(T1, T1), ["c"], true), T1);
      check("a first completed pass keeps all three", (await slugsOf(acc1.id)).join() === "a:0,b:0,c:0", await slugsOf(acc1.id));
      s = await connectionsStateOf(acc1.id);
      check("the list is marked completed with its date", s?.status === "completed" && s.syncedAt?.getTime() === T1.getTime(), s);

      // 3. a connection missing from one pass stays (the cursor may have shifted)...
      await saveStep(acc1.id, step({ status: "running", startedAt: T2 }, ["a", "b"], false), T2);
      await saveStep(acc1.id, step(done(T2, T2), [], true), T2);
      check("missing from one pass: kept, with one miss", (await slugsOf(acc1.id)).join() === "a:0,b:0,c:1", await slugsOf(acc1.id));

      // 4. ...and goes after two passes in a row
      await saveStep(acc1.id, step({ status: "running", startedAt: T3 }, ["a"], false), T3);
      await saveStep(acc1.id, step(done(T3, T3), [], true), T3);
      check("missing from two passes: removed; seen again resets the count", (await slugsOf(acc1.id)).join() === "a:0,b:1", await slugsOf(acc1.id));

      // 5. the webhook adds a connection only for an account that asked
      check("the webhook adds a slug", (await addConnectionSlug(acc1.id, "d", T3)) === true);
      check("it is in the list", (await slugsInList(acc1.id, ["a", "d", "zzz"])).size === 2);

      // 6. isolation: this organization cannot read or see the other's account
      check("another organization's account is not found", (await connectionsStateOf(acc2.id)) === null);
      check("another organization's list reads as empty", (await slugsInList(acc2.id, ["a"])).size === 0);
      let refused = false;
      try {
        await saveStep(acc2.id, step({ status: "running" }, ["intruder"], false), T3);
      } catch {
        refused = true;
      }
      check("saving a step for another organization's account is refused", refused);
      check("…and writes nothing for it", (await slugsOf(acc2.id)).length === 0);
    });

    await runInOrganization(org2!.id, async () => {
      check("the webhook ignores an account that never asked", (await addConnectionSlug(acc2.id, "x", T3)) === false);
      await requestConnectionsSync(acc2.id);
      await saveStep(acc2.id, step(done(T1, T1), ["a"], true), T1);
      check("the other organization keeps its own list", (await slugsOf(acc2.id)).join() === "a:0", await slugsOf(acc2.id));
    });

    await runInOrganization(org1!.id, async () => {
      check("organization one's list was not touched by organization two", (await slugsOf(acc1.id)).join() === "a:0,b:1,d:0", await slugsOf(acc1.id));
      // 7. removing the account starts over
      await resetConnections(acc1.id);
      const s = await connectionsStateOf(acc1.id);
      check("reset: no rows left", (await slugsOf(acc1.id)).length === 0);
      check("reset: back to not_requested, no date, no cursor", s?.status === "not_requested" && s.syncedAt === null && s.cursor === null, s);
    });

    // 8. deleting the account row removes its list (ON DELETE CASCADE)
    await db.delete(linkedInAccounts).where(eq(linkedInAccounts.id, acc2.id));
    check("deleting the account deletes its list", (await slugsOf(acc2.id)).length === 0);
  } finally {
    await db.delete(connections).where(inArray(connections.organizationId, [org1!.id, org2!.id]));
    await db.delete(linkedInAccounts).where(inArray(linkedInAccounts.organizationId, [org1!.id, org2!.id]));
    await db.delete(organizations).where(inArray(organizations.id, [org1!.id, org2!.id]));
  }

  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
