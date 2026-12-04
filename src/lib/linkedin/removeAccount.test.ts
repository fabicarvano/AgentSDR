import { describe, expect, test } from "bun:test";
import { isCredentialsRejected, removeAccount } from "./removeAccount";

function setup(opts: { remoteError?: Error; notConnected?: boolean; localError?: Error } = {}) {
  const calls: string[] = [];
  const deps = {
    deleteRemote: async () => {
      calls.push("remote");
      if (opts.remoteError) throw opts.remoteError;
    },
    deleteLocal: async () => {
      calls.push("local");
      if (opts.localError) throw opts.localError;
    },
    isNotConnectedError: () => opts.notConnected === true,
  };
  return { calls, deps };
}

describe("removeAccount", () => {
  test("deletes remotely, then locally", async () => {
    const { calls, deps } = setup();
    expect(await removeAccount(deps)).toEqual({ kind: "removed" });
    expect(calls).toEqual(["remote", "local"]);
  });

  test("deletes only locally when Unipile is not connected", async () => {
    const { calls, deps } = setup({ remoteError: new Error("x"), notConnected: true });
    expect(await removeAccount(deps)).toEqual({ kind: "removed_local_only" });
    expect(calls).toEqual(["remote", "local"]);
  });

  test("keeps the row when Unipile fails", async () => {
    const error = new Error("502");
    const { calls, deps } = setup({ remoteError: error });
    expect(await removeAccount(deps)).toEqual({ kind: "unipile_error", error });
    expect(calls).toEqual(["remote"]);
  });

  test("propagates a local delete failure", async () => {
    const { deps } = setup({ localError: new Error("db down") });
    await expect(removeAccount(deps)).rejects.toThrow("db down");
  });
});

describe("isCredentialsRejected", () => {
  test("is true for a 401 or 403 wherever the SDK puts the status", () => {
    expect(isCredentialsRejected({ status: 401 })).toBe(true);
    expect(isCredentialsRejected({ body: { status: 403 } })).toBe(true);
    expect(isCredentialsRejected({ response: { status: 401 } })).toBe(true);
  });

  test("is false for server errors, other statuses and non-objects", () => {
    expect(isCredentialsRejected({ status: 502 })).toBe(false);
    expect(isCredentialsRejected({ body: { status: 404 } })).toBe(false);
    expect(isCredentialsRejected(new Error("boom"))).toBe(false);
    expect(isCredentialsRejected(null)).toBe(false);
    expect(isCredentialsRejected("401")).toBe(false);
  });
});
