import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { leadBag, NO_ACTIONS, NO_UI, type LeadHead, type MayV } from "../../app/pages/project/lead/bag";
import { speedNote } from "../../app/pages/project/lead/repin-keys";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// Sample 4 (2026-12-15): the Speed to lead sentence names the zone the page draws its times in, and says plainly how business minutes count.
// The design (and so the sample render) keeps its old sentence through the hole `pgSpNote`.
const OLD = "Times are Central. Business minutes count Mon to Fri 8:00 to 5:30 and Sat 9:00 to 5:00.";
const CLAUSE = "Business minutes count the company's business hours, in the company's time zone.";
const ALL: MayV = { manage: true, consent: true, leadFrom: true, language: true, historyConfirm: true, movePin: true, dnc: true, logCall: true, bookVisit: true };
const head = (city: string): LeadHead => ({
  id: "22222222-2222-2222-2222-222222222222", jobNumber: "P-1001", status: "open", revision: 1, work_type: "replacement", lead_source: "referral", address_line: "1 Test Rd", unit: null, city,
  sales_language: "en", inquiry_received_at: "2026-12-01T16:00:00.000Z", first_contact_at: "2026-12-01T16:20:00.000Z", retirement_reason: null,
  may: ALL, mayText: true, contacts: [], appointments: [], calls: [], history: [],
} as unknown as LeadHead);
const noteOf = (timeZone: string, city: string) => leadBag({
  jobId: "22222222-2222-2222-2222-222222222222", role: "owner_admin", timeZone, data: { head: head(city), step: { id: "leads", label: "Leads" }, levels: null, assignedToMe: null },
  now: new Date("2026-12-10T16:00:00Z"), offline: false, asOf: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS,
}).pgSpNote;

describe("the Lead page's Speed to lead note", () => {
  it("names Mountain on a Missoula job and does not claim the design's hours", () => {
    const n = noteOf("America/Denver", "Missoula") as string;
    expect(n).toBe("Times are Mountain. " + CLAUSE);
    expect(n).not.toMatch(/Central|8:00|5:30/);
  });
  it("keeps Central on a Sioux Falls job and names other zones, never silently Central", () => {
    expect(noteOf("America/Chicago", "Sioux Falls")).toBe("Times are Central. " + CLAUSE);
    expect(speedNote("America/New_York")).toBe("Times are Eastern. " + CLAUSE);
    expect(speedNote("America/Los_Angeles")).toBe("Times are Pacific. " + CLAUSE);
    expect(speedNote("America/Anchorage")).toBe("Times are in the job's time zone, Alaska. " + CLAUSE);
  });
  it("has Spanish rows for the new sentences", () => {
    for (const k of ["app.times-are-in-the-job-s-time-zone-x", "app.business-minutes-count-the-company-s-business-hours-in-the-company-s-time-zone"]) {
      expect((en as Record<string, string>)[k]).toBeTruthy();
      expect((es as Record<string, string>)[k]).toBeTruthy();
    }
  });
  it("the design's logic and the generated page keep the old sentence for the sample", () => {
    const sample = readFileSync(new URL("../../app/sample/lead-design.ts", import.meta.url), "utf8");
    const design = readFileSync(new URL("../../design/canvas/v1/Project-Lead.dc.html", import.meta.url), "utf8");
    expect(sample).toContain(`pgSpNote: '${OLD}'`);
    expect(design).toContain(`pgSpNote: '${OLD}'`);
    expect(design).toContain("<p class=\"pg-meta\">{{pgSpNote}}</p>");
    expect(readFileSync(new URL("../../app/ui/generated/_pages/Project-Lead.tsx", import.meta.url), "utf8")).toContain("{I(v.pgSpNote)}");
  });
});
