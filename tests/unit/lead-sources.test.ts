// Lead sources (Carson, 2026-11-29, decision register part G): Ad, Word of mouth, Canvass and Storm opportunity are
// added to the domain list; every source starts a full Lead; the database enum gains the four with the server step.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { LEAD_SOURCES, STORED_LEAD_SOURCES } from "../../packages/domain/src/leads";

describe("lead sources (part G, 2026-11-29)", () => {
  it("adds Ad, Word of mouth, Canvass and Storm opportunity, with their words", () => {
    expect(LEAD_SOURCES.ad).toBe("Ad");
    expect(LEAD_SOURCES.word_of_mouth).toBe("Word of mouth");
    expect(LEAD_SOURCES.canvass).toBe("Canvass");
    expect(LEAD_SOURCES.storm_opportunity).toBe("Storm opportunity");
  });
  it("keeps the earlier sources unchanged, Other last", () => {
    expect(LEAD_SOURCES).toMatchObject({ phone_call: "Phone call", website_form: "Website form", referral: "Referral", yard_sign: "Yard sign", repeat_customer: "Repeat customer", neighbor_of_rooftec_job: "Neighbor of a Rooftec job", city_permit_record: "City permit record", other: "Other" });
    expect(Object.keys(LEAD_SOURCES)).toHaveLength(13);
    expect(Object.keys(LEAD_SOURCES).at(-1)).toBe("other");
  });
  it("has every word once", () => {
    const words = Object.values(LEAD_SOURCES);
    expect(new Set(words).size).toBe(words.length);
  });
  it("stores every source: booking and the four of 2026-11-29 are in the database enum (migration 040)", () => {
    const sql = readFileSync(new URL("../../db/migrations/040_job_numbers_steps.sql", import.meta.url), "utf8");
    const added = [...sql.matchAll(/alter type lead_source add value if not exists '([a-z_]+)'/g)].map((x) => x[1]);
    expect([...added].sort()).toEqual(["ad", "booking", "canvass", "storm_opportunity", "word_of_mouth"]);
    expect([...STORED_LEAD_SOURCES].sort()).toEqual(Object.keys(LEAD_SOURCES).sort());
  });
  it("keeps the enum as it is: the list is stored beside it in migration 191, and no migration of this lane touches project", () => {
    const sql = readFileSync(new URL("../../db/migrations/191_company_lead_source.sql", import.meta.url), "utf8");
    expect(sql).toMatch(/create table company_lead_source/);
    expect(sql).toMatch(/create table project_lead_source/);
    expect(sql).not.toMatch(/alter table project\b/);
    expect(sql).not.toMatch(/alter type lead_source/);
    // The built-in keys a stored row may carry are the enum's, and an added key is custom_ and 12 hex digits.
    expect(sql).toContain("custom_[0-9a-f]{12}");
  });
});
