import "server-only";

import type { CellResult } from "@/lib/grid/types";
import { PermanentRunError, RetryableRunError } from "@/lib/grid/runners/types";
import { normalizeCnpjCell } from "../agentservice/normalizers";
import { mapConfiguredOutputs, truncate } from "../server/helpers";
import type { IntegrationActionHandlers } from "../server/types";
import { CNPJ_LIMITS } from "./config";
import { CnpjRejectedError, CnpjUnavailableError, lookupCnpj, type CnpjLookupDeps } from "./sources";

/** The panel prints a null as the word "null": the stored answer carries an empty text there instead. */
export function nullsToEmpty(value: unknown): unknown {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(nullsToEmpty);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, nullsToEmpty(item)]));
  }
  return value;
}

export async function runCnpjLookup(
  context: Parameters<IntegrationActionHandlers[string]>[0],
  deps: CnpjLookupDeps = {},
): Promise<CellResult> {
  const raw = context.inputs.cnpj;
  const normalized = typeof raw === "string" || typeof raw === "number" ? normalizeCnpjCell(raw) : null;
  // No call is made for a CNPJ that cannot exist.
  if (!normalized?.isValid || !normalized.cnpj) {
    throw new PermanentRunError("Invalid CNPJ: wrong format or check digit");
  }
  const started = Date.now();
  let lookup;
  try {
    lookup = await lookupCnpj(normalized.cnpj, {
      timeoutMs: Math.min(CNPJ_LIMITS.timeoutMs, context.timeoutMs),
      budgetMs: context.timeoutMs,
      signal: context.signal,
      ...deps,
    });
  } catch (error) {
    if (error instanceof CnpjRejectedError) throw new PermanentRunError(error.message);
    if (error instanceof CnpjUnavailableError) throw new RetryableRunError(error.message);
    throw error;
  }

  const record = lookup.status === "found" ? lookup.record : {};
  const found = lookup.status === "found";
  return {
    value: found ? "Found" : "Not found",
    outputs: mapConfiguredOutputs(context.config, record, found ? nullsToEmpty(record) : {}),
    provider: "cnpj",
    outcome: found ? "hit" : "miss",
    costCents: 0,
    latencyMs: Date.now() - started,
    request: { action: context.action.handlerKey, inputKeys: Object.keys(context.inputs), source: lookup.source, url: lookup.url },
    response: truncate(found ? nullsToEmpty(record) : { cnpj: normalized.cnpj, found: false }),
  };
}

export const CNPJ_HANDLERS: IntegrationActionHandlers = {
  "cnpj.lookup": (context) => runCnpjLookup(context),
};
