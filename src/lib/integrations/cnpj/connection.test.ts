import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { agentServiceConnectionIdFor, virtualConnectionIdFor } from "../agentservice/connection";
import { CNPJ } from "./definition";

const ORG = "6f1c2d3e-0000-4000-8000-000000000001";

function legacyId(organizationId: string): string {
  const bytes = createHash("sha256").update(`agentservice:${organizationId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

describe("virtual connection ids", () => {
  test("AgentService keeps the id it always had", () => {
    expect(agentServiceConnectionIdFor(ORG)).toBe(legacyId(ORG));
    expect(virtualConnectionIdFor("agentservice", ORG)).toBe(legacyId(ORG));
  });

  test("each provider and each organization has its own id, shaped like a UUID", () => {
    const cnpj = virtualConnectionIdFor("cnpj", ORG);
    expect(cnpj).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(cnpj).not.toBe(legacyId(ORG));
    expect(cnpj).not.toBe(virtualConnectionIdFor("cnpj", "6f1c2d3e-0000-4000-8000-000000000002"));
  });
});

describe("CNPJ provider", () => {
  test("needs no account: nothing to fill in", () => {
    expect(CNPJ.noAccount).toBe(true);
    expect(CNPJ.auth.fields).toEqual([]);
    expect(CNPJ.kind).toBeUndefined();
  });
});
