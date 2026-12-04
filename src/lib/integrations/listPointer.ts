import { responsePointerFromOutputKey } from "@/lib/grid/json-pointer";
import { getIntegrationAction } from "./catalog";

/**
 * Where the details panel's tree starts for a list column of an action that shows lists as "Found": the list
 * itself, so a column of partners opens only the partners. Null when the action does not ask for it or the cell
 * holds no list.
 *
 * The output key is a JSON pointer ("response:/data/emails", a column made from the tree) or a logical key
 * ("emails", a column made in the dialog). A logical key is looked up in the catalog (`listPointer`), and only
 * when the output declares none is it taken as a field of the response root.
 */
export function listStartPointer(
  config: { integrationKey: string; actionKey: string; outputKey: string },
  cellValue: unknown,
): string | null {
  const action = getIntegrationAction(config.integrationKey, config.actionKey);
  if (!action?.listsAsFound || !Array.isArray(cellValue)) return null;
  const fromTree = responsePointerFromOutputKey(config.outputKey);
  if (fromTree) return fromTree;
  const declared = action.outputs.find((output) => output.key === config.outputKey)?.listPointer;
  return declared ?? `/${config.outputKey.replace(/~/g, "~0").replace(/\//g, "~1")}`;
}
