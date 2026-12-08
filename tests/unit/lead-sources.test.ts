// Lead sources (Carson, 2026-11-29, decision register part G): Ad, Word of mouth, Canvass and Storm opportunity are
// added to the domain list; every source starts a full Lead; the database enum gains the four with the server step.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { LEAD_SOURCES, LEAD_SOURCES_AWAITING_MIGRATION, SOURCE_NOT_STORED_YET, STORED_LEAD_SOURCES, type LeadSource } from "../../packages/domain/src/leads";
import { createOrOpenProject } from "../../server/projects";

const dbEnum = () => {
  const sql = readFileSync(new URL("../../db/migrations/002_leads_projects.sql", import.meta.url), "utf8");
  const m = /create type lead_source as enum \(([^)]*)\)/.exec(sql);
  return m ? [...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]) : [];
};

describe("lead sources (part G, 2026-11-29)", () => {
  it("adds Ad, Word of mouth, Canvass and Storm opportunity, with their words", () => {
    expect(LEAD_SOURCES.ad).toBe("Ad");
    expect(LEAD_SOURCES.word_of_mouth).toBe("Word of mouth");
    expect(LEAD_SOURCES.canvass).toBe("Canvass");
    expect(LEAD_SOURCES.storm_opportunity).toBe("Storm opportunity");
  });
  it("keeps the eight earlier sources unchanged, Other last", () => {
    expect(LEAD_SOURCES).toMatchObject({ phone_call: "Phone call", website_form: "Website form", referral: "Referral", yard_sign: "Yard sign", repeat_customer: "Repeat customer", neighbor_of_rooftec_job: "Neighbor of a Rooftec job", city_permit_record: "City permit record", other: "Other" });
    expect(Object.keys(LEAD_SOURCES)).toHaveLength(12);
    expect(Object.keys(LEAD_SOURCES).at(-1)).toBe("other");
  });
  it("has every word once", () => {
    const words = Object.values(LEAD_SOURCES);
    expect(new Set(words).size).toBe(words.length);
  });
  it("names the four the database enum does not hold yet, and no other (no migration in this step)", () => {
    const db = dbEnum();
    expect(db.length).toBe(8);
    const missing = (Object.keys(LEAD_SOURCES) as LeadSource[]).filter((k) => !db.includes(k));
    expect([...missing].sort()).toEqual([...LEAD_SOURCES_AWAITING_MIGRATION].sort());
  });
  it("stores only the sources the database enum holds", () => {
    expect([...STORED_LEAD_SOURCES].sort()).toEqual([...dbEnum()].sort());
  });
});

// Code review 7 (2026-11-29): the server validated against LEAD_SOURCES, so "canvass" passed validation, ran the
// duplicate checks and the property write, and failed at the insert with the database's bare "That value is not allowed."
describe("the server and the sources awaiting the migration", () => {
  const actor = { userId: "00000000-0000-4000-8000-000000000001", companyId: "00000000-0000-4000-8000-000000000002", role: "owner" } as never;
  const body = (leadSource: string) => ({ idempotencyKey: "synthetic-key-1", workType: "replacement", leadSource, accountableUserId: "00000000-0000-4000-8000-000000000001", nextAction: "Call back", nextActionDue: "2026-12-01" });

  it.each([...LEAD_SOURCES_AWAITING_MIGRATION])("refuses %s with a clear message before anything but the same-request lookup runs", async (k) => {
    const queries: string[] = [];
    const c = { query: async (q: string) => (queries.push(q), { rows: [] }) } as never;
    await expect(createOrOpenProject(c, actor, body(k))).rejects.toMatchObject({ status: 400, message: SOURCE_NOT_STORED_YET });
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatch(/idempotency_key/);
  });
});
