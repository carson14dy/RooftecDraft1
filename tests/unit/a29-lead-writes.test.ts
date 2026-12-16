import { readFileSync } from "node:fs";

import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { leadBag, NO_ACTIONS, NO_UI, type LeadHead, type MayV } from "../../app/pages/project/lead/bag";
import { confFields, consFields, currentVisit, languageFields, leadFromFields, NO_SHEET, refillFields, refusalAside, saveSheet, sheetBag, staleText, type Sheet } from "../../app/pages/project/lead/sheets";
import { NO_VISIT, saveVisit } from "../../app/pages/project/lead/visit-sheet";
import { wordKey } from "../../app/pages/project/lead/words";
import * as W from "../../app/pages/project/lead/writes";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Lead";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// A29 T4: the Lead page's writes (request shapes, the gate, stale 409s) and its sheets' own rules, on an injected fetch. Synthetic data only.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
type Call = { method: string; path: string; body: any };
/** A fetch that answers from a queue (the last answer repeats) and keeps what it was asked. */
function fake(...answers: Array<{ status?: number; body?: unknown } | "offline">) {
  const calls: Call[] = [];
  let n = 0;
  const f = (async (path: string, init: RequestInit) => {
    calls.push({ method: init.method ?? "GET", path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const a = answers[Math.min(n++, answers.length - 1)] ?? { status: 200, body: {} };
    if (a === "offline") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const ALL: MayV = { manage: true, consent: true, leadType: true, language: true, historyConfirm: true, movePin: true, dnc: true, logCall: true, bookVisit: true };
const NONE: MayV = { manage: false, consent: false, leadType: false, language: false, historyConfirm: false, movePin: false, dnc: false, logCall: false, bookVisit: false };
const owner: W.Gate = { may: ALL, viewing: false, role: "owner_admin" };
const seller: W.Gate = { may: { ...ALL, leadType: false, consent: false }, viewing: false, role: "estimator" };
const JANE_VIEWING: W.Gate = { may: ALL, viewing: true, role: "owner_admin" };
const STALE = { status: 409, body: { error: "stale_revision", message: "This record changed since you read it.", details: { changedBy: "Mara Quill", changedAt: "2026-12-10T17:30:00.000Z" } } };
const JOB = "22222222-2222-2222-2222-222222222222";

describe("the gate", () => {
  it("sends nothing while viewing as someone else, whatever `may` says", async () => {
    const { f, calls } = fake();
    const g = JANE_VIEWING;
    const all = await Promise.all([
      W.logCall(f, g, JOB, { outcome: "answered" }), W.bookVisit(f, g, JOB, { startsAt: "2026-12-12T17:00:00Z" }), W.confirmVisit(f, g, { id: "a", revision: 1 }, { how: "By text" }),
      W.markArrived(f, g, { id: "a", revision: 1 }), W.cancelVisit(f, g, { id: "a", revision: 1 }, "no"), W.rescheduleVisit(f, g, { id: "a", revision: 1 }, { startsAt: "2026-12-12T17:00:00Z" }),
      W.doNotContact(f, g, JOB, {}), W.recordConsent(f, g, { id: "p", kind: "phone", revision: 1 }, "call", true), W.setSalesLanguage(f, g, { id: JOB, revision: 1 }, "es", "n"),
      W.setLeadFrom(f, g, JOB, "found", "r"), W.restoreJob(f, g, { id: JOB, revision: 1 }, "r"), W.addHistoryEntry(f, g, "prop", { year: "2011", work: "w", source: { kind: "k", givenBy: "g" } }),
      W.addHistorySource(f, g, "e", { kind: "k", givenBy: "g" }), W.chooseHistorySource(f, g, { id: "e", revision: 1 }, "s", "r"),
    ]);
    expect(calls).toEqual([]);
    for (const r of all) expect(r).toMatchObject({ ok: false, code: "viewing" });
  });

  it("sends nothing without the server's flag", async () => {
    const { f, calls } = fake();
    const g: W.Gate = { may: NONE, viewing: false, role: "general_contractor" };
    const r = await W.logCall(f, g, JOB, { outcome: "answered" });
    expect(r).toMatchObject({ ok: false, code: "forbidden" });
    expect(await W.logCall(f, { may: undefined, viewing: false, role: "owner_admin" }, JOB, { outcome: "answered" })).toMatchObject({ ok: false });
    expect(calls).toEqual([]);
  });

  it("gives Lead from to the Owner or an Admin only: not Sales, not the Project manager, not even with the server's flag", async () => {
    const { f, calls } = fake({ status: 201, body: { changed: true } });
    for (const role of ["estimator", "project_manager", "general_contractor", "crew"] as const) {
      expect(await W.setLeadFrom(f, { may: ALL, viewing: false, role }, JOB, "found", "why")).toMatchObject({ ok: false, code: "forbidden" });
    }
    expect(await W.setLeadFrom(f, seller, JOB, "found", "why")).toMatchObject({ ok: false });
    expect(calls).toEqual([]);
    expect((await W.setLeadFrom(f, owner, JOB, "found", "  the seller found it  ")).ok).toBe(true);
    expect(calls).toEqual([{ method: "POST", path: `/api/projects/${JOB}/lead-type`, body: { leadType: "found", reason: "the seller found it" } }]);
  });

  it("reads the flag under either name the engine gives it", () => {
    const { leadType: _t, ...bare } = NONE;
    expect(W.allowed({ may: { ...bare, leadFrom: true }, viewing: false, role: "owner_admin" }, "leadFrom")).toBe(true);
    expect(W.allowed({ may: { ...bare, leadType: true }, viewing: false, role: "owner_admin" }, "leadFrom")).toBe(true);
    expect(W.allowed({ may: NONE, viewing: false, role: "owner_admin" }, "leadFrom")).toBe(false);
  });

  it("asks for the do-not-contact flag and the right to record an outcome on the job (manage, or logCall for Sales on a job they own)", async () => {
    const { f, calls } = fake({ status: 201, body: {} });
    expect((await W.doNotContact(f, { may: { ...ALL, manage: false, logCall: false }, viewing: false, role: "estimator" }, JOB, {})).ok).toBe(false);
    expect((await W.doNotContact(f, { may: { ...ALL, dnc: false }, viewing: false, role: "estimator" }, JOB, {})).ok).toBe(false);
    expect(calls).toEqual([]);
    // Carson, 2026-12-10: Sales on a job they own record the outcome (the server answers manage false, logCall true).
    expect((await W.doNotContact(f, { may: { ...ALL, manage: false }, viewing: false, role: "estimator" }, JOB, {})).ok).toBe(true);
    calls.length = 0;
    expect((await W.doNotContact(f, owner, JOB, { note: " asked on the phone " })).ok).toBe(true);
    expect(calls[0]).toEqual({ method: "POST", path: `/api/projects/${JOB}/outcomes`, body: { kind: "opt_out", note: "asked on the phone" } });
  });
});

describe("the contact log and the visit", () => {
  it("logs a call with its outcome and note", async () => {
    const { f, calls } = fake({ status: 201, body: { id: "c1" } });
    expect((await W.logCall(f, owner, JOB, { outcome: "left_message", note: " rang twice " })).ok).toBe(true);
    expect(calls[0]).toEqual({ method: "POST", path: `/api/projects/${JOB}/calls`, body: { outcome: "left_message", note: "rang twice" } });
    expect(await W.logCall(f, owner, JOB, { outcome: "texted" })).toMatchObject({ ok: false });
    expect(calls).toHaveLength(1);
  });

  it("books a visit with ISO times, and refuses an end before the start", async () => {
    const { f, calls } = fake({ status: 201, body: { id: "a1" } });
    expect((await W.bookVisit(f, owner, JOB, { startsAt: "2026-12-12T17:00:00Z", endsAt: "2026-12-12T18:00:00Z" })).ok).toBe(true);
    expect(calls[0]).toEqual({ method: "POST", path: `/api/projects/${JOB}/appointments`, body: { startsAt: "2026-12-12T17:00:00.000Z", endsAt: "2026-12-12T18:00:00.000Z" } });
    expect(await W.bookVisit(f, owner, JOB, { startsAt: "2026-12-12T17:00:00Z", endsAt: "2026-12-12T16:00:00Z" })).toMatchObject({ ok: false });
    expect(await W.bookVisit(f, owner, JOB, { startsAt: "not a time" })).toMatchObject({ ok: false });
    expect(calls).toHaveLength(1);
  });

  it("confirms with the revision, and how they confirmed leads the note", async () => {
    const { f, calls } = fake({ body: { id: "a1" } });
    expect((await W.confirmVisit(f, owner, { id: "a1", revision: 4 }, { how: "By text", note: "wrote back Friday" })).ok).toBe(true);
    expect(calls[0]).toEqual({ method: "POST", path: "/api/appointments/a1/confirm", body: { revision: 4, note: "By text: wrote back Friday" } });
    await W.confirmVisit(f, owner, { id: "a1", revision: 5 }, { how: "In person" });
    expect(calls[1]!.body).toEqual({ revision: 5, note: "In person" });
    expect(await W.confirmVisit(f, owner, { id: "a1", revision: 5 }, { how: "" })).toMatchObject({ ok: false });
    expect(await W.confirmVisit(f, owner, { id: "a1" }, { how: "By text" })).toMatchObject({ ok: false });
    expect(calls).toHaveLength(2);
  });

  it("marks arrived with no time of its own", async () => {
    const { f, calls } = fake({ status: 201, body: { changed: true } });
    await W.markArrived(f, owner, { id: "a1", revision: 2 });
    expect(calls[0]).toEqual({ method: "POST", path: "/api/appointments/a1/arrived", body: {} });
    expect(JSON.stringify(calls[0]!.body)).not.toMatch(/arrived_at|arrivedAt|at"|revision/);
  });

  it("cancels with a reason and reschedules with the new time, each on the revision read", async () => {
    const { f, calls } = fake({ body: {} });
    expect(await W.cancelVisit(f, owner, { id: "a1", revision: 2 }, "  ")).toMatchObject({ ok: false });
    await W.cancelVisit(f, owner, { id: "a1", revision: 2 }, " they moved ");
    await W.rescheduleVisit(f, owner, { id: "a1", revision: 2 }, { startsAt: "2026-12-14T15:00:00Z" });
    expect(calls).toEqual([
      { method: "POST", path: "/api/appointments/a1/cancel", body: { revision: 2, reason: "they moved" } },
      { method: "POST", path: "/api/appointments/a1/reschedule", body: { revision: 2, startsAt: "2026-12-14T15:00:00.000Z" } },
    ]);
  });
});

describe("a visit that arrived or was cancelled asks to be acknowledged, and is then sent again (Carson, 2026-12-16)", () => {
  const WARN = { fingerprint: "fp-1", key: "appointment.change_after_arrival", text: "This visit was marked arrived, so it happened.", values: {}, acknowledged: null };
  const asked = { status: 409, body: { error: "acknowledge_required", message: WARN.text, warnings: [WARN] } };
  it("carries the warnings of a 409 acknowledge_required to the page for Cancel, Move and Mark arrived", async () => {
    for (const run of [
      (f: typeof fetch) => W.cancelVisit(f, owner, { id: "a1", revision: 2 }, "weather"),
      (f: typeof fetch) => W.rescheduleVisit(f, owner, { id: "a1", revision: 2 }, { startsAt: "2026-12-14T15:00:00Z" }),
      (f: typeof fetch) => W.markArrived(f, owner, { id: "a1", revision: 2 }),
    ]) {
      const r = await run(fake(asked).f);
      expect(r).toMatchObject({ ok: false, status: 409, code: "acknowledge_required", warnings: [{ fingerprint: "fp-1" }] });
      expect(W.isStale(r)).toBe(false);
    }
  });
  it("sends the same request again with the fingerprints", async () => {
    const { f, calls } = fake({ body: {} });
    await W.cancelVisit(f, owner, { id: "a1", revision: 2 }, "weather", ["fp-1"]);
    await W.rescheduleVisit(f, owner, { id: "a1", revision: 2 }, { startsAt: "2026-12-14T15:00:00Z" }, ["fp-1"]);
    await W.markArrived(f, owner, { id: "a1" }, ["fp-2"]);
    expect(calls).toEqual([
      { method: "POST", path: "/api/appointments/a1/cancel", body: { revision: 2, reason: "weather", acknowledge: ["fp-1"] } },
      { method: "POST", path: "/api/appointments/a1/reschedule", body: { revision: 2, startsAt: "2026-12-14T15:00:00.000Z", acknowledge: ["fp-1"] } },
      { method: "POST", path: "/api/appointments/a1/arrived", body: { acknowledge: ["fp-2"] } },
    ]);
  });
  it("the visit sheet answers `warnings` (not a refusal), then succeeds with the acknowledgement", async () => {
    const h = { id: JOB, appointments: [{ id: "a1", starts_at: "2026-12-10T17:00:00.000Z", ends_at: null, state: "confirmed", rescheduled_from: null, cancel_reason: null, revision: 2, arrived_at: "2026-12-10T17:05:00.000Z" }] } as unknown as LeadHead;
    const sheet = { ...NO_VISIT, mode: "cancel" as const, F: { when: "", reason: "weather" } };
    const first = fake(asked);
    expect(await saveVisit(sheet, h, first.f, owner, "America/Chicago")).toEqual({ kind: "warnings", warnings: [WARN] });
    const done = fake({ body: {} });
    expect(await saveVisit(sheet, h, done.f, owner, "America/Chicago", ["fp-1"])).toMatchObject({ kind: "ok" });
    expect(done.calls[0]!.body).toEqual({ revision: 2, reason: "weather", acknowledge: ["fp-1"] });
  });
});

describe("consent, language, restore and the roof history", () => {
  it("records one channel as a true or false answer on the point's revision, never unknown", async () => {
    const { f, calls } = fake({ body: {} });
    await W.recordConsent(f, owner, { id: "p1", kind: "phone", revision: 3 }, "text", true);
    await W.recordConsent(f, owner, { id: "p2", kind: "email", revision: 1 }, "email", false);
    expect(calls).toEqual([
      { method: "POST", path: "/api/contact-points/p1/consent", body: { consentText: true, revision: 3 } },
      { method: "POST", path: "/api/contact-points/p2/consent", body: { consentEmail: false, revision: 1 } },
    ]);
    expect(await W.recordConsent(f, owner, { id: "p1", kind: "phone", revision: 3 }, "call", "unknown")).toMatchObject({ ok: false });
    expect(await W.recordConsent(f, owner, { id: "p1", kind: "phone", revision: 3 }, "email", true)).toMatchObject({ ok: false });
    expect(await W.recordConsent(f, owner, { id: "p2", kind: "email", revision: 1 }, "call", true)).toMatchObject({ ok: false });
    expect(await W.recordConsent(f, seller, { id: "p1", kind: "phone", revision: 3 }, "call", true)).toMatchObject({ ok: false });
    expect(calls).toHaveLength(2);
  });

  it("changes the sales language with a note on the job's revision", async () => {
    const { f, calls } = fake({ status: 201, body: {} });
    expect(await W.setSalesLanguage(f, owner, { id: JOB, revision: 6 }, "es", " ")).toMatchObject({ ok: false });
    await W.setSalesLanguage(f, owner, { id: JOB, revision: 6 }, "es", "she asked for Spanish");
    expect(calls).toEqual([{ method: "POST", path: `/api/projects/${JOB}/sales-language`, body: { salesLanguage: "es", note: "she asked for Spanish", revision: 6 } }]);
    expect(await W.setSalesLanguage(f, { may: { ...ALL, language: false }, viewing: false, role: "estimator" }, { id: JOB, revision: 6 }, "es", "n")).toMatchObject({ ok: false });
    expect(calls).toHaveLength(1);
  });

  it("restores a retired lead with a reason and its revision", async () => {
    const { f, calls } = fake({ body: {} });
    expect(await W.restoreJob(f, owner, { id: JOB, revision: 2 }, "")).toMatchObject({ ok: false });
    await W.restoreJob(f, owner, { id: JOB, revision: 2 }, " they called back ");
    expect(calls).toEqual([{ method: "POST", path: `/api/projects/${JOB}/restore`, body: { reason: "they called back", revision: 2 } }]);
  });

  it("adds a roof history entry and a source, and chooses one with a reason on the entry's revision", async () => {
    const { f, calls } = fake({ status: 201, body: { id: "e1" } });
    await W.addHistoryEntry(f, owner, "prop1", { year: "2011", work: " Full replacement ", source: { kind: "Customer said", givenBy: "the owner, on the phone", claim: "" } });
    await W.addHistorySource(f, owner, "e1", { kind: "Permit record", givenBy: "City", evidence: "permit page" });
    await W.chooseHistorySource(f, owner, { id: "e1", revision: 2 }, "s2", "the permit is dated");
    expect(calls).toEqual([
      { method: "POST", path: "/api/properties/prop1/history", body: { year: "2011", work: "Full replacement", source: { kind: "Customer said", givenBy: "the owner, on the phone" } } },
      { method: "POST", path: "/api/history/e1/sources", body: { kind: "Permit record", givenBy: "City", evidence: "permit page" } },
      { method: "POST", path: "/api/history/e1/select", body: { sourceId: "s2", reason: "the permit is dated", revision: 2 } },
    ]);
    expect(await W.addHistoryEntry(f, owner, "prop1", { year: "11", work: "w", source: { kind: "k", givenBy: "g" } })).toMatchObject({ ok: false });
    expect(await W.chooseHistorySource(f, { may: { ...ALL, historyConfirm: false }, viewing: false, role: "project_manager" }, { id: "e1", revision: 2 }, "s2", "r")).toMatchObject({ ok: false });
    expect(calls).toHaveLength(3);
  });
});

describe("what an answer means", () => {
  it("reads only a stale_revision 409 as the stale alert; a cancelled visit is a refusal", async () => {
    const stale = await W.confirmVisit(fake(STALE).f, owner, { id: "a", revision: 1 }, { how: "By text" });
    expect(W.isStale(stale)).toBe(true);
    expect(stale).toMatchObject({ details: { changedBy: "Mara Quill" } });
    const cancelled = await W.markArrived(fake({ status: 409, body: { error: "cancelled", message: "A cancelled visit has no arrived time." } }).f, owner, { id: "a" });
    expect(W.isStale(cancelled)).toBe(false);
    expect(cancelled).toMatchObject({ ok: false, code: "cancelled" });
  });

  it("says nothing was saved when there is no connection", async () => {
    expect(await W.logCall(fake("offline").f, owner, JOB, { outcome: "answered" })).toMatchObject({ ok: false, code: "offline", message: "Nothing was saved. There is no connection." });
  });

  it("names who changed it and when, in the person's zone", () => {
    expect(staleText({ changedBy: "Mara Quill", changedAt: "2026-12-10T17:30:00.000Z" }, "America/Chicago")).toBe("This changed since you opened it. Mara Quill edited it at 11:30 am.");
    expect(staleText({ changedBy: null, changedAt: null }, "America/Chicago")).toBe("This changed since you opened it.");
    expect(staleText(null, "America/Chicago")).toBe("");
  });
});

// ---------- the sheets ----------
const head = (over: Partial<LeadHead> = {}): LeadHead => ({
  id: JOB, jobNumber: "P-1001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls",
  sales_language: "en", leadFrom: "company", soldBy: "u-seller", soldByName: "Mara Quill", may: ALL, mayText: true,
  contacts: [{ id: "c1", name: "Pell Quarnberg", role: null, is_primary: true, points: [{ id: "p1", kind: "phone", value: "605-555-0100", call: true, text: false, email: false, mayText: false, consentRecordedAt: "2026-12-01T17:00:00.000Z", revision: 4 }] }],
  appointments: [{ id: "a1", starts_at: "2026-12-12T17:00:00.000Z", ends_at: null, state: "proposed", rescheduled_from: null, cancel_reason: null, revision: 2 }],
  ...over,
});
const open = (pop: NonNullable<Sheet["pop"]>, F: Sheet["F"]): Sheet => ({ ...NO_SHEET, pop, F });

describe("the sheets", () => {
  it("confirms the visit only with how they confirmed, and sends the visit's own revision", async () => {
    const h = head();
    const { f, calls } = fake({ body: {} });
    expect(await saveSheet(open("PG-CONF", confFields()), h, f, owner, "America/Chicago")).toMatchObject({ kind: "errors", E: { how: "Choose how they confirmed." } });
    expect(calls).toEqual([]);
    const r = await saveSheet(open("PG-CONF", { ...confFields(), how: "By phone", note: "called back" }), h, f, owner, "America/Chicago");
    expect(r).toMatchObject({ kind: "ok" });
    expect(calls[0]).toEqual({ method: "POST", path: "/api/appointments/a1/confirm", body: { revision: 2, note: "By phone: called back" } });
  });

  it("records consent as yes or no, and opens on what is recorded", async () => {
    const h = head();
    expect(consFields(h, "call").val).toBe("yes");
    expect(consFields(h, "text").val).toBe("no");
    expect(consFields(head({ contacts: [{ id: "c", name: "x", role: null, is_primary: true, points: [{ id: "p", kind: "phone", value: "1", call: false, text: false, email: false, mayText: false, consentRecordedAt: null, revision: 1 }] }] }), "call").val).toBe("");
    const { f, calls } = fake({ body: {} });
    expect(await saveSheet(open("PG-CONS", { ...consFields(h, "text"), val: "" }), h, f, owner, "America/Chicago")).toMatchObject({ kind: "errors" });
    expect(calls).toEqual([]);
    await saveSheet(open("PG-CONS", { ...consFields(h, "text"), val: "yes" }), h, f, owner, "America/Chicago");
    expect(calls[0]).toEqual({ method: "POST", path: "/api/contact-points/p1/consent", body: { consentText: true, revision: 4 } });
  });

  it("changes Lead from and the language only to the other value, with a reason or note", async () => {
    const h = head();
    const { f, calls } = fake({ status: 201, body: {} });
    expect(await saveSheet(open("PG-LF", { ...leadFromFields(), val: "company", note: "x" }), h, f, owner, "America/Chicago")).toMatchObject({ kind: "errors", E: { val: "Choose the other value to make a change." } });
    expect(await saveSheet(open("PG-LF", { ...leadFromFields(), val: "found" }), h, f, owner, "America/Chicago")).toMatchObject({ kind: "errors", E: { note: "Enter the reason." } });
    expect(await saveSheet(open("PG-LANG", { ...languageFields(), val: "en", note: "x" }), h, f, owner, "America/Chicago")).toMatchObject({ kind: "errors" });
    expect(calls).toEqual([]);
    await saveSheet(open("PG-LF", { ...leadFromFields(), val: "found", note: "Mara found it" }), h, f, owner, "America/Chicago");
    await saveSheet(open("PG-LANG", { ...languageFields(), val: "es", note: "asked in Spanish" }), h, f, owner, "America/Chicago");
    expect(calls).toEqual([
      { method: "POST", path: `/api/projects/${JOB}/lead-type`, body: { leadType: "found", reason: "Mara found it" } },
      { method: "POST", path: `/api/projects/${JOB}/sales-language`, body: { salesLanguage: "es", note: "asked in Spanish", revision: 3 } },
    ]);
  });

  it("a save by Sales for Lead from sends nothing and is refused", async () => {
    const { f, calls } = fake();
    const r = await saveSheet(open("PG-LF", { ...leadFromFields(), val: "found", note: "n" }), head(), f, seller, "America/Chicago");
    expect(r).toMatchObject({ kind: "refused" });
    expect(calls).toEqual([]);
  });

  it("turns a stale 409 into the stale alert with who and when, and reload puts the fields back", async () => {
    const { f } = fake(STALE);
    const r = await saveSheet(open("PG-CONF", { ...confFields(), how: "By text" }), head(), f, owner, "America/Chicago");
    expect(r).toEqual({ kind: "stale", stale: { changedBy: "Mara Quill", changedAt: "2026-12-10T17:30:00.000Z" } });
    expect(refillFields("PG-CONF", head(), { how: "By text", note: "x" })).toEqual(confFields());
    expect(refillFields("PG-CONS", head(), { ...consFields(head(), "call"), val: "no" }).val).toBe("yes");
  });

  it("finds the visit the card draws, and none when every visit is cancelled", () => {
    expect(currentVisit(head())?.id).toBe("a1");
    expect(currentVisit(head({ appointments: [{ id: "x", starts_at: "2026-12-12T17:00:00.000Z", ends_at: null, state: "cancelled", rescheduled_from: null, cancel_reason: "r" }] }))).toBeNull();
  });

  it("draws every key the board's sheets read, and the drawn sheet names no sample person", () => {
    const base = leadBag({ jobId: JOB, role: "owner_admin", data: { head: head(), step: { id: "leads", label: "Leads" } }, now: new Date("2026-12-10T18:00:00Z"), offline: false, ui: NO_UI, act: NO_ACTIONS });
    for (const [pop, F] of [["PG-CONF", { ...confFields(), how: "By text" }], ["PG-CONS", consFields(head(), "call")], ["PG-LF", { ...leadFromFields(), val: "found" }], ["PG-LANG", languageFields()]] as const) {
      const sh = sheetBag({ s: open(pop, F), head: head(), offline: false, zone: "America/Chicago", setField: () => {}, close: () => {}, save: () => {}, reload: () => {}, keep: () => {} });
      const v = { ...base, ...sh, shp: sh.shp };
      const text = renderToStaticMarkup(createElement(Fragment, null, PageAfter(v))).replace(/<[^>]*>/g, " ");
      expect(text).toContain(pop === "PG-CONF" ? "Confirm the visit" : pop === "PG-CONS" ? "May call" : pop === "PG-LF" ? "Lead from" : "Sales language");
      expect(Page(v)).toBeTruthy();
    }
    expect(sheetBag({ s: NO_SHEET, head: head(), offline: false, zone: "America/Chicago", setField: () => {}, close: () => {}, save: () => {}, reload: () => {}, keep: () => {} })).toEqual({});
  });
});

describe("the page's words", () => {
  it("has every fixed sentence the writes, sheets and page add in both word files, with the same markers", () => {
    const E = en as Record<string, string>;
    const S = es as Record<string, string>;
    const norm = (x: string) => x.replace(/\{(\d)#\}/g, "{$1}");
    const known = new Set(Object.values(E).map(norm));
    const bad: string[] = [];
    let n = 0;
    for (const file of ["writes.ts", "sheets.ts", "Lead.tsx"]) {
      const src = read(`app/pages/project/lead/${file}`);
      for (const m of src.matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) {
        const w = JSON.parse(`"${m[1]}"`) as string;
        n += 1;
        const k = wordKey(w);
        if ((E[k] === undefined || norm(E[k]!) !== norm(w)) && !known.has(norm(w))) bad.push(`en: ${w}`);
        else if (E[k] !== undefined && norm(E[k]!) === norm(w) && !S[k]) bad.push(`es: ${w}`);
      }
      expect([...src.matchAll(/\bt[p]?\(\s*([^"\s])/g)].map((m) => m[0]).filter((x) => !x.startsWith("t(e") && !x.startsWith("tp(e")), file).toEqual([]);
    }
    expect(n).toBeGreaterThan(40);
    expect(bad).toEqual([]);
  });
});

// A refusal on the visit, language, consent and Lead from sheets: the generated sheets have no message line (pgMsg is drawn only on the roof history sheet), so the page says it aside in the shell toast.
describe("a refusal the sheet cannot draw", () => {
  const FIELDS: Record<"PG-CONF" | "PG-CONS" | "PG-LF" | "PG-LANG", Sheet["F"]> = {
    "PG-CONF": { ...confFields(), how: "By text" }, "PG-CONS": { ...consFields(head(), "call"), val: "no" },
    "PG-LF": { ...leadFromFields(), val: "found", note: "Mara found it" }, "PG-LANG": { ...languageFields(), val: "es", note: "asked in Spanish" },
  };
  const ANSWERS = [
    { status: 401, body: { error: "unauthorized", message: "Sign in first." } },
    { status: 403, body: { error: "forbidden", message: "You cannot do this." } },
    { status: 409, body: { error: "conflict", message: "That job is already closed." } },
    { status: 400, body: { error: "invalid", message: "Check the note." } },
  ];
  for (const pop of ["PG-CONF", "PG-CONS", "PG-LF", "PG-LANG"] as const) {
    for (const a of ANSWERS) {
      it(`${pop}: a ${a.status} reaches the person outside the sheet, with the server's sentence`, async () => {
        const { f } = fake(a);
        const r = await saveSheet(open(pop, FIELDS[pop]), head(), f, owner, "America/Chicago");
        expect(r).toMatchObject({ kind: "refused", message: a.body.message });
        expect(refusalAside(pop, r)).toBe(a.body.message);
      });
    }
  }
  it("says nothing for an outcome that is not a refusal, or has no sentence", () => {
    expect(refusalAside("PG-LANG", { kind: "ok", done: "x" })).toBe("");
    expect(refusalAside("PG-LANG", { kind: "refused", message: "" })).toBe("");
    expect(refusalAside(null, { kind: "refused", message: "x" })).toBe("");
  });
  it("the generated markup draws pgMsg on none of the four sheets this page opens", () => {
    const html = (pop: "PG-CONF" | "PG-CONS" | "PG-LF" | "PG-LANG") => {
      const h = head();
      const s: Sheet = { ...open(pop, FIELDS[pop]), msg: "REFUSED-SENTENCE" };
      const base = leadBag({ jobId: JOB, role: "owner_admin", data: { head: h, step: { id: "leads", label: "Leads" } }, now: new Date("2026-12-10T18:00:00Z"), offline: false, ui: NO_UI, act: NO_ACTIONS });
      const sh = sheetBag({ s, head: h, offline: false, zone: "America/Chicago", setField: () => {}, close: () => {}, save: () => {}, reload: () => {}, keep: () => {} });
      const v = { ...base, ...sh, shp: sh.shp };
      return renderToStaticMarkup(createElement(Fragment, null, PageAfter(v as never)));
    };
    for (const pop of ["PG-CONF", "PG-CONS", "PG-LF", "PG-LANG"] as const) expect(html(pop)).not.toContain("REFUSED-SENTENCE");
  });
});
