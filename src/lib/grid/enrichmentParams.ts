import type { IntegrationActionDefinition } from "@/lib/integrations/types";

/** A LinkedIn account of the organization that may be picked: its id and the name shown for it. */
export type LinkedinAccountOption = { id: string; name: string };

export type AccountParamRefusal = {
  ok: false;
  code: "unipile_off" | "no_account" | "choose_account" | "unavailable";
  error: string;
};

export type AccountParamResult =
  | { ok: true; params: Record<string, string> | undefined; account: LinkedinAccountOption | undefined }
  | AccountParamRefusal;

/** The reasons a column that works on a LinkedIn account cannot be made (English: they come from the server). */
export const ACCOUNT_PARAM_MESSAGES = {
  unipile_off: "Connect Unipile in Settings, LinkedIn to use this function.",
  no_account: "Link a LinkedIn account in Settings, LinkedIn to use this function.",
  choose_account: "Choose a LinkedIn account for this column.",
  unavailable: "That LinkedIn account is not available. Choose another one.",
} as const satisfies Record<AccountParamRefusal["code"], string>;

/** The code each refusal travels under in the API response, so the interface can show it in its own language. */
export const ACCOUNT_PARAM_API_CODES = {
  unipile_off: "linkedinUnipileOff",
  no_account: "linkedinNoAccount",
  choose_account: "linkedinChooseAccount",
  unavailable: "linkedinAccountUnavailable",
} as const satisfies Record<AccountParamRefusal["code"], string>;

export const refuse =(code: AccountParamRefusal["code"]): AccountParamRefusal => ({ ok: false, code, error: ACCOUNT_PARAM_MESSAGES[code] });

/**
 * The account a column works on. A function that asks for none keeps no
 * settings, whatever the request carries. With one account connected it is
 * used without being asked; with several the person has to pick; one that is
 * not among the organization's connected accounts is refused. Only the id is
 * kept, never the name or anything else the request sent.
 */
export function resolveAccountParam(
  action: Pick<IntegrationActionDefinition, "accountParam">,
  bodyParams: unknown,
  accounts: readonly LinkedinAccountOption[],
): AccountParamResult {
  const wanted = action.accountParam;
  if (!wanted) return { ok: true, params: undefined, account: undefined };
  if (accounts.length === 0) return refuse("no_account");

  const given =
    typeof bodyParams === "object" && bodyParams !== null && !Array.isArray(bodyParams)
      ? (bodyParams as Record<string, unknown>)[wanted.key]
      : undefined;

  let account: LinkedinAccountOption | undefined;
  if (given === undefined) {
    if (accounts.length > 1) return refuse("choose_account");
    account = accounts[0];
  } else {
    account = typeof given === "string" && given ? accounts.find((candidate) => candidate.id === given) : undefined;
  }
  if (!account) return refuse("unavailable");
  return { ok: true, params: { [wanted.key]: account.id }, account };
}
