import { FIRST_CONNECTION_VALUES, type FirstConnectionValue } from "@/lib/linkedin/connections/values";

/** A key under `gridMain.grid.valueLabels`. */
export type ValueLabelKey = `firstConnection.${FirstConnectionValue}`;

/**
 * Some functions store a stable code in the cell and show a translated label.
 * This is the label key for a cell of `config`'s action holding `value`, or
 * null when the cell is shown as it is (every other action, or a value that is
 * not one of the codes). Nothing translated is ever written to the database.
 */
export function valueLabelKey(
  config: { integrationKey?: string; actionKey?: string } | null | undefined,
  value: unknown,
): ValueLabelKey | null {
  if (config?.integrationKey !== "agentservice" || config.actionKey !== "linkedin-first-connection") return null;
  if (typeof value !== "string" || !(FIRST_CONNECTION_VALUES as readonly string[]).includes(value)) return null;
  return `firstConnection.${value as FirstConnectionValue}`;
}
