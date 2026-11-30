import { describe, expect, test } from "bun:test";
import { connectionSlug } from "./slug";

describe("connectionSlug", () => {
  test.each([
    ["https://www.linkedin.com/in/Maria-Silva/", "maria-silva"],
    ["http://br.linkedin.com/in/maria-silva?trk=abc", "maria-silva"],
    ["linkedin.com/in/jo%C3%A3o-souza", "joão-souza"],
    ["  https://linkedin.com/in/ana-lima#about  ", "ana-lima"],
    ["www.linkedin.com/in/ana-lima", "ana-lima"],
    ["https://mobile.linkedin.com/in/Ana-Lima/", "ana-lima"],
  ])("a public profile URL %p gives the slug %p", (input, slug) => {
    expect(connectionSlug(input)).toBe(slug);
  });

  test.each([
    ["a bare slug", "maria-silva"],
    ["a single word", "Maria"],
    ["a placeholder word", "pendente"],
    ["a dash", "-"],
    ["another site", "www.google.com"],
    ["free text", "Maria Silva"],
    ["free text in Portuguese", "não tenho"],
    ["a Sales Navigator lead", "https://www.linkedin.com/sales/lead/ACwAAB1234567890abcdefgh"],
    ["a member URN dressed as a profile", "https://www.linkedin.com/in/ACoAABxyz1234567890abcdefgh"],
    ["a company page", "https://www.linkedin.com/company/acme"],
  ])("%s is not verifiable", (_label, input) => {
    expect(connectionSlug(input)).toBeNull();
  });

  test("nothing in, nothing out", () => {
    expect(connectionSlug(null)).toBeNull();
    expect(connectionSlug(undefined)).toBeNull();
    expect(connectionSlug("   ")).toBeNull();
  });
});
