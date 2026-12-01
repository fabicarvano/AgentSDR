import { describe, expect, test } from "bun:test";
import { DEFAULT_WORK_TIMEZONE, WORK_TIMEZONES } from "./workingHours";

describe("WORK_TIMEZONES, the zones an account's working hours can be set in", () => {
  test("offers Brasília time, which the interface was missing", () => {
    expect(WORK_TIMEZONES).toContain("America/Sao_Paulo");
  });

  test("keeps every zone it offered before, so no saved account loses its zone from the list", () => {
    for (const zone of [
      "Asia/Kolkata", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
      "America/Toronto", "Europe/London", "Europe/Paris", "Europe/Berlin", "Asia/Dubai", "Asia/Singapore",
      "Asia/Tokyo", "Australia/Sydney", "UTC",
    ]) {
      expect(WORK_TIMEZONES).toContain(zone);
    }
  });

  test("has no zone twice", () => {
    expect(new Set(WORK_TIMEZONES).size).toBe(WORK_TIMEZONES.length);
  });

  test("every entry is a real time zone the runtime understands (the hours check would throw on a typo)", () => {
    for (const zone of WORK_TIMEZONES) {
      expect(() => new Intl.DateTimeFormat("en-US", { timeZone: zone })).not.toThrow();
    }
  });

  test("the default zone is one of them", () => {
    expect(WORK_TIMEZONES).toContain(DEFAULT_WORK_TIMEZONE);
  });
});
