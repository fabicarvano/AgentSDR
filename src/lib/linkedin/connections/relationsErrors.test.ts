import { describe, expect, test } from "bun:test";
import { mapRelationsError } from "./relationsErrors";
import { RelationsCursorInvalidError, RelationsRateLimitError, RelationsServerError } from "./syncStep";

/** Errors from the SDK carry the HTTP status in a few places; the helper must read all of them. */
const withStatus = (status: number) => ({ status, message: "x" });
const withBodyStatus = (status: number) => ({ body: { status }, message: "x" });
const withResponseStatus = (status: number) => ({ response: { status }, message: "x" });

describe("mapRelationsError", () => {
  test.each([
    ["status", withStatus(429)],
    ["body.status", withBodyStatus(429)],
    ["response.status", withResponseStatus(429)],
  ])("429 in %s is a rate limit", (_where, error) => {
    expect(mapRelationsError(error, "c1")).toBeInstanceOf(RelationsRateLimitError);
  });

  test.each([500, 502, 503, 504])("%d is a server error", (code) => {
    expect(mapRelationsError(withStatus(code), null)).toBeInstanceOf(RelationsServerError);
  });

  test("a 400 or 422 on a request that carried a cursor means the cursor is no longer accepted", () => {
    expect(mapRelationsError(withStatus(400), "old")).toBeInstanceOf(RelationsCursorInvalidError);
    expect(mapRelationsError(withStatus(422), "old")).toBeInstanceOf(RelationsCursorInvalidError);
  });

  test("a 400 on the first page is left as it is: restarting would change nothing", () => {
    const error = withStatus(400);
    expect(mapRelationsError(error, null)).toBe(error);
  });

  test("anything else, including a 401 or a plain Error, passes through unchanged", () => {
    const unauthorized = withStatus(401);
    const plain = new Error("socket hang up");
    expect(mapRelationsError(unauthorized, "c")).toBe(unauthorized);
    expect(mapRelationsError(plain, "c")).toBe(plain);
    expect(mapRelationsError("boom", null)).toBe("boom");
  });
});
