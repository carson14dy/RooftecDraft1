import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { agreementBag, type AgreementInput, NO_ACTIONS, NO_UI } from "../../app/pages/project/agreement/bag";
import { type AgreementPage, type PageData } from "../../app/pages/project/agreement/data";
import { ruleSetHeld } from "../../app/pages/project/agreement/rule-set";
import { wordKey } from "../../app/pages/project/agreement/words";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Agreement";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// A60c: an Agreement tab for a job whose rule set is unknown (an area with no rules yet): the reason in words, the legal clocks read unknown, no Prepare.
// Synthetic data only.
const JOB = "11111111-1111-1111-1111-111111111111";
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Billings" };
const overview = { step: { id: "agreement", label: "Agreement", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Collect", on: "2026-12-20" } }, sections: [], funding: "cash" } as never;
const company = { companyPhone: "605-555-0100", legalName: "Dash Test Roofing LLC", legalAddress: "1 Test Way, Sioux Falls, SD", cityLicenseNo: "CL-1", exciseLicenseNo: "EX-1", notSet: [], timeZone: "America/Chicago", timeZoneMatches: true };
const page = (o: Record<string, unknown> = {}): AgreementPage =>
  ({
    project: { id: JOB, addressLine: "700 Dash Test Ave", unit: null, city: "Billings" }, can: { manage: true, send: true, payment: true, attach: true }, salesLanguage: "en",
    rulesPack: { version: "synthetic-1", counsel: "pending", sha256: "0".repeat(64), line: "Rules pack vsynthetic-1 - pending counsel" },
    company, eligibleVersions: [{ id: "v1", number: 1, state: "approved", documentSha256: null, validUntil: { known: true, value: "2026-12-30" } }],
    contacts: [{ projectContactId: "c1", contactId: "k1", role: "owner", name: "Wren Example", eRecords: { sms: null, email: null }, points: [] }],
    members: [], today: "2026-12-10", agreement: null, history: [], orderGate: { allowed: false, releaseAt: "x", reasons: [] }, payments: null, ...o,
  }) as never;
const data = (p: AgreementPage): PageData => ({ head, overview, agreement: p, company: "skipped", deliveries: { deliveries: [] }, levels: null }) as never;
const input = (d: PageData, over: Partial<AgreementInput> = {}): AgreementInput => ({ jobId: JOB, role: "owner_admin", data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over });
const bagOf = (p: AgreementPage, over: Partial<AgreementInput> = {}) => agreementBag(input(data(p), over));
const flat = (b: Record<string, unknown>) => (renderToStaticMarkup(Page(b as never)) + renderToStaticMarkup(PageAfter(b as never))).replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

const MT = { known: false, reason: "Montana rules not set yet" };

describe("the rule set is unknown", () => {
  it("says why in plain words, reads the clocks unknown and offers no Prepare", () => {
    const b = bagOf(page({ ruleSet: MT }));
    expect(b).toMatchObject({ pg41Prep: true, pgPrepOwner: false, pgPrepVoid: true });
    expect(b.pgPrepVoidLine).toBe("Montana rules not set yet. This job's cancellation clocks read unknown, and the agreement stays held until its rules are set.");
    expect(b).toMatchObject({ pgXClkOn: true, pgXClkNote: false, pgXClk: [{ k: "Cancellation windows", v: "unknown" }] });
    const text = flat(b);
    expect(text).toContain("Montana rules not set yet. This job's cancellation clocks read unknown");
    expect(text).not.toContain("Prepare the agreement…");
  });
  it("holds the same for a job with no area and for rules missing from this version", () => {
    expect(ruleSetHeld(page({ ruleSet: { known: false, reason: "This job has no area yet, so its rules are unknown" } }))).toMatch(/^This job has no area yet/);
    expect(ruleSetHeld(page({ ruleSet: { known: false, reason: "The WA rules are not in this version of Rooftec" } }))).toMatch(/^The WA rules are not in this version of Rooftec\. /);
  });
  it("every sentence it can write has a row in both word files", () => {
    const rows = ["{1} rules not set yet", "The {1} rules are not in this version of Rooftec", "This area's rules are not set yet", "This job has no area yet, so its rules are unknown", "{1}. This job's cancellation clocks read unknown, and the agreement stays held until its rules are set.", "Cancellation windows"];
    for (const r of rows) {
      const k = wordKey(r);
      expect((en as Record<string, string>)[k], k).toBeTruthy();
      expect((es as Record<string, string>)[k], k).toBeTruthy();
    }
  });
});

describe("the rule set is known or absent: the page is as it was", () => {
  it("a known rule set and no rule set draw the same bag", () => {
    const none = bagOf(page());
    const known = bagOf(page({ ruleSet: { known: true, key: "SD" } }));
    expect(Object.keys(known)).toEqual(Object.keys(none));
    expect(JSON.stringify(known, (_k, v) => (typeof v === "function" ? "fn" : v))).toBe(JSON.stringify(none, (_k, v) => (typeof v === "function" ? "fn" : v)));
    expect(none).toMatchObject({ pgPrepOwner: true, pgPrepVoid: false });
    expect(ruleSetHeld(page())).toBeNull();
    expect(ruleSetHeld(page({ ruleSet: { known: true, key: "SD" } }))).toBeNull();
  });
  it("the file reads every rule-set sentence through t()", () => {
    expect(readFileSync("app/pages/project/agreement/rule-set.ts", "utf8")).toContain('t("This area');
  });
});
