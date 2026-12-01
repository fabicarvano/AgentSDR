import { describe, expect, test } from "bun:test";
import { staleAccountIds } from "./staleAccounts";

describe("staleAccountIds", () => {
  const rows = [
    { id: "a", status: "CONNECTED" },
    { id: "b", status: "CONNECTED" },
    { id: "c", status: "DISCONNECTED" },
  ];

  test("returns connected rows Unipile no longer lists", () => {
    expect(staleAccountIds(rows, new Set(["a"]))).toEqual(["b"]);
  });

  test("an empty Unipile list disconnects every connected row", () => {
    expect(staleAccountIds(rows, new Set())).toEqual(["a", "b"]);
  });

  test("never returns rows already disconnected", () => {
    expect(staleAccountIds(rows, new Set(["a", "b"]))).toEqual([]);
  });
});
