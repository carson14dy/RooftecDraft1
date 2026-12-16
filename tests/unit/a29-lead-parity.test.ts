import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { leadBag, NO_ACTIONS, NO_UI, type LeadHead, type MayV } from "../../app/pages/project/lead/bag";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import type { Bag } from "../../app/ui/runtime";
import { rewrittenLogic } from "./rewritten-logic";

// A29 T2: the Project-Lead bag, fed the response the engine gives for the design's sample lead, gives the same page keys as the design's own logic
// (the sample board's app/sample/lead-design.ts, once app/ui/legacy/Project-Lead.logic.ts) for the Owner, the Project manager, Gabe (Sales, his job), Eli (Sales, not his job) and Jaran (General contractor), on P-1045,
// and for the first-use panel (P-1046, no call, no visit). The sample render stays on the design logic; this test keeps the production page bag and the design from drifting.
//
// What the live data cannot say, or what the brief holds (docs/briefs/a29-lead-screen.md, decisions 1 and 5 to 8), is listed in DIFFERENCES with the reason. Every key
// the page reads is accounted for (the last test): compared, listed in DIFFERENCES, a sheet key (the sheets are closed in T2), a function, or a shell or frame key.
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Project-Lead.tsx");
const logics = import.meta.glob("../../app/ui/legacy/*.logic.ts");

type Who = "owner" | "pm" | "sales-gabe" | "sales-eli" | "gc";
async function design(who: Who, job: string, panelState = "ready") {
  vi.resetModules();
  const s = await screens["../../app/ui/generated/Project-Lead.tsx"]!();
  const L = await rewrittenLogic("Project-Lead", logics);
  const host = new DcHost({ file: "Project-Lead", Logic: withInstance(L), screen: s.default, props: boardProps(s.meta, { viewAs: who, panelState }) });
  host.logic.state = { ...host.logic.state, kitJob: job };
  const { bag, error } = host.bag();
  expect(error, "renderVals").toBeNull();
  return bag as Bag;
}

// ---- the sample leads as the API answers them (synthetic: the design's facts, the server's shapes)
const JOB = "11111111-1111-1111-1111-111111111111";
const ALL: MayV = { manage: true, consent: true, leadFrom: true, language: true, historyConfirm: true, movePin: true, dnc: true, logCall: true, bookVisit: true };
const NONE: MayV = { manage: false, consent: false, leadFrom: false, language: false, historyConfirm: false, movePin: false, dnc: false, logCall: false, bookVisit: false };
// What mayOnJob (server/projects.ts, the A29 engine) answers for each role: project.manage is the Owner's, an Admin's and the Project manager's; Sales has none of it, but on a
// job he sold (Gabe) the server says logCall, bookVisit and dnc (Carson, 2026-12-10: "1. yes"), and on a job he did not (Eli) none; the General contractor has none.
interface Role { who: Who; role: "owner_admin" | "project_manager" | "estimator" | "general_contractor"; may: MayV; leadFrom: boolean; assigned: boolean | null }
const ROLES: Role[] = [
  { who: "owner", role: "owner_admin", may: ALL, leadFrom: true, assigned: null },
  { who: "pm", role: "project_manager", may: { ...ALL, consent: false, leadFrom: false, historyConfirm: false, movePin: false }, leadFrom: false, assigned: null },
  { who: "sales-gabe", role: "estimator", may: { ...NONE, dnc: true, logCall: true, bookVisit: true }, leadFrom: false, assigned: null },
  { who: "sales-eli", role: "estimator", may: NONE, leadFrom: false, assigned: null },
  { who: "gc", role: "general_contractor", may: NONE, leadFrom: false, assigned: false },
];
const NOW = new Date("2026-11-14T16:12:00Z"); // Sat Nov 14, 10:12 am Central: the design's "now"

const point = (kind: string, value: string, c: boolean, t: boolean, e: boolean, recorded: boolean) => ({
  id: "p-" + kind, kind, value, call: c, text: t, email: e, mayText: t, consentRecordedAt: recorded ? "2026-11-13T22:48:00.000Z" : null, consentRecordedByName: recorded ? "Gabe" : null,
});
/** P-1045 (Dana Whitfield, Gabe's lead): a first visit confirmed for Sat Nov 14, 11:00 am to 12:00 pm; may call and text, email never answered. */
function p1045(r: Role): LeadHead {
  return {
    id: JOB, jobNumber: "P-1045", status: "open", revision: 1, work_type: "replacement", lead_source: "referral", address_line: "6120 S Cedar Bluff Rd", unit: null, city: "Sioux Falls",
    sales_language: "en", inquiry_received_at: "2026-11-13T22:48:00.000Z", first_contact_at: "2026-11-13T23:06:00.000Z", retirement_reason: null,
    ...(r.leadFrom ? { leadFrom: "found" as const, soldBy: "u-gabe", soldByName: "Gabe" } : {}),
    may: r.may, mayText: true,
    contacts: [{ id: "c1", name: "Dana Whitfield", role: null, is_primary: true, points: [point("phone", "(605) 555-0145", true, true, false, true), point("email", "dana.whitfield@example.com", false, false, false, false)] }],
    calls: [{ id: "k1", at: "2026-11-13T23:06:00.000Z", outcome: "answered", ...(r.role === "general_contractor" ? {} : { note: "Called back the missed call and booked the first visit." }), byName: "Gabe" }],
    appointments: [{ id: "a1", starts_at: "2026-11-14T17:00:00.000Z", ends_at: "2026-11-14T18:00:00.000Z", state: "confirmed", rescheduled_from: null, cancel_reason: null }],
    salesLanguageHistory: [],
  };
}
/** P-1046 (Terry Olsen): a voicemail, no address, no call, no visit, no consent answered. */
function p1046(r: Role): LeadHead {
  return {
    id: JOB, jobNumber: "P-1046", status: "open", revision: 1, work_type: "replacement", lead_source: "repeat_customer", address_line: null, unit: null, city: null,
    sales_language: "en", inquiry_received_at: "2026-11-14T15:52:00.000Z", first_contact_at: null, retirement_reason: null,
    ...(r.leadFrom ? { leadFrom: "company" as const, soldBy: null, soldByName: null } : {}),
    may: r.may, mayText: false,
    contacts: [{ id: "c2", name: "Terry Olsen", role: null, is_primary: true, points: [point("phone", "(605) 555-0129", false, false, false, false), point("email", "terry.olsen@example.com", false, false, false, false)] }],
    calls: [], appointments: [], salesLanguageHistory: [],
  };
}
const bagOf = (r: Role, head: LeadHead, over: { offline?: boolean } = {}): Bag =>
  leadBag({ jobId: JOB, role: r.role, timeZone: "America/Chicago", data: { head, step: { id: "leads", label: "Leads" }, levels: null, assignedToMe: r.assigned }, now: NOW, offline: over.offline ?? false, asOf: NOW, ui: NO_UI, act: NO_ACTIONS });
const pick = (o: Bag, keys: string[]) => Object.fromEntries(keys.map((k) => [k, o[k]]));

/** Keys compared as they are, for every role. */
const SAME = [
  "pgOff", "pgSrcNote", "pgSrcRoT", "pgRet", "pgLogAsOf", "pgCallCaution", "pgEmailOff", "pgLogLoading", "pgLogUnav",
]
/** Compared for the Owner, the Project manager and Jaran, where the server's `may` and the design's role agree. */
const GATED = ["pgAct", "pgRoOn", "pgOwner", "pgSrcRo", "pgOffB", "pgCallCautionOn", "pgCanLift", "pgDnc", "pgRestoreOn", "pgTextOff"];

/** What the design says and the live data cannot (or the brief holds), key by key, with the reason. */
const DIFFERENCES: Record<string, string> = {
  pgSrc: "the design's select value is the label ('Referral'); live is the stored code ('referral'); the label is compared in pgSrcRoT and pgSrcNote.",
  pgSrcs: "same: the options carry the stored code; changing the lead source after create is held (G6, decision 1), so the select is off for everyone.",
  pgSrcOff: "held (G6): the design enables the select for whoever works the lead; live is off for everyone.",
  pgSrcIn: "held (G6): a no-op.",
  pgSrcOther: "held (G6): a no-op.",
  pgMeasHref: "the design's link is a design file address; live is the Measure tab's address.",
  pgLf: "Lead from is the Owner's or an Admin's on the server (decision 5, open item 285): the Project manager and Sales read no words and no Change button live, where the design draws 'Found by Gabe' for everyone. The Owner's words and Change button are compared.",
  pgSl: "held for Sales (decision 6, open item 286): the design lets Sales change the language on his own jobs; `may.language` is the Owner's, an Admin's and the Project manager's. The value and the Owner's and Project manager's Change button are compared.",
  pgLh: "the design lists Lead from changes beside language changes; live has the language changes only (no Lead from history in the response).",
  pgSp: "speed to lead is held (G4): the design's inquiry text names the channel ('missed call') and the business-minutes result, and the waiting timer; live reads the recorded times only.",
  pgCallNow: "a function of the page.",
  pgLogCall: "a function of the page.",
  pgTextWhy: "the response has one signal, mayText: it is false for no consent and for an opt-out alike, so live says both and never names an opt-out (the design names the opt-out).",
  pgTextWhyOn: "live reads mayText alone; the design also gates on consent per channel (compared for the open case).",
  pgEmailWhy: "no email signal in the response (mayText only): live says email is not sent from here yet, the design says 'No consent to email on file'.",
  pgEmailWhyOn: "same.",
  pgLock: "plan docs/plan/rooftec-app-plan.md:271 and row 282 give the General contractor read on leads, calls and visits; the design's gcLock (contact details and calls hidden on a job not his) is a question for Carson (open item). Live reads them; Jaran stays read only.",
  pgLockT: "same: the lock line is never drawn live.",
  pgLog: "compared by row in its own assertion: the response has no 'Text received' or 'Missed call' outcome, no direction ('I called'), and no business-hours text.",
  pgCu: "the name, phone and email are compared; canEdit is the Owner's (the consent right, the server's contact write); the customer link needs the customer drawer (not built) so it is plain text; the read-only line says the Owner changes these.",
  pgCons: "the label, class, aria text and editable state are compared; 'How we know' reads who recorded the answer and when, where the design reads a sample sentence. Consent change is the Owner's or an Admin's (`may.consent`).",
  pgCanDnc: "do-not-contact follows `may.dnc` (customer.stop on a job Sales owns), not the design's role.",
  pgDncGo: "a function of the page.",
  pgDncT: "no opt-out field in the response: live never draws the opted-out state (compared: never drawn).",
  pgV: "the visit's kind ('First visit'), who goes, how it was confirmed and its outcome are held (G9): live says 'Visit' and 'Confirmed: how not noted'. The times, state, move and the buttons the server allows are compared.",
  pgPr: "the point's source, the pin move and Add address are held (G10); live says only what it knows (the address) and points to the map.",
  pgDr: "the building draft is not in the response: live claims neither a draft nor 'none'.",
  pgHist: "roof history is not in the response: no rows.",
  pgHistNone: "the response carries no roof history, so 'none entered' would be a claim: live draws neither the rows nor the none line.",
  pgHistAdd: "no roof-history write in this ticket: live draws no Add an entry.",
  pgHistNoChoose: "no roof history, no choice.",
  pgHistDis: "same.",
  pgSt: "storms near the property are not in the response: live draws the card that points to the map (mapped), never a hit and never 'none'.",
  pgDup: "possible duplicates are not in the response, and Keep separate and Merge are held (G11): nothing is drawn.",
  pgStHitB: "re-pin key (A29 T1): empty live; the storm hit branch is off.",
  pgStHitT: "same.",
  pgStRadarT: "same.",
  pgSpNote: "Sample 4 re-pin: the design says the sample's times and its own business hours; live names the zone the times are drawn in and says business minutes count the company's hours (the page carries no hours).",
  pgAsOfText: "live is the moment the data was read, in the design's sentence; the design's is a sample time.",
  pgLogAsOfText: "same.",
  pgStaleText: "the design names a sample person and time; live is empty until a stale edit is answered (T4).",
  pgRoT: "for Sales on a job that is not his (Eli) live says the job is not his and names who works it; Gabe (his own job) and the others read the design's sentence or no banner.",
  pgRetT: "compared on a retired job in the bag test; the design's text carries a sample reason.",
  pgRestore: "a function of the page.",
  pgNudge: "the pin move is held (G10).",
  pgMoveT: "same.",
  pgMoveOff: "same.",
  pgEf: "the inline form opens for the Owner (its fields start from the lead's contact); closed until Edit is pressed.",
  pgEfIn: "same (functions).",
  pgEfErr: "same.", pgEfBad: "same.", pgEdOffOn: "same.", pgEdStale: "same.",
};

const OWN = ["pgLogReady", "pgLogEmpty", "pgLf", "pgSl", "pgLh", "pgSp", "pgLog", "pgCu", "pgCons", "pgV", "pgPr", "pgSt", "pgDup", "pgDr", "pgHist"];
// The sheets (Lead from, Sales language, Source, Confirm, Consent, Roof history, Address): closed in T2, every key exists and is quiet (a29-lead-bag.test.ts).
const SHEET = ["pgF", "pgIn", "pgBadA", "pgErr", "pgMsg", "pgMsgOn", "pgLabel", "pgSaveOff", "pgOffLine", "pgStaleReload", "pgSrcSave", "pgLfJob", "pgLfOpts", "pgSlOpts", "pgSlHint", "pgLfSave", "pgSlSave", "pgConfHows",
  "pgConfWhat", "pgConfLabel", "pgConfSave", "pgConsT", "pgConsOpts", "pgConsHint", "pgConsSave", "pgHistKinds", "pgHistSave", "pgAddr", "pgAddrSave", "pgAddrPin"];

describe("the Lead bag equals the design logic's on the sample lead P-1045 (A29 T2)", () => {
  for (const r of ROLES) {
    it(`${r.who}: the page's keys, the lead source, the visit, the contact, the consent chips and the log`, async () => {
      const want = await design(r.who, "P-1045");
      const got = bagOf(r, p1045(r));
      for (const k of SAME) expect(got[k], `${r.who} ${k}`).toEqual(want[k]);
      expect(got.pgSrcRoT).toBe("Referral");
      expect(got.pgSl.value).toBe(want.pgSl.value);

      // Where the server's `may` and the design's role agree (the Owner, the Project manager, Jaran).
      const sales = r.who === "sales-eli"; // Gabe works his own job as the design says; Eli (not his job) reads only, where the design lets any Sales work it
      if (!sales) {
        for (const k of GATED) expect(got[k], `${r.who} ${k}`).toBe(want[k]);
        if (r.who !== "sales-gabe") expect(!!got.pgSl.can).toBe(!!want.pgSl.can);
        expect(got.pgRoT).toBe(want.pgRoT);
        expect(pick(got.pgV, ["canConfirm", "canResched", "canCancel", "canArrive", "canBook"])).toEqual(pick(want.pgV, ["canConfirm", "canResched", "canCancel", "canArrive", "canBook"]));
        expect(got.pgCanDnc).toBe(!!want.pgCanDnc);
        // Gabe: the design's Sales acts, so his Language is the one held key (`may.language` is not his; DIFFERENCES pgSl).
        if (r.who === "sales-gabe") expect(got.pgSl.can).toBe(false);
      } else {
        // Eli: no right on a job he does not own (his `may` is off): the lead reads as read only and every control is off, where the design lets him work it.
        expect(got).toMatchObject({ pgAct: false, pgRoOn: true, pgSrcRo: true, pgTextOff: true, pgOffB: false });
        expect(got.pgSl.can).toBe(false);
        expect(got.pgV).toMatchObject({ canConfirm: false, canResched: false, canCancel: false, canArrive: false, canBook: false });
        expect(got.pgRoT).toBe("Read only. This job is not yours. The Owner, the Project manager and the Sales person who sold it work its leads, calls and visits.");
        expect(got.pgCanDnc).toBe(false);
      }

      // Lead from: the Owner's words and Change button; nobody else reads them.
      if (r.role === "owner_admin") expect(pick(got.pgLf, ["words", "can", "noneOn"])).toEqual(pick(want.pgLf, ["words", "can", "noneOn"]));
      else expect(got.pgLf).toMatchObject({ words: "", can: false, noneOn: false });

      // The visit: times, state and the pill, the box and where Start measuring goes after arrival.
      expect(pick(got.pgV, ["has", "none", "cancelled", "when", "moved", "movedOn", "state", "stateCls", "hasState", "box", "arrivedT", "arrivedOn", "past", "pastOn", "oldT"])).toEqual(
        pick(want.pgV, ["has", "none", "cancelled", "when", "moved", "movedOn", "state", "stateCls", "hasState", "box", "arrivedT", "arrivedOn", "past", "pastOn", "oldT"]),
      );
      expect(got.pgV.canRecord).toBe(false); // held (G9)
      expect(got.pgV).toMatchObject({ kind: "Visit", sub: "Confirmed: how not noted", who: "", outcomeOn: false });

      // The contact (unless Jaran's lock hides the block) and the consent chips.
      if (r.role === "general_contractor") {
        // DIFFERENCE (pgLock): the design hides the log and the contact block from Jaran on a job not his; live reads them (see DIFFERENCES).
        expect(want.pgCons).toEqual([]);
        expect(want.pgLog).toEqual([]);
        expect(got).toMatchObject({ pgLock: false, pgLogReady: true });
        expect(got.pgCu.open).toBe(true);
      }
      if (r.role !== "general_contractor") {
        expect(pick(got.pgCu, ["name", "phone", "email", "open", "ownOn", "own"])).toEqual(pick(want.pgCu, ["name", "phone", "email", "open", "ownOn", "own"]));
        const cols = ["ch", "label", "cls", "aria"];
        expect((got.pgCons as Bag[]).map((c) => pick(c, cols))).toEqual((want.pgCons as Bag[]).map((c) => pick(c, cols)));
        // Only the Owner or an Admin changes consent on the server; the design lets the Project manager and the accountable Sales do it too.
        expect((got.pgCons as Bag[]).map((c) => c.ed)).toEqual(r.role === "owner_admin" ? [true, true, true] : [false, false, false]);
        expect((got.pgCons as Bag[]).every((c) => c.how === (c.ch === "email" ? "How we know: not recorded" : "How we know: recorded by Gabe, Fri Nov 13"))).toBe(true);
        // The log: the answered call as the design's row (its other two rows, 'Text received' and 'Missed call', are not call outcomes the server holds).
        const w = (want.pgLog as Bag[]).find((x) => x.outcome === "Answered")!;
        expect((got.pgLog as Bag[]).map((x) => pick(x, ["when", "outcome", "note", "who", "cls"]))).toEqual([pick(w, ["when", "outcome", "note", "who", "cls"])]);
        expect(got.pgLogReady).toBe(true);
      }
      // The customer link and the opt-out state are never drawn live; the contact edit is the Owner's, closed until Edit is pressed.
      expect(got.pgCu).toMatchObject({ canEdit: r.role === "owner_admin", editing: false, link: false });
      expect(got.pgDnc).toBe(false);
      expect(got.pgCanLift).toBe(false);
    }, 30_000);
  }

  it("text is offered only with consent: the design and the bag agree for P-1045 (yes) and P-1046 (unknown)", async () => {
    for (const [job, head, mayText] of [["P-1045", p1045, true], ["P-1046", p1046, false]] as const) {
      const r = ROLES[0]!;
      const want = await design("owner", job);
      const got = bagOf(r, head(r));
      expect(got.pgTextOff, job).toBe(want.pgTextOff);
      expect(got.pgTextOff, job).toBe(!mayText);
      expect(got.pgTextWhyOn, job).toBe(!mayText);
      expect(want.pgTextWhyOn, job).toBe(!mayText);
    }
  }, 30_000);

  it("first use (P-1046, the first-use panel): no call, no visit, no first contact; the design and the bag agree, and nothing reads as zero", async () => {
    const r = ROLES[0]!;
    const want = await design("owner", "P-1046", "first use");
    const got = bagOf(r, p1046(r));
    for (const k of ["pgLogEmpty", "pgLogReady", "pgLock", "pgCallCaution", "pgCallCautionOn", "pgTextOff", "pgAct", "pgSrcRoT", "pgSrcNote"]) expect(got[k], k).toEqual(want[k]);
    expect(got.pgLog).toEqual([]);
    expect(pick(got.pgV, ["has", "none", "cancelled", "when", "state", "hasState", "canBook"])).toEqual(pick(want.pgV, ["has", "none", "cancelled", "when", "state", "hasState", "canBook"]));
    expect(pick(got.pgCu, ["name", "phone", "email"])).toEqual(pick(want.pgCu, ["name", "phone", "email"]));
    expect((got.pgCons as Bag[]).map((c) => pick(c, ["label", "cls", "aria"]))).toEqual((want.pgCons as Bag[]).map((c) => pick(c, ["label", "cls", "aria"])));
    expect(got.pgCons.every((c: Bag) => c.label.endsWith("unknown") && c.how === "How we know: not recorded")).toBe(true);
    expect(got.pgLf).toMatchObject({ words: want.pgLf.words, can: false, noneOn: true }); // the Owner sees "No seller on this job yet."
    // The design's timer ('Waiting 20 min') is held (G4): live reads no first contact and no timer.
    expect(want.pgSp.waiting).toBe(true);
    expect(got.pgSp).toMatchObject({ waiting: false, hasFirst: false, none: true, hasChip: false, callNow: false });
    // No address: the design says "No address yet · pin, 9 miles northwest"; live says it has no address and claims no point.
    expect(got.pgPr).toMatchObject({ noAddr: true, addr: "No address yet", area: false });
    expect(JSON.stringify(got, (_k, v) => (typeof v === "function" ? undefined : v))).not.toMatch(/"(0|0\.00)"|\$0/);
  }, 30_000);

  it("accounts for every key the page reads: compared, listed as a difference, a closed sheet's key, a function, or a shell or frame key", async () => {
    const src = readFileSync(new URL("../../app/ui/generated/_pages/Project-Lead.tsx", import.meta.url), "utf8");
    const KEYS = [...new Set([...src.slice(src.indexOf("export function PageBody(")).matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
    const bag = bagOf(ROLES[0]!, p1045(ROLES[0]!));
    const unaccounted = KEYS.filter((k) => !SAME.includes(k) && !GATED.includes(k) && !OWN.includes(k) && !SHEET.includes(k) && !(k in DIFFERENCES) && typeof bag[k] !== "function" && !/^(kit|sh)/.test(k));
    expect(unaccounted).toEqual([]);
    for (const k of KEYS) expect(k in bag, k).toBe(true);
    for (const k of Object.keys(DIFFERENCES)) expect(k in bag, k).toBe(true);
    expect(Object.keys(DIFFERENCES).filter((k) => SAME.includes(k) || GATED.includes(k))).toEqual([]);
    // The six re-pin keys are all differences.
    for (const k of ["pgAsOfText", "pgLogAsOfText", "pgStaleText", "pgStHitB", "pgStHitT", "pgStRadarT"]) expect(k in DIFFERENCES, k).toBe(true);
  });
});
