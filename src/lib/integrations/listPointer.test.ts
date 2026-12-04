import { describe, expect, test } from "bun:test";
import { valueAtJsonPointer } from "@/lib/grid/json-pointer";
import { getIntegrationAction } from "./catalog";
import { listStartPointer } from "./listPointer";

const col = (integrationKey: string, actionKey: string, outputKey: string) => ({ integrationKey, actionKey, outputKey });

describe("listStartPointer", () => {
  test("Hunter: the emails column opens the list at /data/emails of the stored answer", () => {
    const response = { data: { domain: "acme.com", emails: [{ value: "a@acme.com" }, { value: "b@acme.com" }] }, meta: {} };
    const pointer = listStartPointer(col("hunter", "find-emails-by-company", "emails"), [{}]);
    expect(pointer).toBe("/data/emails");
    expect(valueAtJsonPointer(response, pointer!)).toEqual(response.data.emails);
  });

  test("Snov domain search: related domains open at /data/related_domains", () => {
    const response = { data: { related_domains: ["acme.io"] } };
    const pointer = listStartPointer(col("snov", "domain-search", "relatedDomains"), ["acme.io"]);
    expect(valueAtJsonPointer(response, pointer!)).toEqual(["acme.io"]);
  });

  test("Snov profile by email: lists that sit at the root of the answer keep the root pointer", () => {
    const response = { social: [{ type: "linkedin" }], currentJobs: [{ title: "CEO" }] };
    expect(valueAtJsonPointer(response, listStartPointer(col("snov", "profile-by-email", "social"), [1])!)).toEqual(response.social);
    expect(valueAtJsonPointer(response, listStartPointer(col("snov", "profile-by-email", "currentJobs"), [1])!)).toEqual(response.currentJobs);
  });

  test("CNPJ keeps working: partners open at /socios", () => {
    expect(listStartPointer(col("cnpj", "lookup-cnpj", "socios"), [{}])).toBe("/socios");
  });

  test("a column made from the tree carries its own pointer", () => {
    expect(listStartPointer(col("hunter", "find-emails-by-company", "response:/data/emails"), [{}])).toBe("/data/emails");
  });

  test("no pointer when the cell holds no list, or the action does not ask for it", () => {
    expect(listStartPointer(col("hunter", "find-emails-by-company", "emails"), "x")).toBeNull();
    expect(listStartPointer(col("hunter", "find-emails-by-company", "emails"), null)).toBeNull();
    expect(listStartPointer(col("snov", "linkedin-profile-info", "skills"), ["a"])).toBeNull();
  });

  test("every output of an opted-in action that is not at the root declares where its list is", () => {
    for (const [integration, key, outputs] of [["hunter", "find-emails-by-company", ["emails"]], ["snov", "domain-search", ["relatedDomains"]]] as const) {
      const action = getIntegrationAction(integration, key)!;
      expect(action.listsAsFound).toBe(true);
      for (const output of outputs) expect(action.outputs.find((o) => o.key === output)?.listPointer).toMatch(/^\/data\//);
    }
  });
});
