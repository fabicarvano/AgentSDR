import { NextRequest, NextResponse } from "next/server";
import { isFunctionKey, getIntegration } from "@/lib/integrations/catalog";
import {
  createIntegrationConnection,
  listIntegrationConnections,
  virtualConnectionFor,
} from "@/lib/grid/providers";
import { authContextErrorResponse, requirePermission, withOrgContext } from "@/lib/auth/context";
import { apiErrorBody } from "@/lib/http/apiErrors";
import { invalidJsonResponse } from "@/lib/grid/http-errors";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ integrationKey: string }> },
) {
  try {
    return await withOrgContext(_request, async () => {
      const { integrationKey } = await params;
      // A function (AgentService) is not an integration: it has no connections to list.
      if (!getIntegration(integrationKey) || isFunctionKey(integrationKey)) {
        return NextResponse.json(apiErrorBody("notFound", "integration not found"), { status: 404 });
      }
      // A provider with no account (CNPJ) has one virtual connection and nothing stored.
      const virtual = virtualConnectionFor(integrationKey);
      if (virtual) return NextResponse.json({ connections: [virtual] });
      return NextResponse.json({ connections: await listIntegrationConnections(integrationKey) });
    });
  } catch (error) {
    const response = authContextErrorResponse(error);
    if (response) return response;
    throw error;
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ integrationKey: string }> },
) {
  try {
    return await withOrgContext(request, async (ctx) => {
      requirePermission(ctx, { integrations: ["manage"] });
      const { integrationKey } = await params;
      // Nor an account to add (a function, or a provider with no account).
      if (isFunctionKey(integrationKey) || getIntegration(integrationKey)?.noAccount) {
        return NextResponse.json(apiErrorBody("notFound", "integration not found"), { status: 404 });
      }
      let body: { name?: string; credentials?: Record<string, string> };
      try {
        body = await request.json();
      } catch {
        return invalidJsonResponse();
      }

      if (!body.credentials || typeof body.credentials !== "object" || Array.isArray(body.credentials)) {
        return NextResponse.json(apiErrorBody("credentialsRequired", "Credentials are required"), { status: 400 });
      }

      try {
        const connection = await createIntegrationConnection({
          integrationKey,
          name: body.name ?? "",
          credentials: body.credentials,
        });
        return NextResponse.json({ connection }, { status: 201 });
      } catch (error) {
        return NextResponse.json(
          { error: error instanceof Error ? error.message : "Could not add account" },
          { status: 400 },
        );
      }
    });
  } catch (error) {
    const response = authContextErrorResponse(error);
    if (response) return response;
    throw error;
  }
}
