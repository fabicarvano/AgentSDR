import { describe, expect, test } from "bun:test";
import { valueAtJsonPointer } from "@/lib/grid/json-pointer";
import { getIntegration, getIntegrationAction } from "./catalog";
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

  // Shapes of the stored answer (the provider body) taken from each handler. The cell holds the list; the panel
  // must start at the same list in the stored answer.
  const LIST = [{ id: 1 }, { id: 2 }];
  const CASES: Array<[string, string, string, unknown]> = [
    ["apollo", "find-people-at-company-by-job-title", "people", { people: LIST, pagination: {} }],
    ["apollo", "find-saved-contacts", "contacts", { contacts: LIST }],
    ["apollo", "find-open-jobs", "jobs", { organization_job_postings: LIST }],
    ["cleanlist", "search-people", "people", { results: LIST, next: null }],
    ["cleanlist", "search-companies", "companies", { results: LIST }],
    ["companyenrich", "search-companies", "companies", { items: LIST, page: 1 }],
    ["companyenrich", "search-people", "people", { items: LIST, page: 1 }],
    ["icypeas", "find-people-at-company", "people", { leads: LIST }],
    ["rocketreach", "find-phone-number", "phoneNumbers", { phones: LIST, name: "x" }],
    ["rocketreach", "enrich-company", "technologies", { techstack: LIST, name: "x" }],
    ["leadmagic", "find-personal-email", "personalEmails", { personal_emails: LIST }],
    ["leadmagic", "find-active-job-openings", "jobs", { signals: LIST }],
    ["semrush", "get-competitors-in-paid-search", "competitors", LIST],
    ["semrush", "get-company-traffic-sources", "trafficSources", LIST],
    ["semrush", "get-company-top-pages", "topPages", LIST],
    ["semrush", "get-company-social-media-engagement", "socialMedia", LIST],
    ["semrush", "get-company-website-traffic-geographic-distribution", "geography", LIST],
  ];

  test.each(CASES)("%s %s: the %s column opens the list it shows", (integration, actionKey, output, response) => {
    const pointer = listStartPointer(col(integration, actionKey, output), LIST);
    expect(pointer).not.toBeNull();
    expect(valueAtJsonPointer(response, pointer!)).toEqual(LIST);
  });

  test("every list output of an opted-in action is covered: it declares where its list sits, or sits at the root", () => {
    const covered = new Set(CASES.map(([integration, action, output]) => `${integration}/${action}/${output}`));
    const atRoot = new Set(["cnpj/lookup-cnpj", "snov/profile-by-email"]);
    for (const integration of ["apollo", "cleanlist", "companyenrich", "icypeas", "rocketreach", "leadmagic", "semrush", "hunter", "snov", "cnpj"]) {
      for (const action of getIntegration(integration)!.actions.filter((candidate) => candidate.listsAsFound)) {
        for (const output of action.outputs.filter((candidate) => candidate.columnType === "json")) {
          const known = covered.has(`${integration}/${action.key}/${output.key}`) || atRoot.has(`${integration}/${action.key}`) || output.listPointer !== undefined;
          // Whole-answer outputs ("Full response") are objects, never lists: they are not shown as Found.
          const wholeAnswer = /^(data|company|profile|person|result|details)$/.test(output.key);
          expect(known || wholeAnswer).toBe(true);
        }
      }
    }
  });
});
