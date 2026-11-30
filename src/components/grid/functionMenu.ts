import { functionDefinitions } from "@/lib/integrations/catalog";
import type { ActionCategory, IntegrationActionDefinition } from "@/lib/integrations/types";

/** The groups of the Functions submenu, in the order they are shown. A category outside this list goes last. */
export const FUNCTION_GROUP_ORDER = ["normalize", "extract"] as const satisfies readonly ActionCategory[];

export type FunctionGroupKey = (typeof FUNCTION_GROUP_ORDER)[number];

export type FunctionMenuItem = { integrationKey: string; action: IntegrationActionDefinition };

/** What the menu knows about the organization's LinkedIn: whether Unipile is connected and which accounts are linked. */
export type LinkedinContext = { unipileConnected: boolean; accounts: Array<{ id: string; name: string }> };

export type FunctionAvailability = { available: true } | { available: false; reason: "unipile_off" | "no_account" };

/**
 * Whether a function can be added now. One that works on a LinkedIn account
 * needs Unipile connected and an account linked; the others are always there.
 * Until it is known what is connected (`context` null) the function is offered:
 * the server checks again when the column is saved.
 */
export function functionAvailability(
  action: Pick<IntegrationActionDefinition, "accountParam">,
  context: LinkedinContext | null,
): FunctionAvailability {
  if (!action.accountParam || !context) return { available: true };
  if (!context.unipileConnected) return { available: false, reason: "unipile_off" };
  if (context.accounts.length === 0) return { available: false, reason: "no_account" };
  return { available: true };
}

export type FunctionMenuGroup = { category: ActionCategory; items: FunctionMenuItem[] };

export function isFunctionGroupKey(category: ActionCategory): category is FunctionGroupKey {
  return (FUNCTION_GROUP_ORDER as readonly ActionCategory[]).includes(category);
}

/** Every action of every function definition, grouped by its category. Empty groups are left out. */
export function functionMenuGroups(): FunctionMenuGroup[] {
  const byCategory = new Map<ActionCategory, FunctionMenuItem[]>();
  for (const definition of functionDefinitions()) {
    for (const action of definition.actions) {
      const items = byCategory.get(action.category) ?? [];
      items.push({ integrationKey: definition.key, action });
      byCategory.set(action.category, items);
    }
  }
  const order: readonly ActionCategory[] = FUNCTION_GROUP_ORDER;
  const rank = (category: ActionCategory) => {
    const index = order.indexOf(category);
    return index === -1 ? order.length : index;
  };
  return [...byCategory.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([category, items]) => ({ category, items }));
}

/** The open groups after a click on `category`: that one flips, the others stay as they are. */
export function toggleFunctionGroup(open: ReadonlySet<ActionCategory>, category: ActionCategory): Set<ActionCategory> {
  const next = new Set(open);
  if (next.has(category)) next.delete(category);
  else next.add(category);
  return next;
}
