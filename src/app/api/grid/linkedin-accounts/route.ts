import { NextRequest, NextResponse } from "next/server";
import { authContextErrorResponse, withOrgContext } from "@/lib/auth/context";
import { connectedLinkedinAccounts } from "@/lib/grid/enrichmentParams.server";
import { isPlatformConnected } from "@/lib/platform/credentials";

/**
 * What the Table's function menu needs about LinkedIn: whether Unipile is
 * connected and which accounts of this organization are connected, by id and
 * name. A local read: nothing is asked of Unipile.
 */
export async function GET(request: NextRequest) {
  try {
    return await withOrgContext(request, async () => {
      const [unipileConnected, accounts] = await Promise.all([isPlatformConnected("unipile"), connectedLinkedinAccounts()]);
      return NextResponse.json({ unipileConnected, accounts });
    });
  } catch (error) {
    const response = authContextErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
