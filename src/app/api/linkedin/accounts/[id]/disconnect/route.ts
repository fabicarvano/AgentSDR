import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { withLinkedinOrg } from "@/lib/linkedin/organizations.server";
import { db } from "@/lib/db";
import { inOrg } from "@/lib/tenancy/scope";
import { linkedInAccounts } from "@/lib/linkedin/schema";
import { accountNotFoundResponse } from "@/lib/linkedin/http-errors";
import { deleteLinkedInAccount } from "@/services/unipile.service";
import { isPlatformNotConnectedError } from "@/lib/platform/credentials";
import { serializeError } from "@/lib/linkedin/serializeError";

// POST /api/linkedin/accounts/:id/disconnect
//
// Removes the account from Unipile and marks it DISCONNECTED here. The row
// stays, so its campaigns and history survive and it can be reconnected.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withLinkedinOrg(req, async () => {
    const { id } = await params;
    try {
      const [account] = await db
        .select({ id: linkedInAccounts.id, linkedinId: linkedInAccounts.linkedinId })
        .from(linkedInAccounts)
        .where(and(inOrg(linkedInAccounts), eq(linkedInAccounts.id, id)))
        .limit(1);
      if (!account) return accountNotFoundResponse();

      await deleteLinkedInAccount(account.linkedinId);

      await db
        .update(linkedInAccounts)
        .set({ status: "DISCONNECTED" })
        .where(and(inOrg(linkedInAccounts), eq(linkedInAccounts.id, id)));

      return NextResponse.json({ ok: true });
    } catch (err) {
      if (isPlatformNotConnectedError(err)) {
        return NextResponse.json({ ok: false, error: err.message }, { status: 409 });
      }
      console.error(`[disconnect] Failed to disconnect ${id}: ${serializeError(err)}`);
      return NextResponse.json({ ok: false, error: serializeError(err) }, { status: 500 });
    }
  });
}
