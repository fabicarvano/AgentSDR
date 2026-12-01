import { describe, expect, test } from "bun:test";
import { functionAvailability } from "./functionMenu";

const plain = {};
const withAccount = { accountParam: { kind: "linkedin-account" as const, key: "linkedinAccountId" } };
const ana = { id: "a", name: "Ana Lima" };

describe("functionAvailability", () => {
  test("a function that asks for no account is always available, whatever is connected", () => {
    expect(functionAvailability(plain, null)).toEqual({ available: true });
    expect(functionAvailability(plain, { unipileConnected: false, accounts: [] })).toEqual({ available: true });
  });

  test("while it is not known yet what is connected the function is offered (the server checks again)", () => {
    expect(functionAvailability(withAccount, null)).toEqual({ available: true });
  });

  test("with Unipile off the function is disabled, and says so even if accounts are listed", () => {
    expect(functionAvailability(withAccount, { unipileConnected: false, accounts: [ana] })).toEqual({ available: false, reason: "unipile_off" });
    expect(functionAvailability(withAccount, { unipileConnected: false, accounts: [] })).toEqual({ available: false, reason: "unipile_off" });
  });

  test("with Unipile on but no account linked the function is disabled for that reason", () => {
    expect(functionAvailability(withAccount, { unipileConnected: true, accounts: [] })).toEqual({ available: false, reason: "no_account" });
  });

  test("with Unipile on and at least one account it is available", () => {
    expect(functionAvailability(withAccount, { unipileConnected: true, accounts: [ana] })).toEqual({ available: true });
    expect(functionAvailability(withAccount, { unipileConnected: true, accounts: [ana, { id: "b", name: "Bruno" }] })).toEqual({ available: true });
  });
});
