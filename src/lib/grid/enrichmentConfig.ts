import type { EnrichmentConfig, IntegrationInputBinding } from "./types";

/**
 * The configuration stored on an enrichment column, built in one place for
 * creating and for editing, so what one keeps the other cannot lose: the
 * settings (`params`, today the LinkedIn account) are carried through an edit.
 */
export function buildEnrichmentConfig(input: {
  integrationKey: string;
  action: { key: string; handlerKey: string };
  bindings: Record<string, IntegrationInputBinding>;
  outputKeys: ReadonlyMap<string, string>;
  connectionId: string;
  params?: Record<string, string>;
  runCondition?: string;
  delaySeconds?: number;
  runInBatches?: boolean;
}): EnrichmentConfig {
  return {
    integrationKey: input.integrationKey,
    actionKey: input.action.key,
    handlerKey: input.action.handlerKey,
    inputs: input.bindings,
    outputs: Object.fromEntries(input.outputKeys),
    connectionId: input.connectionId,
    ...(input.params ? { params: input.params } : {}),
    runCondition: input.runCondition?.trim() || undefined,
    delaySeconds: input.delaySeconds,
    runInBatches: input.runInBatches,
  };
}
