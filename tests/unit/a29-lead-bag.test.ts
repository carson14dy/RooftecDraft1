import { readFileSync } from "node:fs";

import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { asOfText, leadBag, NO_ACTIONS, NO_UI, stamp, type Actions, type AppointmentV, type LeadHead, type LeadInput, type MayV } from "../../app/pages/project/lead/bag";
import { wordKey } from "../../app/pages/project/lead/words";
import { makeWords } from "../../app/lib/words";
import { walkWords } from "../../app/shell/words";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Lead";
import rules from "../../app/words/rules.json";
import { FDoc } from "../support/fake-dom";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
// @ts-expect-error: plain JavaScript module without type declarations
import { sampleSentinels } from "../../scripts/words-check.mjs";

// A29 T2: the Lead bag's own rules. The keys come from the generated page itself (PageBody, PageAfter and the project frame), so a key the page adds is caught here.
// The sample-lead parity is a29-lead-parity.test.ts. Synthetic data only: nothing here is a name or number of the design's sample jobs. (The engine's response type is
// not on this branch, so there is no type-level check that the server's body fits LeadHead; the bag's input types are the contract until the engine merges.)
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const page = read("app/ui/generated/_pages/Project-Lead.tsx");
const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
const PAGE_KEYS = keysOf(page.slice(page.indexOf("export function PageBody(")));
const FRAME_KEYS = keysOf(read("app/ui/generated/_shell/ProjectFrame.tsx"));
const text = (b: Record<string, unknown>) => JSON.stringify(b, (_k, v) => (typeof v === "function" ? undefined : v));

const JOB = "22222222-2222-2222-2222-222222222222";
const ALL: MayV = { manage: true, consent: true, leadFrom: true, language: true, historyConfirm: true, movePin: true, dnc: true, logCall: true, bookVisit: true };
const NO_MAY: MayV = { manage: false, consent: false, leadFrom: false, language: false, historyConfirm: false, movePin: false, dnc: false, logCall: false, bookVisit: false };
const pt = (kind: string, value: string, o: Partial<{ call: boolean; text: boolean; email: boolean; recorded: boolean }> = {}) => ({
  id: "p-" + kind, kind, value, call: !!o.call, text: !!o.text, email: !!o.email, mayText: !!o.text, consentRecordedAt: o.recorded ? "2026-12-01T17:00:00.000Z" : null, consentRecordedByName: o.recorded ? "Wren Tester" : null,
});
const visit = (o: Partial<AppointmentV> = {}): AppointmentV => ({ id: "a1", starts_at: "2026-12-10T17:00:00.000Z", ends_at: "2026-12-10T18:00:00.000Z", state: "proposed", rescheduled_from: null, cancel_reason: null, ...o });
function head(over: Partial<LeadHead> = {}): LeadHead {
  return {
    id: JOB, jobNumber: "P-1001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls",
    sales_language: "en", inquiry_received_at: "2026-12-01T16:00:00.000Z", first_contact_at: "2026-12-01T16:20:00.000Z", retirement_reason: null,
    may: ALL, mayText: true,
    contacts: [{ id: "c1", name: "Mara Quill", role: null, is_primary: true, points: [pt("phone", "(605) 555-0100", { call: true, text: true, recorded: true }), pt("email", "mara@example.com")] }],
    calls: [{ id: "k1", at: "2026-12-01T16:20:00.000Z", outcome: "answered", note: "Booked the first visit.", byName: "Wren Tester" }],
    appointments: [visit()], salesLanguageHistory: [],
    ...over,
  };
}
const input = (over: Partial<LeadInput> = {}, data: Partial<LeadInput["data"]> = {}): LeadInput => ({
  jobId: JOB, role: "owner_admin", timeZone: "America/Chicago", data: { head: head(), step: { id: "leads", label: "Leads" }, levels: null, assignedToMe: null, ...data },
  now: new Date("2026-12-10T16:00:00Z"), offline: false, asOf: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over,
});
const bag = (over: Partial<LeadInput> = {}, data: Partial<LeadInput["data"]> = {}) => leadBag(input(over, data));
const spies = () => {
  const act = { ...NO_ACTIONS } as Record<string, unknown>;
  for (const k of Object.keys(NO_ACTIONS)) act[k] = vi.fn();
  return act as unknown as Actions & Record<keyof Actions, ReturnType<typeof vi.fn>>;
};

describe("the Lead bag's keys", () => {
  it("holds every key PageBody, PageAfter and the project frame read, each defined, in every state", () => {
    expect(PAGE_KEYS.length).toBeGreaterThan(100);
    const states = [
      bag(), bag({ offline: true }), bag({}, { head: "loading" }), bag({}, { head: "denied" }), bag({}, { head: "missing" }), bag({}, { head: "unavailable" }),
      bag({}, { head: head({ status: "retired", retirement_reason: "no_response" }) }), bag({}, { head: head({ may: undefined, contacts: undefined, calls: undefined, appointments: undefined }) }),
      bag({ role: "general_contractor" }, { head: head({ may: NO_MAY }), assignedToMe: false }),
    ];
    for (const b of states) {
      for (const k of [...PAGE_KEYS, ...FRAME_KEYS]) expect(k in b && b[k] !== undefined, k).toBe(true);
    }
  });
  it("draws nothing while the job is read, and the permission panel when it cannot be opened", () => {
    expect(bag({}, { head: "loading" })).toMatchObject({ shPageOk: false, shPageDenied: false });
    expect(bag({}, { head: "denied" })).toMatchObject({ shPageDenied: true, shPermTitle: "Permission needed" });
    expect(bag({}, { head: "missing" })).toMatchObject({ shPageDenied: true, shPermTitle: "Job not found" });
    expect(bag({}, { head: "unavailable" })).toMatchObject({ shPageDenied: true, shPermTitle: "Could not load the job" });
    expect(bag()).toMatchObject({ shPageOk: true, kitFrFull: true });
  });
});

describe("controls come from the server's `may` and from nothing else", () => {
  it("with no `may` every control is off, and the page reads as read only", () => {
    const b = bag({}, { head: head({ may: undefined }) });
    expect(b).toMatchObject({ pgAct: false, pgRoOn: true, pgTextOff: true, pgCanDnc: false, pgCanLift: false, pgSrcOff: true, pgEmailOff: true });
    expect(b.pgLf).toMatchObject({ can: false, noneOn: false });
    expect(b.pgSl.can).toBe(false);
    expect(b.pgV).toMatchObject({ canBook: false, canConfirm: false, canResched: false, canCancel: false, canArrive: false, canRecord: false });
    expect((b.pgCons as Array<Record<string, unknown>>).every((c) => c.ed === false && c.off === true)).toBe(true);
  });
  it("each flag turns on its own control: the role does not", () => {
    const only = (k: keyof MayV, role: LeadInput["role"] = "owner_admin") => bag({ role }, { head: head({ may: { ...NO_MAY, [k]: true }, leadFrom: "company", soldBy: "u1", soldByName: "Wren Tester" }) });
    expect(only("language", "estimator").pgSl.can).toBe(false); // language alone: no manage, so the lead is not worked
    expect(bag({ role: "estimator" }, { head: head({ may: { ...NO_MAY, manage: true, language: true } }) }).pgSl.can).toBe(true);
    expect(bag({ role: "estimator" }, { head: head({ may: { ...NO_MAY, manage: true } }) }).pgSl.can).toBe(false);
    expect(bag({}, { head: head({ may: { ...NO_MAY, manage: true, leadType: true }, soldBy: "u1", soldByName: "Wren Tester", leadFrom: "found" }) }).pgLf).toMatchObject({ can: true, words: "Found by Wren Tester" });
    expect(bag({}, { head: head({ may: { ...NO_MAY, manage: true }, soldBy: "u1", soldByName: "Wren Tester", leadFrom: "found" }) }).pgLf.can).toBe(false);
    expect(only("dnc").pgCanDnc).toBe(true);
    expect(only("manage").pgCanDnc).toBe(false);
    expect((bag({}, { head: head({ may: { ...NO_MAY, manage: true, consent: true } }) }).pgCons as Array<Record<string, unknown>>).every((c) => c.ed === true && c.off === false)).toBe(true);
    expect((bag({}, { head: head({ may: { ...NO_MAY, manage: true } }) }).pgCons as Array<Record<string, unknown>>).every((c) => c.ed === false)).toBe(true);
    expect(bag({}, { head: head({ may: { ...NO_MAY, manage: true, bookVisit: true } }) }).pgV).toMatchObject({ canResched: true, canCancel: true, canConfirm: true, canBook: true });
    expect(bag({}, { head: head({ may: { ...NO_MAY, manage: true } }) }).pgV).toMatchObject({ canResched: false, canCancel: false, canConfirm: false, canBook: false });
  });
  it("the handlers are the page's actions where the server allows, and no-ops where not", () => {
    const act = spies();
    const on = bag({ act });
    on.pgLogCall(); on.pgBook(); on.pgVConfirm(); on.pgVCancel(); on.pgVResched(); on.pgText(); on.pgLf.go(); on.pgSl.go(); on.pgDncGo(); (on.pgCons as Array<{ go: () => void }>)[0]!.go();
    expect(act.logCall).toHaveBeenCalledTimes(1);
    for (const k of ["bookVisit", "confirmVisit", "cancelVisit", "rescheduleVisit", "text", "changeLanguage", "doNotContact", "consent"] as const) expect(act[k], k).toHaveBeenCalledTimes(1);
    const off = spies();
    const b = bag({ act: off, role: "general_contractor" }, { head: head({ may: NO_MAY }), assignedToMe: true });
    b.pgLogCall(); b.pgBook(); b.pgVConfirm(); b.pgText(); b.pgDncGo(); b.pgSl.go();
    for (const k of Object.keys(off) as Array<keyof Actions>) if (k !== "go" && k !== "retry" && k !== "toggleMore" && k !== "menuKey") expect(off[k], k).not.toHaveBeenCalled();
    // Offline: nothing that changes something is called.
    const lost = spies();
    const o = bag({ act: lost, offline: true });
    o.pgLogCall(); o.pgBook(); o.pgText(); o.pgDncGo();
    for (const k of ["logCall", "bookVisit", "text", "doNotContact"] as const) expect(lost[k], k).not.toHaveBeenCalled();
  });
  it("held controls are never drawn, whatever `may` says (decision 1, 5 to 8)", () => {
    const b = bag();
    expect(b).toMatchObject({ pgSrcOff: true, pgEmailOff: true, pgCanLift: false, pgRestoreOn: false, pgDnc: false });
    expect(b.pgCu).toMatchObject({ canEdit: true, editing: false, link: false });
    expect(b.pgV.canRecord).toBe(false);
    expect(b.pgPr).toMatchObject({ canAddAddr: false, canMove: false, moving: false });
    expect(b.pgDup).toMatchObject({ on: false, canKeep: false, canMerge: false, open: false });
    expect(b.pgHistAdd).toBe(false);
    expect(b.pgSp).toMatchObject({ waiting: false, callNow: false, hasChip: false });
    const sel = b.pgSrcs as Array<{ v: string; label: string }>;
    expect(sel.find((o) => o.v === "referral")).toMatchObject({ label: "Referral" });
  });
});

describe("the lead source as the company words it (owner-finish-lead-sources)", () => {
  const src = (over: Partial<LeadHead>) => bag({}, { head: head(over) });
  it("reads a built-in nobody renamed as it always did, a renamed one as renamed, and an added one by its key and name", () => {
    expect(src({}).pgSrcRoT).toBe("Referral");
    expect(src({ leadSourceKey: "referral", leadSourceLabel: "Referral" }).pgSrcRoT).toBe("Referral");
    const renamed = src({ leadSourceKey: "referral", leadSourceLabel: "Word of mouth plus" });
    expect([renamed.pgSrcRoT, renamed.pgSrc]).toEqual(["Word of mouth plus", "referral"]);
    const added = src({ lead_source: "custom_0123456789ab", leadSourceKey: "custom_0123456789ab", leadSourceLabel: "Home and garden show" });
    expect([added.pgSrcRoT, added.pgSrc]).toEqual(["Home and garden show", "custom_0123456789ab"]);
    expect((added.pgSrcs as { v: string; label: string }[]).filter((o) => o.v === "custom_0123456789ab")).toEqual([{ v: "custom_0123456789ab", label: "Home and garden show" }]);
    // Other keeps the name typed with it.
    expect(src({ lead_source: "other", lead_source_other: "Billboard" }).pgSrcRoT).toBe("Billboard");
  });
});

describe("Sales on a job they own work it (Carson, 2026-12-10: yes); on another job it reads only", () => {
  it("logCall and bookVisit alone work the lead: calls, visits and no banner; the rest stays off", () => {
    const own = bag({ role: "estimator" }, { head: head({ may: { ...NO_MAY, logCall: true, bookVisit: true, dnc: true } }) });
    expect(own).toMatchObject({ pgRoOn: false, pgAct: true, pgCanDnc: true });
    expect(own.pgV).toMatchObject({ canBook: true, canConfirm: true, canResched: true, canCancel: true });
    expect(own.pgSl.can).toBe(false);
    expect((own.pgCons as Array<Record<string, unknown>>).every((c) => c.ed === false)).toBe(true);
    const other = bag({ role: "estimator" }, { head: head({ may: NO_MAY }) });
    expect(other).toMatchObject({ pgRoOn: true, pgAct: false, pgCanDnc: false });
    expect(other.pgRoT).toBe("Read only. This job is not yours. The Owner, the Project manager and the Sales person who sold it work its leads, calls and visits.");
    expect(other.pgV).toMatchObject({ canBook: false, canConfirm: false });
  });
});

describe("the General contractor reads, and nothing more", () => {
  const gcHead = (over: Partial<LeadHead> = {}) => head({ may: NO_MAY, calls: [{ id: "k9", at: "2026-12-01T16:20:00.000Z", outcome: "answered", byName: "Wren Tester" }], ...over });
  const jaran = (assigned: boolean | null, over: Partial<LeadHead> = {}) => bag({ role: "general_contractor" }, { head: gcHead(over), assignedToMe: assigned });
  it("is read only with no action on any job", () => {
    for (const a of [true, false, null]) {
      const b = jaran(a);
      expect(b).toMatchObject({ pgRoOn: true, pgAct: false, pgTextOff: true, pgEmailOff: true, pgCanDnc: false, pgSrcOff: true, pgSrcRo: true, pgOffB: false, pgOwner: false });
      expect(b.pgRoT).toBe("Read only. The Owner, the Project manager and Sales work leads, calls and visits.");
      expect(b.pgLf).toMatchObject({ can: false, noneOn: false });
      expect(b.pgSl.can).toBe(false);
      expect(b.pgV).toMatchObject({ canBook: false, canConfirm: false, canResched: false, canCancel: false, canArrive: false });
    }
  });
  it("reads the calls, their notes and the contact block on any job (plan row 282); the design's lock is an open item", () => {
    for (const a of [true, false, null]) {
      const b = bag({ role: "general_contractor" }, { head: head({ may: NO_MAY }), assignedToMe: a });
      expect(b).toMatchObject({ pgLock: false, pgLogReady: true, pgAct: false, pgRoOn: true });
      expect((b.pgLog as Array<Record<string, string>>)[0]).toMatchObject({ note: "Booked the first visit." });
      expect(b.pgCu).toMatchObject({ open: true, name: "Mara Quill" });
      expect((b.pgCons as unknown[]).length).toBe(3);
    }
  });
  it("a note the server left out (the key is absent) reads blank, never 'No note.'", () => {
    const b = jaran(true);
    expect((b.pgLog as Array<Record<string, string>>).map((r) => r.note)).toEqual([""]);
    expect(text(b)).not.toContain("No note.");
    // A note the server sent as null is a call with no note.
    const n = bag({}, { head: head({ calls: [{ id: "k", at: "2026-12-01T16:20:00.000Z", outcome: "no_answer", note: null, byName: "Wren Tester" }] }) });
    expect((n.pgLog as Array<Record<string, string>>)[0]).toMatchObject({ note: "No note.", outcome: "No answer", cls: "kit-pill is-held-back" });
  });
});

describe("text is offered only with consent", () => {
  it("is on only when the server says mayText and the lead is worked", () => {
    expect(bag({}, { head: head({ mayText: true }) })).toMatchObject({ pgTextOff: false, pgTextWhyOn: false, pgTextWhy: "" });
    const no = bag({}, { head: head({ mayText: false }) });
    expect(no).toMatchObject({ pgTextOff: true, pgTextWhyOn: true });
    expect(no.pgTextWhy).not.toBe("");
    expect(bag({}, { head: head({ mayText: undefined }) }).pgTextOff).toBe(true);
    expect(bag({}, { head: head({ mayText: true, may: NO_MAY }) }).pgTextOff).toBe(true);
    expect(bag({ offline: true }, { head: head({ mayText: true }) }).pgTextOff).toBe(true);
  });
  it("gates Text on the primary phone's own answer, not the job-level flag", () => {
    const two = [{ id: "c1", name: "Mara Quill", role: null, is_primary: true, points: [pt("phone", "1", { call: true, recorded: true })] }, { id: "c2", name: "Pat Roe", role: null, is_primary: false, points: [pt("phone", "2", { text: true, recorded: true })] }];
    expect(bag({}, { head: head({ mayText: true, contacts: two }) })).toMatchObject({ pgTextOff: true, pgTextWhyOn: true });
    expect(bag({}, { head: head({ mayText: true, contacts: [] }) }).pgTextOff).toBe(true);
  });
  it("makes a consent chip editable only with a point to answer for, and draws Do not contact only while not opted out", () => {
    const phoneOnly = [{ id: "c1", name: "Mara Quill", role: null, is_primary: true, points: [pt("phone", "1", { call: true, recorded: true })] }];
    const ed = (b: Record<string, unknown>) => (b.pgCons as Array<{ ch: string; ed: boolean; ro: boolean; off: boolean }>).map((c) => [c.ch, c.ed, c.ro, c.off]);
    expect(ed(bag({}, { head: head({ contacts: phoneOnly }) }))).toEqual([["call", true, false, false], ["text", true, false, false], ["email", false, true, true]]);
    expect((bag({}, { head: head({ contacts: [] }) }).pgCons as Array<{ ed: boolean }>).some((c) => c.ed)).toBe(false);
    expect(bag({}, { head: head({ outcomes: [] }) })).toMatchObject({ pgCanDnc: true });
    const out = bag({}, { head: head({ outcomes: [{ id: "o1", kind: "opt_out" }] }) });
    expect(out.pgCanDnc).toBe(false);
    const spy = spies();
    expect((bag({ act: spy }, { head: head({ outcomes: [{ id: "o1", kind: "opt_out" }] }) }).pgDncGo as () => void)()).toBeUndefined();
    expect(spy.doNotContact).not.toHaveBeenCalled();
  });
  it("never infers an opt-out from mayText false, and never offers email", () => {
    const b = bag({}, { head: head({ mayText: false }) });
    expect(b.pgDnc).toBe(false);
    expect(b.pgCanLift).toBe(false);
    expect(text(b)).not.toMatch(/Customer opted out|Opted out/);
    expect(bag().pgEmailOff).toBe(true);
  });
  it("reads consent as yes, no (an answer that was recorded) or unknown (never recorded)", () => {
    const labels = (c: Array<ReturnType<typeof pt>>) => (bag({}, { head: head({ contacts: [{ id: "c", name: "Mara Quill", role: null, is_primary: true, points: c }] }) }).pgCons as Array<Record<string, string>>).map((x) => x.label);
    expect(labels([pt("phone", "1", { call: true, text: true, recorded: true }), pt("email", "e", { email: true, recorded: true })])).toEqual(["May call: yes", "May text: yes", "May email: yes"]);
    expect(labels([pt("phone", "1", { recorded: true })])).toEqual(["May call: no", "May text: no", "May email: unknown"]);
    expect(labels([pt("phone", "1")])).toEqual(["May call: unknown", "May text: unknown", "May email: unknown"]);
    expect(labels([])).toEqual(["May call: unknown", "May text: unknown", "May email: unknown"]);
    const caution = bag({}, { head: head({ contacts: [{ id: "c", name: "Mara Quill", role: null, is_primary: true, points: [pt("phone", "1")] }] }) });
    expect(caution).toMatchObject({ pgCallCaution: "May call: unknown. A call the customer asked for still goes ahead.", pgCallCautionOn: true });
  });
});

describe("unknown is never zero", () => {
  it("reads a lead with nothing recorded as 'not recorded', 'unknown' or empty, never 0", () => {
    const b = bag({}, { head: head({ inquiry_received_at: null, first_contact_at: null, contacts: [], calls: [], appointments: [], address_line: null, sales_language: undefined, mayText: undefined }) });
    expect(b.pgSp).toMatchObject({ inq: "not recorded", first: "", hasFirst: false, none: true });
    expect(b.pgCu).toMatchObject({ name: "Not named yet", phone: "no phone on file", email: "no email on file" });
    expect(b).toMatchObject({ pgLogEmpty: true, pgLogReady: false });
    expect(b.pgV).toMatchObject({ has: false, none: true, state: "" });
    expect(b.pgPr).toMatchObject({ noAddr: true, addr: "No address yet" });
    expect(b.pgSl.value).toBe("");
    expect(text(b)).not.toMatch(/"(0|0\.00)"|\$0|\b0 min/);
  });
  it("claims nothing about what the response does not carry: no 'none' for roof history, the draft, storms or a duplicate", () => {
    const b = bag();
    expect(b).toMatchObject({ pgHistNone: false, pgHist: [] });
    expect(b.pgDr).toMatchObject({ show: false, none: false, loading: false, unav: false });
    expect(b.pgSt).toMatchObject({ hit: false, none: false, area: false, mapped: true });
    expect(b.pgDup.on).toBe(false);
    expect([b.pgStHitB, b.pgStHitT, b.pgStRadarT]).toEqual(["", "", ""]);
  });
});

describe("the visit card", () => {
  it("reads proposed, confirmed, arrived, moved and cancelled from the server's rows, and the clock only after mount", () => {
    const sat = (a: Partial<AppointmentV>) => bag({}, { head: head({ appointments: [visit(a)] }) }).pgV;
    expect(sat({})).toMatchObject({ state: "Proposed", sub: "Proposed, not confirmed yet", box: "pg-vbox is-prop", canConfirm: true, canArrive: false });
    expect(sat({ state: "confirmed", confirm_note: "by text" })).toMatchObject({ state: "Confirmed", sub: "Confirmed: how not noted · “by text”", canConfirm: false, canArrive: true, when: "Thu Dec 10, 11:00 am to 12:00 pm" });
    // Carson, 2026-12-16: the Owner is never blocked. An arrived visit still offers Reschedule and Cancel (the server answers with the warning to acknowledge);
    // anyone else keeps the design's page, which draws none after arrival.
    expect(sat({ state: "confirmed", arrived_at: "2026-12-10T17:05:00.000Z" })).toMatchObject({ state: "Arrived", arrivedOn: true, arrivedT: "Arrived on site at 11:05 am", canArrive: false, canResched: true, canCancel: true });
    const arrivedAs = (role: LeadInput["role"]) => bag({ role }, { head: head({ may: { ...NO_MAY, manage: true, bookVisit: true }, appointments: [visit({ state: "confirmed", arrived_at: "2026-12-10T17:05:00.000Z" })] }) }).pgV;
    expect(arrivedAs("project_manager")).toMatchObject({ canResched: false, canCancel: false });
    expect(arrivedAs("owner_admin")).toMatchObject({ canResched: true, canCancel: true });
    // A cancelled visit: Mark arrived is the Owner's (the server warns that it books the visit again); it is drawn only where no visit stands.
    const goneAs = (role: LeadInput["role"], extra: Partial<AppointmentV>[] = []) =>
      bag({ role }, { head: head({ may: { ...NO_MAY, manage: true, bookVisit: true }, appointments: [visit({ state: "cancelled", cancel_reason: "Customer asked to wait" }), ...extra.map((e) => visit(e))] }) }).pgV;
    expect(goneAs("owner_admin")).toMatchObject({ cancelled: true, canArriveCancelled: true });
    expect(goneAs("project_manager")).toMatchObject({ cancelled: true, canArriveCancelled: false });
    expect(goneAs("owner_admin", [{ id: "new", rescheduled_from: "a1" }])).toMatchObject({ cancelled: false, canArriveCancelled: false });
    expect(bag({ now: null }, { head: head({ appointments: [visit({ state: "confirmed" })] }) }).pgV.canArrive).toBe(false);
    expect(bag({ now: new Date("2026-12-11T16:00:00Z") }, { head: head({ appointments: [visit({ state: "confirmed" })] }) }).pgV.canArrive).toBe(false);
    const moved = bag({}, { head: head({ appointments: [visit({ id: "old", state: "cancelled", cancel_reason: "moved", starts_at: "2026-12-09T17:00:00.000Z", ends_at: null }), visit({ id: "new", rescheduled_from: "old" })] }) }).pgV;
    expect(moved).toMatchObject({ has: true, movedOn: true, moved: "Visit moved from Wed Dec 9, 11:00 am" });
    const gone = bag({}, { head: head({ appointments: [visit({ state: "cancelled", cancel_reason: "Customer asked to wait" })] }) }).pgV;
    expect(gone).toMatchObject({ has: false, none: true, cancelled: true, sub: "Visit cancelled: Customer asked to wait", oldT: "Thu Dec 10, 11:00 am to 12:00 pm" });
  });
  it("reads a retired lead as retired with its reason, and the lead as no longer worked", () => {
    const b = bag({}, { head: head({ status: "retired", retirement_reason: "no_response" }) });
    expect(b).toMatchObject({ pgRet: true, pgRetT: "Retired No response. The lead is in Lost & Dead and the Archive.", pgAct: false, pgOffB: false, pgRestoreOn: false });
    expect(b.pgV).toMatchObject({ canBook: false, canConfirm: false });
  });
  it("a lead past Inspection draws no call, text or source controls (the design's `past`)", () => {
    expect(bag({}, { step: { id: "quote", label: "Quote" } })).toMatchObject({ pgAct: false, pgSrcRo: true });
  });
});

describe("the offline notice and the times", () => {
  it("says 'As of' with the time the data was read, in the company's zone", () => {
    const b = bag({ offline: true });
    expect(b).toMatchObject({ pgOffB: true, pgOff: true, pgLogAsOf: true, pgLogAsOfText: "Data shown as of 10:00 am" });
    expect(b.pgAsOfText).toBe("Data shown as of 10:00 am. Calls, visits and changes on this lead need a connection. Nothing is saved until you are back online.");
    expect(bag()).toMatchObject({ pgOffB: false, pgOff: false, pgLogAsOf: false });
    expect(asOfText(null)).toBe("");
    expect(stamp("nope")).toBe("");
  });
  it("lists the language changes newest first with the person's name and the note, and no name from an id", () => {
    const h = bag({}, { head: head({ salesLanguageHistory: [
      { id: "1", previous: "en", language: "es", note: "Customer asked", changedByName: "Wren Tester", changedAt: "2026-12-02T18:00:00.000Z" },
      { id: "2", previous: "es", language: "en", changedByName: null, changedAt: "2026-12-04T18:00:00.000Z" },
    ] }) }).pgLh;
    expect(h.on).toBe(true);
    expect(h.rows).toEqual([{ text: "Sales language changed to English, Fri Dec 4, 12:00 pm", why: "" }, { text: "Sales language changed to Spanish by Wren Tester, Wed Dec 2, 12:00 pm", why: "Note: Customer asked" }]);
  });
  it("shows Lead from only where the server sent it", () => {
    expect(bag({}, { head: head({ leadFrom: "company", soldBy: null }) }).pgLf).toMatchObject({ words: "Company lead", can: false, noneOn: true });
    expect(bag({}, { head: head({ leadFrom: "found", soldBy: "u", soldByName: "Wren Tester" }) }).pgLf).toMatchObject({ words: "Found by Wren Tester", can: true });
    // a found lead whose finder is gone from the company is never "Company lead"
    expect(bag({}, { head: head({ leadFrom: "found", soldBy: null, soldByName: null }) }).pgLf).toMatchObject({ words: "Found by a former member", can: false });
    expect(bag({ role: "project_manager" }, { head: head({ may: { ...ALL, leadFrom: false } }) }).pgLf).toMatchObject({ words: "", can: false, noneOn: false });
  });
});

describe("no sample text in a live bag", () => {
  it("never puts a sample name, job number or time of the design into the bag", () => {
    const sentinels: string[] = sampleSentinels(read("fixtures/canvas/registry.ts"));
    const list = [...new Set([...sentinels, "Whitfield", "Olsen", "Hale", "Dana", "Terry", "P-1044", "P-1045", "P-1046", "Cedar Bluff", "Willow Way", "10:09", "10:12", "Gabe", "Eli", "Jaran", "Allen"])];
    const states: LeadInput[] = [
      input(), input({ offline: true }), input({ role: "general_contractor" }, { head: head({ may: NO_MAY }), assignedToMe: false }),
      input({}, { head: head({ status: "retired", retirement_reason: "duplicate" }) }), input({}, { head: head({ contacts: [], calls: [], appointments: [] }) }), input({}, { head: "loading" }), input({}, { head: "denied" }),
    ];
    for (const s of states) expect(list.filter((w) => text(leadBag(s)).includes(w)), String(typeof s.data.head === "string" ? s.data.head : s.role)).toEqual([]);
  });
});

describe("the page's words", () => {
  it("has every fixed sentence this page writes in both word files, with the same markers", () => {
    const found = new Set<string>();
    const src = read("app/pages/project/lead/bag.ts");
    for (const m of src.matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));
    // Every call writes its sentence as a string literal, so the scan above sees it (a sentence picked by a condition inside the call would be missed).
    expect([...src.matchAll(/\bt[p]?\(\s*([^"\s])/g)].map((m) => m[0])).toEqual([]);
    expect(found.size).toBeGreaterThan(40);
    const bad: string[] = [];
    const norm = (x: string) => x.replace(/\{(\d)#\}/g, "{$1}");
    const E = en as Record<string, string>;
    const S = es as Record<string, string>;
    const known = new Set(Object.values(E).map(norm));
    for (const w of found) {
      const k = wordKey(w);
      if ((E[k] === undefined || norm(E[k]!) !== norm(w)) && !known.has(norm(w))) bad.push(`en: ${w}`);
      else if (E[k] !== undefined && norm(E[k]!) === norm(w) && !S[k]) bad.push(`es: ${w}`);
    }
    expect(bad).toEqual([]);
  });

  it("turns the page's own sentences, including the ones with a value in them, into Spanish when the page is drawn", () => {
    const W = makeWords({ en, es }, rules);
    const states = [
      bag({}, { head: head({ mayText: false, contacts: [{ id: "c", name: "Mara Quill", role: null, is_primary: true, points: [pt("phone", "1")] }], appointments: [visit()] }) }),
      bag({ offline: true }), bag({ role: "general_contractor" }, { head: head({ may: NO_MAY }), assignedToMe: false }), bag({}, { head: head({ status: "retired", retirement_reason: "no_response" }) }),
    ];
    for (const b of states) {
      const doc = new FDoc(`<div data-sh-words>${renderToStaticMarkup(createElement(Fragment, null, Page(b), PageAfter(b)))}</div>`);
      walkWords(doc as unknown as Document, W, "es");
      const shown = doc.texts().join(" | ");
      for (const english of ["Text is off", "Email is not sent", "Contact details are read here", "How we know: not recorded", "Proposed, not confirmed yet", "Retired No response", "Read only. The Owner and", "May call:", "May text:", "May email:", "Sales language changed", "Data shown as of "]) expect(shown, english).not.toContain(english);
      // Typed text stays as typed.
      if (!/Contact details for customers/.test(shown)) expect(shown).toContain("700 Dash Test Ave");
    }
  });
});
