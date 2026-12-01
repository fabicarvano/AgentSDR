import { describe, expect, test } from "bun:test";
import { API_ERROR_CODES } from "@/lib/http/apiErrors";
import { ACCOUNT_PARAM_API_CODES, ACCOUNT_PARAM_MESSAGES, resolveAccountParam } from "./enrichmentParams";

const withAccount = { accountParam: { kind: "linkedin-account" as const, key: "linkedinAccountId" } };
const ana = { id: "acc-ana", name: "Ana Lima" };
const bruno = { id: "acc-bruno", name: "Bruno Reis" };

describe("resolveAccountParam", () => {
  test("a function that asks for no account keeps no settings, whatever the request carries", () => {
    expect(resolveAccountParam({}, { linkedinAccountId: "acc-ana" }, [ana])).toEqual({ ok: true, params: undefined, account: undefined });
  });

  test("with a single account and none chosen, that account is used", () => {
    expect(resolveAccountParam(withAccount, undefined, [ana])).toEqual({
      ok: true,
      params: { linkedinAccountId: "acc-ana" },
      account: ana,
    });
  });

  test("with a single account the choice may also be sent", () => {
    expect(resolveAccountParam(withAccount, { linkedinAccountId: "acc-ana" }, [ana])).toMatchObject({ ok: true, account: ana });
  });

  test("with several accounts and none chosen, the person has to choose", () => {
    expect(resolveAccountParam(withAccount, undefined, [ana, bruno])).toMatchObject({ ok: false, code: "choose_account" });
    expect(resolveAccountParam(withAccount, {}, [ana, bruno])).toMatchObject({ ok: false, code: "choose_account" });
  });

  test("a chosen account among several is the one kept, and only its id is stored", () => {
    const out = resolveAccountParam(withAccount, { linkedinAccountId: "acc-bruno", extra: "ignored" }, [ana, bruno]);
    expect(out).toEqual({ ok: true, params: { linkedinAccountId: "acc-bruno" }, account: bruno });
  });

  test("no connected account at all cannot create the column", () => {
    expect(resolveAccountParam(withAccount, undefined, [])).toMatchObject({ ok: false, code: "no_account" });
    expect(resolveAccountParam(withAccount, { linkedinAccountId: "acc-ana" }, [])).toMatchObject({ ok: false, code: "no_account" });
  });

  test.each([
    ["an id that is not among the organization's connected accounts", "acc-other-org"],
    ["something that is not text", 42],
    ["an empty id", ""],
  ])("%s is not available", (_label, chosen) => {
    expect(resolveAccountParam(withAccount, { linkedinAccountId: chosen }, [ana, bruno])).toMatchObject({ ok: false, code: "unavailable" });
  });

  test("settings that are not an object are not an account", () => {
    expect(resolveAccountParam(withAccount, "acc-ana", [ana, bruno])).toMatchObject({ ok: false, code: "choose_account" });
    expect(resolveAccountParam(withAccount, ["acc-ana"], [ana])).toMatchObject({ ok: true, account: ana });
  });

  test("every refusal has an API error code the interface can translate", () => {
    expect(Object.keys(ACCOUNT_PARAM_API_CODES).sort()).toEqual(Object.keys(ACCOUNT_PARAM_MESSAGES).sort());
    for (const apiCode of Object.values(ACCOUNT_PARAM_API_CODES)) expect(API_ERROR_CODES as readonly string[]).toContain(apiCode);
  });

  test("every refusal carries a message for the person", () => {
    const refusals = [
      resolveAccountParam(withAccount, undefined, []),
      resolveAccountParam(withAccount, undefined, [ana, bruno]),
      resolveAccountParam(withAccount, { linkedinAccountId: "x" }, [ana, bruno]),
    ];
    for (const refusal of refusals) {
      expect(refusal.ok).toBe(false);
      if (!refusal.ok) expect(refusal.error.length).toBeGreaterThan(10);
    }
  });
});
