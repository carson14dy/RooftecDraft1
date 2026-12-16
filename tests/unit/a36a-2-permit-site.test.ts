import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NO_ACTIONS, productionBag, type ProductionInput } from "../../app/pages/project/production/bag";
import { type EntryView, LOADING, type PageData, type PermitBody, type PermitRecordView, type ReadinessBody, type SiteReviewView } from "../../app/pages/project/production/data";
import { mayRecordPermit, mayRecordSite, permitPrefill } from "../../app/pages/project/production/permit-bag";
import { changeLine, feeShown, runCheck, runCheckUse, runLookup, runLookUse, runPermitSave, runSiteSave } from "../../app/pages/project/production/permit-save";
import { press } from "../../app/pages/project/production/save";
import type { SaveEnv } from "../../app/pages/project/production/save";
import { NO_UI, type UiState } from "../../app/pages/project/production/ui";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Production";

// A36a-2: the Production page's permit card, its PG-77 and PG-CA sheets, the site card and its review sheet (the kit sheet P-79). Synthetic data only; fetch is replaced, so no network and
// no call to the City is made.
const JOB = "11111111-1111-1111-1111-111111111111";
const AT = "2026-12-10T18:00:00.000Z";
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const entry = (over: Partial<EntryView> = {}): EntryView => ({
  id: "e1", kind: "install", startsOn: "2026-12-14", endsOn: "2026-12-15", status: "tentative", crewMemberId: "cm1", supersedesId: null, rescheduleReason: null, moveGroup: null,
  confirmationNote: null, confirmationDocumentId: null, createdBy: "u1", createdAt: AT, isHead: true, crewMemberName: "Pat Crew", createdByName: "Wren Tester", ...over,
});
const SCHEDULE = { entries: [entry()], heads: { install: "e1", delivery: null } };
const READY: ReadinessBody = { facts: [], allowed: { ok: true }, factsSha256: "ab".repeat(32), current: { agreementId: "a1", contractVersionId: "cv-2", workOrderVersionId: "w2", scheduleEntryId: "e1" }, signoffs: [], changedSinceSignoff: [] };
const review = (over: Partial<SiteReviewView> = {}): SiteReviewView => ({ id: "r1", scheduleEntryId: "e1", weatherOk: true, siteOk: false, safetyNote: "Power line over the drive", createdBy: "u9", createdAt: AT, ...over });
const permit = (over: Partial<PermitRecordView> = {}): PermitRecordView => ({
  id: "pm1", permitRequired: "yes", noPermitReason: null, status: "pulled", authority: "City of Sioux Falls", permitNumber: "SYN-0001", appliedOn: "2026-12-01", issuedOn: "2026-12-05", finaledOn: null,
  inspections: [{ name: "Inspection", on: "2026-12-20", result: "scheduled", note: null }], postedCardPhotoId: null, fileIds: [], sources: {}, expires: { known: false, reason: "PRM-1 is not set" }, createdBy: "u1", createdAt: AT,
  ...over,
});
const withFee = permit({ feeCents: "12500", cardFeeCents: null });
const body = (p: PermitRecordView | null): PermitBody => ({ permit: p, defaults: { permitRequired: "yes", authority: "City of Sioux Falls" }, expiry: { expiryDaysSet: false, warningDaysSet: false } });
const ACCESS = [{ area: "production", level: "full" }, { area: "permitRecord", level: "full" }];
const data = (over: Partial<PageData> = {}): PageData => ({
  ...LOADING, head, overview: "denied", levels: { production: "full", payments: "full" }, access: ACCESS, readiness: { ...READY, siteReviews: [review()] }, schedule: SCHEDULE,
  workOrders: { headId: null, workOrders: [] }, workDays: { proposals: [] }, crew: { assigned: [], available: [] }, permit: body(withFee), assignedToMe: null, readAt: null, ...over,
});
const live = (role: string, extra: Partial<PageData> = {}, more: Partial<ProductionInput> = {}) => productionBag({ jobId: JOB, role: role as never, data: data(extra), now: null, online: true, act: NO_ACTIONS, ...more });
const ui = (over: Partial<UiState>): UiState => ({ ...NO_UI, ...over });
const textOf = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "function" ? undefined : x));
const rows = (v: Record<string, unknown>) => v.pgPermits as Array<Record<string, unknown>>;
const GC_ASSIGNED = { assignedToMe: true, generalContractors: 2 };
const GC_OTHER = { assignedToMe: false, generalContractors: 2 };

describe("the permit card, by role", () => {
  it("is drawn for every office role from the permit read, with the server's own words and no owner, contractor, phone or email", () => {
    for (const r of ["owner_admin", "project_manager", "estimator", "general_contractor"]) {
      const v = live(r, r === "general_contractor" ? GC_ASSIGNED : {});
      expect(v.pgPermitCard, r).toBe(true);
      expect(rows(v)).toHaveLength(1);
      expect(rows(v)[0]!.head, r).toBe("Current · Permit required: Yes · Pulled");
      expect(rows(v)[0]!.rows, r).toContain("Permit number: SYN-0001");
      expect(rows(v)[0]!.rows, r).toContain("Permit issued on Dec 5, 2026");
      expect(rows(v)[0]!.rows, r).toContain("Expires: unknown");
      expect(textOf(v), r).not.toMatch(/contractor name|owner name|mailing/i);
    }
  });

  it("prints the fee only when the read carried it: the Owner's and the General contractor's read does, the Project manager's and Sales' does not", () => {
    const fee = live("owner_admin");
    expect(rows(fee)[0]!.hasFees).toBe(true);
    expect(rows(fee)[0]!.fees).toBe("Permit fee: $125.00 · Card service fee: not entered");
    // The same record as the server sends it to a role without permit.fee: no fee keys at all.
    const without = live("project_manager", { permit: body(permit()) });
    expect(rows(without)[0]!.hasFees).toBe(false);
    expect(rows(without)[0]!.fees).toBe("");
    expect(textOf(without)).not.toMatch(/\$\d/);
    expect(feeShown(withFee, "estimator")).toBe(true);
    expect(feeShown(permit(), "owner_admin")).toBe(false);
    expect(feeShown(null, "owner_admin")).toBe(true);
    expect(feeShown(null, "general_contractor")).toBe(true);
    expect(feeShown(null, "project_manager")).toBe(false);
    expect(feeShown(null, "estimator")).toBe(false);
  });

  it("lets the Owner or an Admin and the General contractor of the job record, and the Project manager and Sales only read", () => {
    expect(live("owner_admin").pgPermitRec).toBe(true);
    expect(live("general_contractor", GC_ASSIGNED).pgPermitRec).toBe(true);
    for (const r of ["project_manager", "estimator"]) {
      const v = live(r);
      expect(v.pgPermitRec, r).toBe(false);
      expect(v.pgPermitReadOn, r).toBe(true);
      expect(v.pgPermitRead, r).toBe("The Owner, an Admin and the General contractor record the permit. You read it.");
    }
  });

  it("fails closed for the General contractor: not his job with two in the company, no Permit record Full, or no access answer", () => {
    expect(live("general_contractor", GC_OTHER).pgPermitRec).toBe(false);
    expect(live("general_contractor", { ...GC_ASSIGNED, access: [{ area: "production", level: "full" }, { area: "permitRecord", level: "read" }] }).pgPermitRec).toBe(false);
    expect(live("general_contractor", { ...GC_ASSIGNED, access: null }).pgPermitRec).toBe(false);
    expect(mayRecordPermit("general_contractor", data({ ...GC_ASSIGNED, access: [{ area: "permitRecord", level: "read", partial: ["permit.record"] }] }))).toBe(true);
    expect(mayRecordPermit("crew" as never, data())).toBe(false);
  });

  it("reads 'Not read' for a refused read, and never claims no permit for a job with none recorded", () => {
    const denied = live("estimator", { permit: "denied" });
    expect(denied.pgPermitReadOn).toBe(true);
    expect(denied.pgPermitRead).toBe("Not read for your role: the permit.");
    expect(rows(denied)).toEqual([]);
    expect(live("owner_admin", { permit: "unavailable" }).pgPermitRead).toBe("Cannot be shown right now: the permit.");
    expect(live("owner_admin", { permit: "denied" }).pgPermitRec).toBe(false);
    const empty = live("owner_admin", { permit: body(null) });
    expect(rows(empty)[0]!.head).toBe("No permit record on this job yet.");
    expect(rows(empty)[0]!.rows).toBe("By the address, a permit is required: Yes. Nothing is recorded yet.");
    const unknown = live("owner_admin", { permit: { ...body(null), defaults: { permitRequired: "unknown", authority: null } } });
    expect(unknown.pgPermitNone).toBe(true);
    expect(rows(unknown)).toEqual([]);
  });

  it("words a stored inspection's fixed note on read, and leaves a note a person typed as it is", () => {
    const v = live("owner_admin", { permit: body(permit({ inspections: [
      { name: "Inspection", on: "2026-12-20", result: "scheduled", note: "requested 2026-12-09; window 8 to 12" },
      { name: "Inspection", on: null, result: "passed", note: "requested 2026-12-09" },
      { name: "Rough", on: null, result: "failed", note: "Call the day before" },
      { name: "Final", on: null, result: "passed", note: null },
    ] })) });
    expect((rows(v)[0]!.insp as Array<{ t: string }>).map((x) => x.t)).toEqual([
      "Inspection: inspection day Dec 20, 2026 · result Scheduled · Inspection requested on Dec 9, 2026 · Time window: 8 to 12",
      "Inspection: inspection day a day not entered · result Passed · Inspection requested on Dec 9, 2026",
      "Rough: inspection day a day not entered · result Failed · Call the day before",
      "Final: inspection day a day not entered · result Passed",
    ]);
  });

  it("prints a recorded 'No permit needed' with its reason, and the source line of a City value as the server says it", () => {
    const no = live("owner_admin", { permit: body(permit({ permitRequired: "no", noPermitReason: "Synthetic: repair only", status: null, authority: null, permitNumber: null, appliedOn: null, issuedOn: null, inspections: [] })) });
    expect(rows(no)[0]!.head).toBe("Current · Permit required: No");
    expect(rows(no)[0]!.rows).toBe("Reason for no permit: Synthetic: repair only");
    const city = live("owner_admin", { permit: body(permit({ sources: { status: { kind: "city", on: "2026-12-06", confirmedBy: "Wren Tester", line: "From the City, 2026-12-06, confirmed by Wren Tester" } } })) });
    expect(rows(city)[0]!.hasCity).toBe(true);
    expect(rows(city)[0]!.city).toBe("From the City, 2026-12-06, confirmed by Wren Tester");
  });
});

describe("PG-77, record permit", () => {
  const open = (role: string, f: Record<string, string> = {}, extra: Partial<PageData> = {}, more: Partial<ProductionInput> = {}) =>
    live(role, extra, { ui: ui({ sheet: "permit", permitId: "pm1", f }), now: new Date("2026-12-11T18:00:00Z"), ...more });

  it("opens only for a person who records, and offers 'No permit needed' to the Owner or an Admin alone", () => {
    const labels = (v: Record<string, unknown>) => (v.pgReqs as Array<{ label: string }>).map((o) => o.label);
    expect(labels(open("owner_admin"))).toEqual(["Yes", "No", "Unknown"]);
    const gc = open("general_contractor", {}, GC_ASSIGNED);
    expect(labels(gc)).toEqual(["Yes", "Unknown"]);
    expect(gc.pgReqGcNote).toBe(true);
    expect(gc.pgNoNote).toBe("Only the Owner or an Admin records No, with a reason.");
    expect(open("owner_admin").pgReqGcNote).toBe(false);
    expect(open("owner_admin", { req: "no" }).pgReqNo).toBe(true);
    expect(open("general_contractor", { req: "no" }, GC_ASSIGNED).pgReqNo).toBe(false);
  });

  it("draws the fee fields only for a role the read gave the fee to", () => {
    expect(open("owner_admin", { req: "yes" }).pgFeeOn).toBe(true);
    expect(open("owner_admin", { req: "unknown" }).pgFeeOn).toBe(false);
    expect(open("owner_admin", { req: "yes" }, { permit: body(permit()) }).pgFeeOn).toBe(false);
  });

  it("opens with the record's own values, the fee included for a role that sees it, and the address default for a first record", () => {
    expect(permitPrefill(withFee, null, "owner_admin")).toMatchObject({ req: "yes", status: "pulled", number: "SYN-0001", applied: "Dec 1, 2026", issued: "Dec 5, 2026", finaled: "", fee: "$125.00", cardFee: "" });
    expect(permitPrefill(permit(), null, "owner_admin")).not.toHaveProperty("fee");
    expect(permitPrefill(null, { permitRequired: "yes", authority: "City of Sioux Falls" }, "general_contractor")).toMatchObject({ req: "yes", status: "drafted", authority: "City of Sioux Falls", fee: "" });
  });

  it("holds the lookup and the save while one is running or offline, and says why", () => {
    const off = open("owner_admin", {}, {}, { online: false });
    expect(off.pgLookOff).toBe(true);
    expect(off.pgLookOffLine).toBe("Looking up at the City needs a connection.");
    expect(off.pgSaveOff).toBe(true);
    expect(off.pgOffLine).toBe("Recording the permit needs a connection. Nothing was saved.");
    const running = open("owner_admin", {}, {}, { ui: ui({ sheet: "permit", permitId: "pm1", look: { running: true, state: "", message: null, cityNote: null, results: [], asOfText: null, credit: null } }) });
    expect(running.pgLookOff).toBe(true);
    expect(running.pgSaveOff).toBe(true);
    expect(open("owner_admin").pgLookOff).toBe(false);
    expect(open("owner_admin", {}, {}, { ui: ui({ sheet: "permit", permitId: "pm1", busy: true }) }).pgPermitLabel).toBe("Recording…");
  });

  const result = { source: "stored", permitNumber: "SYN-0001", status: "Issued", appliedOn: "2026-12-01", issuedOn: "2026-12-05", finalizedOn: null, usable: true, refusal: null, flags: [], changes: [{ field: "status", from: "applied", to: "pulled" }], token: "sealed.token" } as const;
  const looked = (results: unknown[], over: Record<string, unknown> = {}) => ({ running: false, state: "found", message: null, cityNote: null, results: results as never, asOfText: "City data as of 2026-12-08", credit: "Source: City of Sioux Falls", ...over });

  it("draws one usable result with what it would change, and 'Use these' only for a result the server sealed", () => {
    const v = open("owner_admin", {}, {}, { ui: ui({ sheet: "permit", permitId: "pm1", look: looked([result]) }) });
    expect(v.pgLookRes).toBe(true);
    expect((v.pgLookRows as Array<{ k: string; v: string }>).map((r) => `${r.k}=${r.v}`)).toEqual(["Number=SYN-0001", "Status=Issued", "Applied=2026-12-01", "Issued=2026-12-05", "Finaled=not listed"]);
    expect(v.pgLookChg).toEqual([{ t: "Status: Applied → Pulled" }]);
    expect(v.pgLookAsOf).toBe("City data as of 2026-12-08 · Source: City of Sioux Falls");
    const unusable = open("owner_admin", {}, {}, { ui: ui({ sheet: "permit", permitId: "pm1", look: looked([{ ...result, usable: false, token: null, refusal: "Address does not match" }]) }) });
    expect(unusable.pgLookRes).toBe(false);
    expect(unusable.pgLookMis).toBe(true);
    expect(unusable.pgLookMisText).toBe("Address does not match");
    const several = open("owner_admin", {}, {}, { ui: ui({ sheet: "permit", permitId: "pm1", look: looked([result, result], { state: "several" }) }) });
    expect(several.pgLookRes).toBe(false);
    expect(several.pgLookMisText).toBe("Several results at this address. Type the permit number and look up again.");
  });

  it("says the City is unavailable in the server's words, and shows the server's message for no result", () => {
    expect(open("owner_admin", {}, {}, { ui: ui({ sheet: "permit", permitId: "pm1", look: looked([], { state: "unavailable", message: "City lookup unavailable. Enter the permit by hand." }) }) }).pgLookUnavail).toBe(true);
    const none = open("owner_admin", {}, {}, { ui: ui({ sheet: "permit", permitId: "pm1", look: looked([], { state: "none", message: "No permit with that number in the City's data" }) }) });
    expect(none.pgLookMis).toBe(true);
    expect(none.pgLookMisText).toBe("No permit with that number in the City's data");
  });

  it("keeps the file attach a notice: no file is sent", () => {
    const warned: Array<[string, string]> = [];
    const v = open("owner_admin", {}, {}, { act: { ...NO_ACTIONS, warn: (k, x) => warned.push([k, x]) } });
    (v.pgPfileIn as () => void)();
    expect(warned).toEqual([["pfile", "A file is not attached on this page yet. Record the permit without one."]]);
    expect(v.pgPhotoNeed).toBe(false);
  });

  it("opens from the card's controls, with the record it was read on, and the check sheet from its own", () => {
    const calls: unknown[] = [];
    const v = live("owner_admin", {}, { act: { ...NO_ACTIONS, open: (...a) => calls.push(a), check: () => calls.push("check") } });
    (v.pgPermitGo as () => void)();
    (v.pgCaGo as () => void)();
    expect(calls[0]).toMatchObject(["permit", { permitId: "pm1", f: { req: "yes", status: "pulled" } }]);
    expect(calls[1]).toBe("check");
  });
});

describe("PG-CA, check all open permits", () => {
  const check = (rowsIn: unknown[], over: Record<string, unknown> = {}, more: Partial<ProductionInput> = {}) =>
    live("owner_admin", {}, { ui: ui({ sheet: "check", check: { running: false, unavailable: false, rows: rowsIn as never, noted: [], credit: "Source: City of Sioux Falls", ...over } }), ...more });
  const row = (over: Record<string, unknown> = {}) => ({ head: "P-2002 · No. SYN-9", src: "", changes: ["Status: Applied → Pulled"], token: "t1", used: false, ...over });

  it("lists each job's changes with 'Use these', 'No change since the record' and 'Saved from the City', and 'Use all' only while a change is waiting", () => {
    const v = check([row(), row({ head: "P-2003 · No. SYN-8", changes: [], token: null }), row({ head: "P-2004 · No. SYN-7", used: true })]);
    const list = v.pgCaRows as Array<Record<string, unknown>>;
    expect(list.map((r) => [r.hasCh, r.none, r.used])).toEqual([[true, false, false], [false, true, false], [false, false, true]]);
    expect(v.pgCaReady).toBe(true);
    expect(v.pgCaAllOff).toBe(false);
    expect(v.pgCaCredit).toBe("Source: City of Sioux Falls");
    const done = check([row({ used: true })]);
    expect(done.pgCaAllOff).toBe(true);
    expect(done.pgCaAllWhy).toBe("No changes to use.");
  });

  it("holds 'Use all' offline and while the check runs, and says the City is unavailable", () => {
    expect(check([row()], {}, { online: false }).pgCaAllOff).toBe(true);
    expect(check([row()], {}, { online: false }).pgCaAllWhy).toBe("Using City data needs a connection.");
    const running = check([], { running: true });
    expect(running.pgCaAllOff).toBe(true);
    expect(running.pgCaAllWhy).toBe("Checking the City…");
    expect(check([], { unavailable: true }).pgCaUnavail).toBe(true);
  });

  it("lists the jobs the check could not answer for, in the server's sentences", () => {
    expect(check([], { noted: ["P-2005: No permit with that number in the City's data"] }).pgCaNone).toBe("P-2005: No permit with that number in the City's data");
  });
});

describe("the site card and its review sheet", () => {
  it("shows the head install entry's latest review from the readiness read, and names who only when it is the viewer", () => {
    const v = live("owner_admin");
    expect(v.pgSiteDone).toBe(true);
    expect(v.pgSiteText).toBe("Weather OK · site not OK · Power line over the drive");
    expect(v.pgSiteBy).toBe("Reviewed by a company member, Dec 10, 2026");
    const mine = live("owner_admin", {}, { me: { userId: "u9", name: "Wren Tester" } });
    expect(mine.pgSiteBy).toBe("Reviewed by Wren Tester, Dec 10, 2026");
    // A review of an earlier entry is not this entry's.
    const other = live("owner_admin", { readiness: { ...READY, siteReviews: [review({ scheduleEntryId: "e0" })] } });
    expect(other.pgSiteDone).toBe(false);
    expect(other.pgSiteNoneText).toBe("No review on this install date.");
    expect(live("owner_admin", { schedule: { entries: [], heads: { install: null, delivery: null } } }).pgSiteNoneText).toBe("No install entry to review.");
  });

  it("reads 'Not read' when the readiness read was refused", () => {
    const v = live("estimator", { readiness: "denied" });
    expect(v.pgSiteDone).toBe(false);
    expect(v.pgSiteNoneText).toBe("Not read for your role: the site review.");
    expect(v.pgSiteRec).toBe(false);
  });

  it("offers the control to the Owner or an Admin, the Project manager, the General contractor of the job by his Production action and Sales with the readiness grant", () => {
    expect(live("owner_admin").pgSiteRec).toBe(true);
    expect(live("project_manager").pgSiteRec).toBe(true);
    expect(live("general_contractor", GC_ASSIGNED).pgSiteRec).toBe(true);
    expect(live("general_contractor", GC_OTHER).pgSiteRec).toBe(false);
    expect(live("general_contractor", { ...GC_ASSIGNED, access: [{ area: "production", level: "read" }] }).pgSiteRec).toBe(false);
    expect(live("general_contractor", { ...GC_ASSIGNED, access: [{ area: "production", level: "read", partial: ["sitereview.record"] }] }).pgSiteRec).toBe(true);
    expect(live("estimator").pgSiteRec).toBe(false);
    expect(live("estimator", { readinessGrant: false }).pgSiteRec).toBe(false);
    expect(live("estimator", { readinessGrant: true }).pgSiteRec).toBe(true);
    expect(mayRecordSite("crew" as never, data())).toBe(false);
  });

  it("draws the control for a cancelled install entry too (the server warns, Gates 3), and opens the sheet on the head entry", () => {
    expect(live("owner_admin", { schedule: { entries: [entry({ status: "cancelled" })], heads: { install: "e1", delivery: null } } }).pgSiteRec).toBe(true);
    const calls: unknown[] = [];
    const v = live("owner_admin", {}, { act: { ...NO_ACTIONS, open: (...a) => calls.push(a) } });
    (v.pgSiteGo as () => void)();
    expect(calls).toEqual([["site", { entId: "e1", f: {} }]]);
  });

  it("draws the kit sheet P-79 with the typed values, and holds Record while offline or saving", () => {
    const v = live("owner_admin", {}, { ui: ui({ sheet: "site", entId: "e1", f: { weather: "1", safety: "x" } }), me: { userId: "u1", name: "Wren Tester" } });
    expect(v.kitSheetS).toBe(true);
    expect(v.kitSheetId).toBe("P-79");
    expect(v.kitOn).toEqual({ P79: true });
    expect(v.kitF).toEqual({ weather: true, site: false, safety: "x", sign: "" });
    expect(v.kitSr).toMatchObject({ install: "Install dates: Dec 14, 2026 to Dec 15, 2026, tentative", off: false, label: "Record" });
    expect((live("owner_admin", {}, { ui: ui({ sheet: "site", entId: "e1", busy: true }) }).kitSr as { off: boolean; label: string })).toMatchObject({ off: true, label: "Saving…" });
    const off = live("owner_admin", {}, { ui: ui({ sheet: "site", entId: "e1" }), online: false });
    expect((off.kitSr as { off: boolean }).off).toBe(true);
    expect(off.kitOffLine).toBe("Recording the site review needs a connection. Nothing was saved.");
    expect(live("owner_admin", {}, { ui: ui({ sheet: "site", entId: "e1", msg: "The schedule moved." }) }).kitSr).toMatchObject({ why: "The schedule moved." });
  });

  it("toggles the two checks through the field action", () => {
    const set: Array<[string, string]> = [];
    const v = live("owner_admin", {}, { ui: ui({ sheet: "site", entId: "e1", f: { weather: "1" } }), act: { ...NO_ACTIONS, field: (k, x) => set.push([k, x]) } });
    (v.kitTog as Record<string, () => void>).weather!();
    (v.kitTog as Record<string, () => void>).site!();
    expect(set).toEqual([["weather", ""], ["site", "1"]]);
  });
});

describe("the whole page and its sheets", () => {
  it("draws to markup with each new sheet open, for every role, without the design's sample", () => {
    for (const r of ["owner_admin", "project_manager", "estimator", "general_contractor"]) {
      for (const sheet of ["permit", "check"] as const) {
        const v = live(r, r === "general_contractor" ? GC_ASSIGNED : {}, { ui: ui({ sheet, permitId: "pm1", f: { req: "yes", status: "pulled" }, check: { running: false, unavailable: false, rows: [], noted: [], credit: null } }) });
        const html = renderToStaticMarkup(PageAfter(v) as never);
        expect(html.length, `${r}/${sheet}`).toBeGreaterThan(200);
        expect(html).not.toMatch(/Carson|Jaran|Thu Nov 12|P-1036/);
      }
      const page = renderToStaticMarkup(Page(live(r, r === "general_contractor" ? GC_ASSIGNED : {})) as never);
      expect(page).toContain("Permit");
      expect(page).toContain("Site, weather and safety");
      expect(page).not.toMatch(/Carson|Jaran|P-1036/);
    }
  });
});

// ---------- the saves ----------

const calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
function answer(status: number, json: unknown) {
  vi.stubGlobal("fetch", async (path: string, init: { method: string; body?: string }) => {
    calls.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : {} });
    return { ok: status < 400, status, text: async () => JSON.stringify(json) };
  });
}
afterEach(() => {
  calls.length = 0;
  vi.unstubAllGlobals();
});
const env = (u: Partial<UiState>, over: Partial<SaveEnv> = {}): SaveEnv => ({ jobId: JOB, ui: { ...NO_UI, ...u }, data: data(), today: "2026-12-11", key: "key-12345678", role: "owner_admin", me: { userId: "u1", name: "Wren Tester" }, ...over });
const path = (tail: string) => `/api/projects/${JOB}${tail}`;

describe("recording a permit (PG-77)", () => {
  it("sends the whole record on the record it was opened on: Completed with a finaled day, the inspections already on it carried, the fee as dollars", async () => {
    answer(201, { permit: {} });
    const o = await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "yes", status: "completed", authority: "City of Sioux Falls", number: "SYN-0001", applied: "2026-12-01", issued: "Dec 5, 2026", finaled: "Dec 10", fee: "$125.00", cardFee: "" } }));
    expect(o).toEqual({ done: true, notice: "Permit record added: required Yes." });
    expect(calls).toEqual([{
      method: "POST", path: path("/permits"),
      body: {
        idempotencyKey: "key-12345678", expectedCurrentPermitId: "pm1", permitRequired: "yes", status: "completed", authority: "City of Sioux Falls", permitNumber: "SYN-0001",
        appliedOn: "2026-12-01", issuedOn: "2026-12-05", finaledOn: "2026-12-10", fee: "125.00", inspections: [{ name: "Inspection", on: "2026-12-20", result: "scheduled", note: null }],
      },
    }]);
  });

  it("adds a typed inspection to the ones already on the record, and carries the card photo and file ids", async () => {
    answer(201, { permit: {} });
    const prior = permit({ feeCents: "0", postedCardPhotoId: "ph1", fileIds: ["f1"] });
    await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "yes", status: "inspection_scheduled", iReq: "Dec 9", iDay: "Dec 14", iWin: "8 to 12", iRes: "passed" } }, { data: data({ permit: body(prior) }) }));
    const b = calls[0]!.body as { inspections: unknown[]; postedCardPhotoId: string; fileIds: string[] };
    expect(b.inspections).toEqual([{ name: "Inspection", on: "2026-12-20", result: "scheduled", note: null }, { name: "Inspection", on: "2026-12-14", result: "passed", note: "requested 2026-12-09; window 8 to 12" }]);
    expect(b.postedCardPhotoId).toBe("ph1");
    expect(b.fileIds).toEqual(["f1"]);
  });

  it("records 'No permit needed' for the Owner or an Admin only, with a reason of 1 to 500 characters, and sends no status", async () => {
    answer(201, { permit: {} });
    const o = await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "no", reason: "  Synthetic: repair only  " } }));
    expect(o).toEqual({ done: true, notice: "Recorded: no permit needed." });
    expect(calls[0]!.body).toEqual({ idempotencyKey: "key-12345678", expectedCurrentPermitId: "pm1", permitRequired: "no", noPermitReason: "Synthetic: repair only" });
    calls.length = 0;
    // no reason is sent as it is: the server warns and the Owner acknowledges (Gates 3)
    expect(await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "no", reason: "" } }))).toMatchObject({ done: true });
    expect(calls[0]!.body).toEqual({ idempotencyKey: "key-12345678", expectedCurrentPermitId: "pm1", permitRequired: "no" });
    calls.length = 0;
    expect(await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "no", reason: "x".repeat(501) } }))).toEqual({ done: false, err: { reason: "The reason is at most 500 characters." } });
    // The General contractor is told, and nothing is sent.
    expect(await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "no", reason: "ok" } }, { role: "general_contractor" }))).toEqual({ done: false, err: { req: "Only the Owner or an Admin records No permit needed." } });
    expect(calls).toEqual([]);
  });

  it("carries a warning to the page and sends the fingerprint on the next press", async () => {
    const w = { key: "permit.no_permit_reason_missing", text: '"No permit needed" is kept with a reason, and none is given.', values: {}, fingerprint: "a".repeat(64), acknowledged: null };
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ error: "acknowledge_required", message: w.text, warnings: [w] }) }));
    expect(await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "no", reason: "" } }))).toEqual({ done: false, warnings: [w], msg: w.text });
    answer(201, { permit: {} });
    await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "no", reason: "" } }, { ack: [w.fingerprint] }));
    expect(calls[0]!.body).toEqual({ idempotencyKey: "key-12345678", expectedCurrentPermitId: "pm1", permitRequired: "no", acknowledge: [w.fingerprint] });
  });

  it("holds a save that is missing its choice, status or day, before any call", async () => {
    answer(201, {});
    expect(await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: {} }))).toMatchObject({ done: false, err: { req: "Choose whether a permit is required." } });
    expect(await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "yes", applied: "not a day", fee: "12,5" } }))).toMatchObject({ done: false, err: { status: "Choose the status.", applied: "Enter the day, like Thu Nov 19." } });
    expect(await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "yes", status: "applied", iDay: "Dec 14" } }))).toMatchObject({ done: false, err: { iReq: "Enter the day it was requested, like Thu Nov 12.", iRes: "Choose the result." } });
    expect(calls).toEqual([]);
  });

  it("stores the same inspection name and note whatever language the page is in: nothing the page wrote is translated into the record", async () => {
    answer(201, { permit: {} });
    await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "yes", status: "applied", iReq: "Dec 9", iDay: "Dec 14", iRes: "scheduled" } }, { data: data({ permit: body(withFee) }) }));
    await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "yes", status: "applied", iReq: "Dec 9", iDay: "Dec 14", iWin: "8 to 10", iRes: "scheduled" } }, { data: data({ permit: body(withFee) }) }));
    const added = calls.map((c) => (c.body.inspections as Array<{ name: string; note: string | null }>).at(-1)!);
    expect(added).toEqual([{ name: "Inspection", on: "2026-12-14", result: "scheduled", note: "requested 2026-12-09" }, { name: "Inspection", on: "2026-12-14", result: "scheduled", note: "requested 2026-12-09; window 8 to 10" }]);
  });

  it("refuses to save over a fee its role cannot see, since an absent fee is stored as not entered", async () => {
    answer(201, { permit: {} });
    const o = await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "yes", status: "applied", fee: "99.00" } }, { data: data({ permit: body(permit()) }) }));
    expect(o).toEqual({ done: false, msg: "The permit fee is withheld from your role, so this change is not saved here. The Owner or an Admin records it." });
    expect(calls).toEqual([]);
    // A record with no fee on it (none recorded, none to erase) and a first record are not held.
    await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "unknown" } }, { data: data({ permit: body(permit({ permitRequired: "unknown", status: null })) }) }));
    expect(calls).toHaveLength(1);
  });

  it("sends none of the keys the server refuses: no owner, contractor, phone or email", async () => {
    answer(201, { permit: {} });
    await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "yes", status: "applied", owner: "x", contractor: "y", phone: "1", email: "e" } }));
    expect(Object.keys(calls[0]!.body).filter((k) => /owner|contractor|holder|contact|phone|email/i.test(k))).toEqual([]);
  });

  it("refuses a sheet opened on a record that is not the one read now, and one with no read, before any call", async () => {
    answer(201, {});
    expect(await runPermitSave(env({ sheet: "permit", permitId: "pm0", f: { req: "unknown" } }))).toEqual({ done: false, msg: "The permit record changed since the page was read. Open the permit again.", reload: true, close: true });
    expect(await runPermitSave(env({ sheet: "permit", permitId: null, f: { req: "unknown" } }, { data: data({ permit: "denied" }) }))).toMatchObject({ done: false, reload: true });
    expect(calls).toEqual([]);
  });

  it("opens a first record on a null expected id", async () => {
    answer(201, { permit: {} });
    await runPermitSave(env({ sheet: "permit", permitId: null, f: { req: "unknown" } }, { data: data({ permit: body(null) }) }));
    expect(calls[0]!.body).toEqual({ idempotencyKey: "key-12345678", expectedCurrentPermitId: null, permitRequired: "unknown" });
  });

  it("shows the server's sentence and reads again on a 409", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ error: "permit_moved", message: "The permit record changed since you read it; reload and save again." }) }));
    expect(await runPermitSave(env({ sheet: "permit", permitId: "pm1", f: { req: "unknown" } }))).toEqual({ done: false, msg: "The permit record changed since you read it; reload and save again. Open the permit again.", reload: true, close: true });
  });
});

describe("recording a site review (P-79)", () => {
  it("sends the head install entry, both checks and the note, on the sheet's key", async () => {
    answer(201, { siteReview: {} });
    const o = await runSiteSave(env({ sheet: "site", entId: "e1", f: { weather: "1", site: "", safety: "Power line over the drive", sign: "Wren Tester" } }));
    expect(o).toEqual({ done: true, notice: "Site review recorded." });
    expect(calls).toEqual([{ method: "POST", path: path("/site-reviews"), body: { idempotencyKey: "key-12345678", scheduleEntryId: "e1", weatherOk: true, siteOk: false, safetyNote: "Power line over the drive" } }]);
  });

  it("sends no note when both are OK and none is typed", async () => {
    answer(201, { siteReview: {} });
    await runSiteSave(env({ sheet: "site", entId: "e1", f: { weather: "1", site: "1", safety: "  ", sign: "Wren" } }));
    expect(calls[0]!.body).toEqual({ idempotencyKey: "key-12345678", scheduleEntryId: "e1", weatherOk: true, siteOk: true });
  });

  it("asks for the note when a check is not OK, and for the person's own name", async () => {
    answer(201, {});
    expect(await runSiteSave(env({ sheet: "site", entId: "e1", f: { weather: "1", sign: "Wren Tester" } }))).toEqual({ done: false, err: { safety: "Say what is not OK in the safety note." } });
    expect(await runSiteSave(env({ sheet: "site", entId: "e1", f: { weather: "1", site: "1" } }))).toEqual({ done: false, err: { sign: "Type your name." } });
    expect(await runSiteSave(env({ sheet: "site", entId: "e1", f: { weather: "1", site: "1", sign: "Someone Else" } }))).toEqual({ done: false, err: { sign: "Type your name as it shows: Wren Tester" } });
    expect(await runSiteSave(env({ sheet: "site", entId: "e1", f: { weather: "1", site: "1", safety: "x".repeat(501), sign: "Wren" } }))).toMatchObject({ done: false, err: { safety: "The safety note is at most 500 characters." } });
    expect(calls).toEqual([]);
  });

  it("still saves when the viewer's name is unknown, on any typed name, and still needs one", async () => {
    answer(201, { siteReview: {} });
    expect(await runSiteSave(env({ sheet: "site", entId: "e1", f: { weather: "1", site: "1" } }, { me: null }))).toEqual({ done: false, err: { sign: "Type your name." } });
    expect(await runSiteSave(env({ sheet: "site", entId: "e1", f: { weather: "1", site: "1", sign: "Anyone" } }, { me: { userId: "u1", name: "  " } }))).toEqual({ done: true, notice: "Site review recorded." });
    // The typed name is the page's own confirmation: it is not sent.
    expect(JSON.stringify(calls[0]!.body)).not.toContain("Anyone");
  });

  it("refuses an entry that is not the head or is cancelled, before any call", async () => {
    answer(201, {});
    expect(await runSiteSave(env({ sheet: "site", entId: "e0", f: { weather: "1", site: "1", sign: "Wren" } }))).toMatchObject({ done: false, reload: true });
    const cancelled = data({ schedule: { entries: [entry({ status: "cancelled" })], heads: { install: "e1", delivery: null } } });
    expect(calls).toEqual([]);
    // a cancelled install entry is sent: the server warns and the Owner acknowledges (Gates 3)
    expect(await runSiteSave(env({ sheet: "site", entId: "e1", f: { weather: "1", site: "1", sign: "Wren" } }, { data: cancelled }))).toMatchObject({ done: true });
    expect(calls).toHaveLength(1);
  });

  it("carries the cancelled-entry warning to the page", async () => {
    const w = { key: "site_review.cancelled_entry", text: "A site review is of an install entry that is not cancelled, and this install entry is cancelled.", values: {}, fingerprint: "b".repeat(64), acknowledged: null };
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ error: "acknowledge_required", message: w.text, warnings: [w] }) }));
    expect(await runSiteSave(env({ sheet: "site", entId: "e1", f: { weather: "1", site: "1", sign: "Wren" } }))).toEqual({ done: false, warnings: [w], msg: w.text });
  });
});

describe("the City lookup and the check (a person's press, nothing on load)", () => {
  it("looks up with the typed number, even blank, and keeps only the fields the sheet prints", async () => {
    answer(200, {
      state: "found", message: null, cityNote: null, cityDataAsOfText: "City data as of 2026-12-08", credit: "Source: City of Sioux Falls",
      results: [{ source: "stored", permitNumber: "SYN-0001", status: "Issued", appliedOn: "2026-12-01", issuedOn: "2026-12-05", finalizedOn: null, usable: true, refusal: null, flags: [], changes: [{ field: "status", from: "applied", to: "pulled" }], token: "sealed.token", contractorName: "Should Not Show", address: "700 Dash Test Ave" }],
    });
    const look = await runLookup(JOB, "");
    expect(calls).toEqual([{ method: "POST", path: path("/permit-lookup"), body: { permitNumber: "" } }]);
    expect(look.results).toHaveLength(1);
    expect(look.asOfText).toBe("City data as of 2026-12-08");
    expect(JSON.stringify(look)).not.toMatch(/Should Not Show|Dash Test/);
  });

  it("says the server's sentence when the lookup is refused, and no answer when it is offline", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 403, text: async () => JSON.stringify({ error: "forbidden", message: "Not allowed." }) }));
    expect(await runLookup(JOB, "")).toMatchObject({ running: false, state: "error", message: "Not allowed." });
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    expect(await runLookup(JOB, "")).toMatchObject({ message: "There was no answer from the server. Nothing was saved." });
  });

  it("saves one sealed result on its own key, and shows a 409's sentence", async () => {
    answer(201, { permit: {} });
    expect(await runLookUse(JOB, "sealed.token", "k1")).toEqual({ done: true, notice: "Saved from the City." });
    expect(calls).toEqual([{ method: "POST", path: path("/permit-lookup/use"), body: { idempotencyKey: "k1", token: "sealed.token" } }]);
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ error: "permit_moved", message: "The permit record changed since this result was read; look it up again." }) }));
    expect(await runLookUse(JOB, "sealed.token", "k1")).toEqual({ done: false, msg: "The permit record changed since this result was read; look it up again.", reload: true });
  });

  it("checks every open permit, listing changes, unchanged jobs and the jobs it could not answer for", async () => {
    answer(200, {
      checked: 3, unavailable: false, credit: "Source: City of Sioux Falls",
      changes: [{ projectId: "p2", jobNumber: 2002, permitNumber: "SYN-9", cityNote: null, result: { changes: [{ field: "status", from: "applied", to: "pulled" }, { field: "issuedOn", from: null, to: "2026-12-05" }], token: "t1" } }],
      unchanged: [{ projectId: "p3", jobNumber: 2003, permitNumber: "SYN-8" }],
      notes: [{ projectId: "p4", jobNumber: 2004, permitNumber: "SYN-7", outcome: "no_match", message: "No permit with that number in the City's data" }],
    });
    const c = await runCheck();
    expect(calls).toEqual([{ method: "POST", path: "/api/permit-checks", body: {} }]);
    expect(c.rows.map((r) => [r.head, r.changes, r.token])).toEqual([["P-2002 · No. SYN-9", ["Status: Applied → Pulled", "Issued on: not entered → 2026-12-05"], "t1"], ["P-2003 · No. SYN-8", [], null]]);
    expect(c.noted).toEqual(["P-2004 · No. SYN-7: No permit with that number in the City's data"]);
  });

  it("uses the tokens of the rows with a change, on one key, and lists what the server skipped", async () => {
    answer(201, { saved: [{}], skipped: [{ n: 2, reason: "The permit record changed since this result was read; look it up again." }] });
    expect(await runCheckUse(["t1", "t2"], "k2")).toEqual({ saved: 1, skipped: [{ n: 2, reason: "The permit record changed since this result was read; look it up again." }] });
    expect(calls).toEqual([{ method: "POST", path: "/api/permit-checks/use-all", body: { idempotencyKey: "k2", tokens: ["t1", "t2"] } }]);
  });

  it("words a change as 'Field: old → new'", () => {
    expect(changeLine({ field: "permitNumber", from: null, to: "SYN-1" })).toBe("Number: not entered → SYN-1");
    expect(changeLine({ field: "status", from: "pulled", to: "completed" })).toBe("Status: Pulled → Completed");
  });
});

describe("the press guards", () => {
  it("sends nothing offline, and nothing for a second press while one runs", async () => {
    let n = 0;
    const run = async () => {
      n += 1;
      return { done: true as const, notice: "ok" };
    };
    const busy = { current: false };
    expect(await press({ what: "Recording the permit", online: false, busy, run })).toEqual({ done: false, msg: "Recording the permit needs a connection. Nothing was saved." });
    expect(n).toBe(0);
    const first = press({ what: "x", online: true, busy, run });
    expect(await press({ what: "x", online: true, busy, run })).toBeNull();
    await first;
    expect(n).toBe(1);
    expect(busy.current).toBe(false);
  });
});
