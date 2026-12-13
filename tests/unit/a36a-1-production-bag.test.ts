import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { centsText, factText, NO_ACTIONS, productionBag, type ProductionInput } from "../../app/pages/project/production/bag";
import { type DecisionView, type EntryView, type FactView, LOADING, type PageData, type ReadinessBody, type WorkOrderView } from "../../app/pages/project/production/data";
import { wordKey } from "../../app/pages/project/production/words";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Production";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
// @ts-expect-error: plain JavaScript module without type declarations
import { sampleSentinels } from "../../scripts/words-check.mjs";

// A36a-1 screen, part 1: the Production page's bag. The keys come from the generated page itself (PageBody, PageAfter and the project frame it draws first), so a key the page adds
// is caught here. Synthetic data only: nothing below is a design sample or a real job.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const page = read("app/ui/generated/_pages/Project-Production.tsx");
const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
const PAGE_KEYS = keysOf(page.slice(page.indexOf("export function PageBody(")));
const FRAME_KEYS = keysOf(read("app/ui/generated/_shell/ProjectFrame.tsx"));

const JOB = "11111111-1111-1111-1111-111111111111";
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const overview = { step: { id: "install", label: "Install", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Confirm the install date", on: "2026-12-20" } }, sections: [], funding: "cash", lien: { known: false, deadline: null, label: "unknown", basis: null } } as never;
const ACCESS = [{ area: "production", level: "full" }];
const LEVELS: Record<string, string> = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };
const AT = "2026-12-10T18:00:00.000Z";
const src = (line: string) => ({ table: line, id: "s-" + line, actorId: "u1", at: AT, versionId: "cv-2" });

/** The eight readiness lines as the read sends them to the Owner: the deposit carries its amounts in cents. */
function facts(over: Partial<Record<string, Partial<FactView>>> = {}): FactView[] {
  const base: FactView[] = [
    { line: "agreement", status: "ready", code: "ok", source: src("agreement"), nextAction: null },
    { line: "pre_start_payment", status: "not_ready", code: "deposit_not_paid", source: src("payment_event"), nextAction: { who: "owner_admin", action: "Record the deposit payment" }, detail: { requiredCents: "250000", paidCents: "0" } },
    { line: "materials", status: "ready", code: "ok", source: src("material_order"), nextAction: null },
    { line: "permits_holds", status: "unknown", code: "permit_unknown", source: src("permit"), nextAction: { who: "estimator", action: "Find out whether a permit is required" } },
    { line: "crew", status: "not_ready", code: "work_order_not_accepted", source: src("work_order_version"), nextAction: { who: "crew", action: "Accept the work order" } },
    { line: "crew_documents", status: "ready", code: "ok", source: src("crew_document"), nextAction: null },
    { line: "schedule", status: "not_ready", code: "schedule_tentative", source: src("schedule_entry"), nextAction: { who: "owner_admin", action: "Confirm the install date with the customer" } },
    { line: "site_weather_safety", status: "not_ready", code: "site_review_missing", source: null, nextAction: { who: "owner_admin", action: "Record the site review" } },
  ];
  return base.map((f) => ({ ...f, ...(over[f.line] ?? {}) }));
}
const readiness = (over: Partial<ReadinessBody> = {}, fo: Partial<Record<string, Partial<FactView>>> = {}): ReadinessBody => ({
  facts: facts(fo), allowed: { ok: false, blockers: [{ line: "pre_start_payment", code: "deposit_not_paid", status: "not_ready" }, { line: "permits_holds", code: "permit_unknown", status: "unknown" }] }, factsSha256: "ab".repeat(32),
  current: { agreementId: "a1", contractVersionId: "cv-2", workOrderVersionId: "w2", scheduleEntryId: "e2" }, signoffs: [], changedSinceSignoff: [], ...over,
});
/** What the read sends a role without the amount: the same lines, no `detail`. */
const noAmount = (r: ReadinessBody): ReadinessBody => ({ ...r, facts: r.facts.map(({ detail: _d, ...f }) => f) });
const ALL_READY = readiness({ allowed: { ok: true } }, Object.fromEntries(facts().map((f) => [f.line, { status: "ready" as const, code: "ok", nextAction: null }])));

const entry = (over: Partial<EntryView>): EntryView => ({ id: "e1", kind: "install", startsOn: "2026-12-14", endsOn: "2026-12-15", status: "tentative", crewMemberId: "cm1", supersedesId: null, rescheduleReason: null, moveGroup: null, confirmationNote: null, confirmationDocumentId: null, createdBy: "u1", createdAt: AT, isHead: true, crewMemberName: "Pat Crew", createdByName: "Wren Tester", ...over });
const SCHEDULE = { entries: [
  entry({ id: "e2", startsOn: "2026-12-16", endsOn: "2026-12-17", supersedesId: "e1", rescheduleReason: "weather" }),
  entry({ id: "d1", kind: "delivery", startsOn: "2026-12-13", endsOn: "2026-12-13", crewMemberId: null, crewMemberName: null }),
  entry({ id: "e1", isHead: false }),
], heads: { install: "e2", delivery: "d1" } };
const decision = (over: Partial<DecisionView>): DecisionView => ({ id: "x1", workOrderVersionId: "w2", crewMemberId: "cm1", decision: "rejected", typedName: "Pat Crew", reason: "Schedule clash", reasonHidden: false, onBehalf: false, createdAt: AT, crewMemberName: "Pat Crew", createdBy: "u2", createdByName: "Wren Tester", ...over });
const wo = (over: Partial<WorkOrderView>): WorkOrderView => ({
  id: "w2", number: 2, content: { number: 2, contractVersionNumber: 2, property: "700 Dash Test Ave", sections: [{ name: "Main roof", system: "Synthetic shingle", squares: "25.00" }], materials: [{ line: "Starter strip", sku: null, unit: "bundle", quantity: "6" }], dates: { startsOn: "2026-12-16", endsOn: "2026-12-17" }, notes: ["Gate code at the side door"] },
  createdAt: AT, createdBy: "u1", createdByName: "Wren Tester", contractVersionId: "cv-2", isHead: true, decisions: [], ...over,
});
const WORK_ORDERS = { headId: "w2", workOrders: [wo({ decisions: [decision({})] }), wo({ id: "w1", number: 1, isHead: false, contractVersionId: "cv-1", content: { ...wo({}).content, number: 1, contractVersionNumber: 1 }, decisions: [decision({ id: "x0", workOrderVersionId: "w1", decision: "accepted", reason: null })] })] };
const WORK_DAYS = { proposals: [
  { id: "p1", day: "2026-12-11", note: "Tear-off", status: "open" as const, proposedBy: "u3", proposedAt: AT, decidedAt: null, reason: null, workDayId: null, revision: 1 },
  { id: "p0", day: "2026-12-09", note: null, status: "accepted" as const, proposedBy: "u3", proposedAt: AT, decidedAt: AT, reason: null, workDayId: "wd1", revision: 2 },
] };
const CREW = { assigned: [{ userId: "c1", name: "Pat Crew", assignedAt: AT }], available: [] };

const data = (extra: Partial<PageData> = {}): PageData => ({ ...LOADING, head, overview, levels: LEVELS, access: ACCESS, readiness: readiness(), schedule: SCHEDULE, workOrders: WORK_ORDERS, workDays: WORK_DAYS, crew: CREW, assignedToMe: null, readAt: new Date("2026-12-12T17:40:00Z"), ...extra });
const live = (role: string, extra: Partial<PageData> = {}, more: Partial<ProductionInput> = {}) =>
  productionBag({ jobId: JOB, role: role as never, data: data(extra), now: null, online: true, act: NO_ACTIONS, ...more });
const ROLES = ["owner_admin", "project_manager", "estimator", "general_contractor"];
const textOf = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "function" ? undefined : x));
const rowsOf = (v: Record<string, unknown>, k: string) => v[k] as Array<Record<string, unknown>>;

describe("the page's keys", () => {
  it("sets every key the generated page and its frame read, in every state and for every role", () => {
    expect(PAGE_KEYS.length).toBeGreaterThan(250);
    const states: Array<[string, (role: string) => Record<string, unknown>]> = [
      ["loading", (r) => productionBag({ jobId: JOB, role: r as never, data: LOADING, now: null, online: true, act: NO_ACTIONS })],
      ["cards loading", (r) => live(r, { readiness: "loading", schedule: "loading", workOrders: "loading", workDays: "loading", crew: "loading" })],
      ["unavailable", (r) => live(r, { readiness: "unavailable", schedule: "unavailable", workOrders: "unavailable", workDays: "unavailable", crew: "unavailable" })],
      ["not read", (r) => live(r, { readiness: "denied", schedule: "denied", workOrders: "denied", workDays: "denied", crew: "denied" })],
      ["loaded", (r) => live(r)],
      ["signed", (r) => live(r, { readiness: readiness({ signoffs: [{ id: "s1", signedBy: "u1", name: "Wren Tester", signedAt: AT, contractVersionId: "cv-2", contractVersionNumber: 2, workOrderVersionId: "w2", workOrderNumber: 2, scheduleEntryId: "e2" }] }) })],
      ["no work order", (r) => live(r, { workOrders: { headId: null, workOrders: [] }, schedule: { entries: [], heads: { install: null, delivery: null } }, crew: { assigned: [], available: [] } })],
      ["offline", (r) => live(r, {}, { online: false })],
      ["head denied", (r) => live(r, { head: "denied" })],
      ["head missing", (r) => live(r, { head: "missing" })],
    ];
    const missing: string[] = [];
    for (const [name, make] of states) for (const r of ROLES) {
      const v = make(r);
      for (const k of [...PAGE_KEYS, ...FRAME_KEYS]) if (!(k in v) && !k.startsWith("$")) missing.push(`${name}/${r}: ${k}`);
    }
    expect([...new Set(missing)]).toEqual([]);
  });

  it("gives each list row every key the page reads from it", () => {
    const v = live("owner_admin", { readiness: readiness({ changedSinceSignoff: [{ line: "crew", code: "x", who: "owner_admin", action: "a", changedBy: "u1", changedAt: AT, changedByName: "Wren Tester" }] }) });
    const lists: Record<string, string[]> = {};
    for (const m of page.matchAll(/\(v\.(pg[A-Za-z]+)\)\.map\(\(\$(\w+): Bag[\s\S]*?<\/Fragment>\) : null\}/g)) {
      lists[m[1]!] = [...new Set([...m[0].matchAll(new RegExp(`\\$${m[2]}\\?\\.([A-Za-z]+)`, "g"))].map((x) => x[1]!))];
    }
    for (const list of ["pgLines", "pgEnts", "pgWoScope", "pgWoOld", "pgWdDays"]) {
      const rows = rowsOf(v, list);
      expect(rows.length, list).toBeGreaterThan(0);
      for (const k of lists[list] ?? []) expect(k in rows[0]!, `${list}.${k}`).toBe(true);
      expect((lists[list] ?? []).length, list).toBeGreaterThan(0);
    }
    const signed = live("owner_admin", { readiness: readiness({ signoffs: [{ id: "s1", signedBy: "u1", name: "Wren Tester", signedAt: AT, contractVersionId: "cv-2", contractVersionNumber: 2, workOrderVersionId: "w2", workOrderNumber: 2, scheduleEntryId: "e2" }] }) });
    expect(rowsOf(signed, "pgHist").length).toBe(1);
    expect(lists.pgHist ?? []).toContain("t");
    expect("t" in rowsOf(signed, "pgHist")[0]!).toBe(true);
  });

  it("draws the whole page and its sheets to markup for every role without the design's sample", () => {
    const sentinels = sampleSentinels(read("fixtures/canvas/registry.ts")) as string[];
    for (const r of ROLES) {
      const v = live(r, r === "general_contractor" ? { assignedToMe: true, generalContractors: 2 } : {});
      const html = renderToStaticMarkup(Page(v) as never) + renderToStaticMarkup(PageAfter(v) as never);
      expect(html.length).toBeGreaterThan(4000);
      expect(sentinels.filter((s) => html.includes(s) || textOf(v).includes(s)), r).toEqual([]);
      for (const s of ["As of 10:12", "Carson", "Jaran", "Thu Nov 12", "Mon Nov 16", "7:00 am to 5:00 pm", "P-1036", "Lee Novak", "(605) 555", "3310 S Juniper", "edited it at"]) expect(html, `${r}: ${s}`).not.toContain(s);
    }
  });
});

describe("the readiness card", () => {
  it("prints the pre-start line exactly as the read returns it: the amounts for a role the read gave them to, the word for the others", () => {
    const owner = live("owner_admin");
    expect(rowsOf(owner, "pgLines")[1]!.fact).toBe("deposit not paid yet · $0.00 of $2,500.00");
    for (const r of ["project_manager", "estimator", "general_contractor"]) {
      const v = live(r, { readiness: noAmount(readiness()) });
      expect(rowsOf(v, "pgLines")[1]!.fact, r).toBe("Not paid");
      expect(textOf(v), r).not.toContain("2,500");
    }
    // Paid, and unknown: the word, with the constant that names the missing setting; never a figure the read did not carry.
    expect(rowsOf(live("project_manager", { readiness: noAmount(readiness({}, { pre_start_payment: { status: "ready", code: "ok", nextAction: null } })) }), "pgLines")[1]!.fact).toBe("Paid");
    const unk = factText({ line: "pre_start_payment", status: "unknown", code: "payment_unknown", constantId: "MNY-7", source: null, nextAction: null });
    expect(unk).toBe("unknown: the installment amounts are not set (MNY-7)");
    expect(unk).not.toMatch(/\$\d/);
  });

  it("writes cents as text, never through a float", () => {
    expect(centsText("250000")).toBe("$2,500.00");
    expect(centsText("5")).toBe("$0.05");
    expect(centsText("0")).toBe("$0.00");
    expect(centsText("12345678901234567890")).toBe("$123,456,789,012,345,678.90");
    expect(centsText("not a number")).toBe("unknown");
  });

  it("counts the lines that are not ready, names each line by the server's word, and holds Sign off back with the count", () => {
    const v = live("owner_admin");
    expect(v.pgReady).toBe(true);
    expect(rowsOf(v, "pgLines").map((l) => l.word)).toEqual(["Ready", "Not ready", "Ready", "Unknown", "Not ready", "Ready", "Not ready", "Not ready"]);
    expect(v.pgNotCount).toBe("5 of 8 not ready");
    expect(v.pgFind).toBe("Not ready to start: 5 of 8 lines.");
    expect(v.pgSignBtn).toBe(true);
    expect(v.pgSignOff).toBe(true);
    expect(v.pgSignWhy).toBe("2 lines are not ready.");
    expect(v.pgHistNone).toBe(true);
    const ready = live("owner_admin", { readiness: ALL_READY });
    expect(ready.pgSignOff).toBe(false);
    expect(ready.pgFind).toBe("All 8 lines are Ready. The sign-off is next.");
    expect(ready.pgSignWhy).toBe("");
  });

  it("offers sign-off to the Owner, an Admin, the Project manager and an assigned General contractor, and says who signs to the others", () => {
    expect(live("owner_admin").pgSignBtn).toBe(true);
    expect(live("project_manager").pgSignBtn).toBe(true);
    expect(live("general_contractor", { assignedToMe: true, generalContractors: 2 }).pgSignBtn).toBe(true);
    for (const v of [live("estimator"), live("general_contractor", { assignedToMe: false, generalContractors: 2 }), live("general_contractor")]) {
      expect(v.pgSignBtn).toBe(false);
      expect(v.pgSignNone).toBe(true);
    }
    expect(live("owner_admin", {}, { online: false }).pgSignWhy).toBe("Signing off needs a connection.");
  });

  it("shows a sign-off, and a line that changed since it", () => {
    const so = { id: "s1", signedBy: "u1", name: "Wren Tester", signedAt: AT, contractVersionId: "cv-2", contractVersionNumber: 2, workOrderVersionId: "w2", workOrderNumber: 2, scheduleEntryId: "e2" };
    const signed = live("owner_admin", { readiness: { ...ALL_READY, signoffs: [so] } });
    expect(signed.pgFind).toBe("Ready to start. Signed by Wren Tester, Dec 10, 2026.");
    expect(signed.pgSignBtn).toBe(false);
    expect(signed.pgSignNone).toBe(false);
    expect(signed.pgDoneLine).toBe("Signed off. A change to any line asks for a new sign-off.");
    expect(rowsOf(signed, "pgHist")[0]!.t).toBe("Signed by Wren Tester, Dec 10, 2026 · contract v2 · work order v2");
    const moved = live("owner_admin", { readiness: { ...ALL_READY, signoffs: [so], changedSinceSignoff: [{ line: "schedule", code: "schedule_tentative", who: "owner_admin", action: "x", changedBy: "u1", changedAt: AT, changedByName: "Wren Tester" }] } });
    expect(moved.pgSignBtn).toBe(true);
    expect(moved.pgDoneLine).toBe("");
    expect(rowsOf(moved, "pgLines")[6]!.changed).toBe("Changed since sign-off by Wren Tester: install date confirmed, with how it was confirmed.");
  });

  it("says Not read, not an error, for a role the read refused; and the loading and unavailable states", () => {
    const denied = live("estimator", { readiness: "denied" });
    expect(denied.pgFirst).toBe(true);
    expect(denied.pgFirstText).toBe("Readiness is not read for your role.");
    expect(denied.pgReady).toBe(false);
    expect(denied.pgSignBtn).toBe(false);
    expect(denied.pgHistNone).toBe(false);
    expect(denied.shPageDenied).toBe(false);
    expect(live("owner_admin", { readiness: "loading" }).pgLoading).toBe(true);
    const un = live("owner_admin", { readiness: "unavailable" });
    expect(un.pgUnavail).toBe(true);
    expect(un.pgReady).toBe(false);
    expect(un.pgCountOn).toBe(false);
  });

  it("marks the offline time and says Español-ready words only", () => {
    const off = live("owner_admin", {}, { online: false });
    expect(off.pgAsOf).toBe(true);
    expect(String(off.pgAsOfText)).toMatch(/^Offline: shown as of \d{1,2}:\d{2} (am|pm)$/);
    expect(live("owner_admin").pgAsOf).toBe(false);
    expect(live("owner_admin").pgAsOfText).toBe("");
    expect(live("owner_admin").pgStaleLine).toBe("");
  });
});

describe("the schedule card", () => {
  it("lists the chain with the heads first, the move reason as a word and the crew member's name", () => {
    const v = live("owner_admin");
    const e = rowsOf(v, "pgEnts");
    expect(e.map((x) => `${x.kind}/${x.tag}`)).toEqual(["Install/Tentative", "Delivery/Tentative", "Install/Earlier version"]);
    expect(e[0]!.note).toBe("Moved because of the weather");
    expect(e[0]!.crew).toBe("Install crew: Pat Crew");
    expect(e[0]!.when).toBe("Dec 16, 2026 to Dec 17, 2026");
    expect(e[1]!.when).toBe("Dec 13, 2026");
    expect(e[1]!.crew).toBe("");
    expect(e[2]!.cls).toContain("is-old");
    // The Owner's per-entry controls sit on the heads only: the install is confirmed or moved, the delivery's date is Materials'.
    expect(e.map((x) => [x.acts, x.canConfirm, x.canMove, x.deliv])).toEqual([[true, true, true, false], [true, false, false, true], [false, false, false, false]]);
    const none = (r: string) => rowsOf(live(r), "pgEnts").every((x) => !x.acts && !x.canMove && !x.canConfirm && !x.deliv);
    expect([none("project_manager"), none("estimator")]).toEqual([true, true]);
  });

  it("shows a confirmed entry's note and who confirmed it, and a cancelled entry's reason", () => {
    const v = live("owner_admin", { schedule: { entries: [entry({ id: "e3", status: "confirmed", confirmationNote: "Confirmed by phone" }), entry({ id: "d9", kind: "delivery", status: "cancelled", rescheduleReason: "customer" })], heads: { install: "e3", delivery: "d9" } } });
    const e = rowsOf(v, "pgEnts");
    expect(e[0]!.note).toBe("Entry confirmed by Wren Tester, Dec 10, 2026 · “Confirmed by phone”");
    expect(e[1]!.note).toBe("Entry cancelled by Wren Tester, Dec 10, 2026 · Moved because of the customer");
  });

  it("draws Not read for a refused read and a control only for a role that writes", () => {
    const v = live("estimator", { schedule: "denied" });
    expect(rowsOf(v, "pgEnts")[0]!.when).toBe("Not read for your role: the schedule.");
    expect(v.pgEntAdd).toBe(false);
    // Add is for a kind with no entry yet: both heads exist in the base data, so a person who writes sees none until one kind is empty.
    expect(live("owner_admin").pgEntAdd).toBe(false);
    const noDelivery = { schedule: { entries: [entry({})], heads: { install: "e1", delivery: null } } };
    expect(live("owner_admin", noDelivery).pgEntAdd).toBe(true);
    expect(live("project_manager", noDelivery).pgEntAdd).toBe(false);
    expect(live("general_contractor", { ...noDelivery, assignedToMe: true, generalContractors: 2 }).pgEntAdd).toBe(true);
    expect(live("general_contractor", { ...noDelivery, assignedToMe: false, generalContractors: 2 }).pgEntAdd).toBe(false);
  });
});

describe("the write controls follow the person's stored access, not the role alone", () => {
  const noDelivery = { schedule: { entries: [entry({})], heads: { install: "e1", delivery: null } } };
  const gc = { assignedToMe: true, generalContractors: 2 };
  const writes = (v: Record<string, unknown>) => [v.pgEntAdd, v.pgWoPub, rowsOf(v, "pgEnts").some((r) => r.acts)];
  it("gives a General contractor whose Production is stored read no schedule or work order control", () => {
    const read = live("general_contractor", { ...gc, ...noDelivery, access: [{ area: "production", level: "read", partial: [] }] });
    expect(writes(read)).toEqual([false, false, false]);
    // Fail closed: access not read, or Production missing from it.
    expect(writes(live("general_contractor", { ...gc, ...noDelivery, access: null }))).toEqual([false, false, false]);
    expect(writes(live("general_contractor", { ...gc, ...noDelivery, access: [] }))).toEqual([false, false, false]);
  });
  it("gives the General contractor the controls under the default (Read with schedule.manage held) and under Full", () => {
    for (const access of [ACCESS, [{ area: "production", level: "read", partial: ["schedule.manage"] }]]) {
      expect(writes(live("general_contractor", { ...gc, ...noDelivery, access }))).toEqual([true, true, true]);
    }
  });
  it("leaves the Owner's controls to the role (the server gives the Owner Full), even before access is read", () => {
    expect(writes(live("owner_admin", { ...noDelivery, access: null }))).toEqual([true, true, true]);
  });
});

describe("the crew card and the work order", () => {
  it("shows the work order head with its version, the contract it was made from, its scope and the crew member's answer", () => {
    const v = live("owner_admin");
    expect(v.pgWoHead).toBe("Work order v2 · made from contract v2 · published Dec 10, 2026 by Wren Tester");
    expect(rowsOf(v, "pgWoScope").map((s) => s.t)).toEqual(["Main roof · Synthetic shingle · Area: 25.00 squares", "Starter strip · 6 bundle"]);
    expect(v.pgWoDates).toBe("Work dates: Dec 16, 2026 to Dec 17, 2026");
    expect(v.pgWoNotes).toBe("Gate code at the side door");
    expect(v.pgDecCls).toBe("pg-dec is-declined");
    expect(v.pgDecText).toBe("Pat Crew declined work order v2 on Dec 10, 2026: “Schedule clash”.");
    expect(rowsOf(v, "pgWoOld")[0]!.t).toBe("v1 · made from contract v1 · published Dec 10, 2026 · accepted by Pat Crew");
    expect(v.pgWoPublishLine).toBe("Publishing makes work order v3 and asks Pat Crew to answer again. Earlier versions stay as they were.");
    expect(v.pgDecGoText).toBe("Record a decision for Pat Crew…");
  });

  it("says the reason is not shown to a role the server held it back from, and never invents one", () => {
    const hidden = decision({ typedName: null, reason: null, reasonHidden: true });
    const v = live("project_manager", { workOrders: { headId: "w2", workOrders: [wo({ decisions: [hidden] })] } });
    expect(v.pgDecText).toBe("Pat Crew declined work order v2 on Dec 10, 2026: reason not shown to your role.");
    expect(textOf(v)).not.toContain("Schedule clash");
    const none = live("owner_admin", { workOrders: { headId: "w2", workOrders: [wo({ decisions: [decision({ reason: null, reasonHidden: false })] })] } });
    expect(none.pgDecText).toBe("Pat Crew declined work order v2 on Dec 10, 2026.");
  });

  it("says an accepted answer, one given on the crew member's behalf, and no answer yet", () => {
    const acc = live("owner_admin", { workOrders: { headId: "w2", workOrders: [wo({ decisions: [decision({ decision: "accepted", reason: null, onBehalf: true })] })] } });
    expect(acc.pgDecCls).toBe("pg-dec is-accepted");
    expect(acc.pgDecText).toBe("Pat Crew accepted work order v2 on Dec 10, 2026. Recorded for them by Wren Tester.");
    const none = live("owner_admin", { workOrders: { headId: "w2", workOrders: [wo({})] } });
    expect(none.pgDecCls).toBe("pg-dec is-none");
    expect(none.pgDecText).toBe("Pat Crew has not answered work order v2 yet.");
  });

  it("marks a head stale when its contract version is not the readiness read's current one, and only then", () => {
    expect(live("owner_admin").pgWoBanner).toBe("");
    const stale = live("owner_admin", { workOrders: { headId: "w2", workOrders: [wo({ contractVersionId: "cv-1" })] } });
    expect(stale.pgWoBanner).toBe("The contract changed since this work order was published. Publish a new work order.");
    // Readiness not read: the current contract is not known, so no claim.
    expect(live("estimator", { readiness: "denied", workOrders: { headId: "w2", workOrders: [wo({ contractVersionId: "cv-1" })] } }).pgWoBanner).toBe("");
    expect(live("owner_admin", { readiness: readiness({ current: { agreementId: null, contractVersionId: null, workOrderVersionId: null, scheduleEntryId: null } }), workOrders: { headId: "w2", workOrders: [wo({ contractVersionId: "cv-1" })] } }).pgWoBanner).toBe("");
  });

  it("says no work order, and Not read for a refused read", () => {
    expect(live("owner_admin", { workOrders: { headId: null, workOrders: [] } }).pgWoHead).toBe("No work order published yet.");
    expect(live("estimator", { workOrders: "denied" }).pgWoHead).toBe("Not read for your role: the work order.");
    expect(live("estimator", { workOrders: "denied" }).pgWoPub).toBe(false);
  });

  it("names the crew from the install entry and the crew assignment, and says Not read rather than Not assigned when neither is known", () => {
    const v = live("owner_admin");
    expect(v.pgCrewOn).toBe(true);
    expect(v.pgCrewLine).toBe("Pat Crew");
    expect(v.pgCrewDocs).toBe("the crew's documents are on file · Phone access: Pat Crew");
    const none = live("owner_admin", { schedule: { entries: [], heads: { install: null, delivery: null } }, crew: { assigned: [], available: [{ userId: "c2", name: "Sam Crew" }] } });
    expect(none.pgCrewOff).toBe(true);
    expect(none.pgCrewAssign).toBe(true);
    const unread = live("estimator", { schedule: { entries: [entry({ crewMemberId: null, crewMemberName: null })], heads: { install: "e1", delivery: null } }, crew: "denied" });
    expect(unread.pgCrewOff).toBe(false);
    expect(unread.pgCrewLine).toBe("Not read");
    expect(unread.pgCrewAssign).toBe(false);
  });
});

describe("the work days card", () => {
  it("lists the accepted days and the open proposal, and tells the Owner that accepting one is not on these pages yet (Payments cannot accept: no link)", () => {
    const v = live("owner_admin");
    expect(rowsOf(v, "pgWdDays").map((d) => d.t)).toEqual(["Dec 9, 2026"]);
    expect(v.pgWdProp).toBe("Proposed Dec 10, 2026: Dec 11, 2026. Counts once the Owner accepts it.");
    expect(v.pgWdNote).toBe("“Tear-off”");
    expect(v.pgWdOwner).toBe(false);
    expect(v.pgWdHasBack).toBe(true);
    expect(v.pgWdBack).toBe("Accepting a proposed day is not on these pages yet.");
    expect(live("project_manager").pgWdHasBack).toBe(false);
    expect(v.pgWdAsk).toBe(false);
    expect(v.pgWdNone).toBe(false);
    expect(live("project_manager").pgWdOwner).toBe(false);
  });

  it("lets an assigned General contractor propose or withdraw, and gives him no control on a job that is not his in a company with two", () => {
    const mine = live("general_contractor", { assignedToMe: true, generalContractors: 2 }, { me: { userId: "u3", name: "Gil Contractor" } });
    expect(mine.pgWdDrop).toBe(true);
    // Another General contractor's proposal is not his to withdraw.
    expect(live("general_contractor", { assignedToMe: true, generalContractors: 2 }, { me: { userId: "u9", name: "Other Gc" } }).pgWdDrop).toBe(false);
    expect(mine.pgWdAsk).toBe(false);
    const free = live("general_contractor", { assignedToMe: true, generalContractors: 2, workDays: { proposals: [] } });
    expect(free.pgWdAsk).toBe(true);
    expect(free.pgWdDrop).toBe(false);
    expect(free.pgWdOwner).toBe(false);
    // Unassigned, two General contractors: the server refuses the read (403), so the card says not read and draws nothing to press.
    const other = live("general_contractor", { assignedToMe: false, generalContractors: 2, workDays: "denied" });
    expect(other.pgWdOn).toBe(true);
    expect(other.pgWdBack).toBe("Not read for your role: the work days.");
    expect(other.pgWdHasBack).toBe(true);
    expect([other.pgWdAsk, other.pgWdDrop, other.pgWdOwner, other.pgWdHasProp]).toEqual([false, false, false, false]);
    expect(other.shPageDenied).toBe(false);
    // Even with a read that came back, a General contractor who may not write on this job has no control.
    const readOnly = live("general_contractor", { assignedToMe: false, generalContractors: 2, workDays: { proposals: [] } });
    expect([readOnly.pgWdAsk, readOnly.pgWdDrop]).toEqual([false, false]);
  });

  it("says a returned day only when the newest proposal is the returned one (the read is newest first)", () => {
    const p = WORK_DAYS.proposals[0]!;
    const ret = { ...p, id: "pr-a", status: "returned" as const, reason: "Not the day we worked", decidedAt: AT };
    const acc = { ...p, id: "pr-b", status: "accepted" as const, decidedAt: AT };
    const wdr = { ...p, id: "pr-c", status: "withdrawn" as const };
    expect(live("owner_admin", { workDays: { proposals: [acc, ret] } }).pgWdHasBack).toBe(false);
    expect(live("owner_admin", { workDays: { proposals: [wdr, ret] } }).pgWdHasBack).toBe(false);
    expect(live("owner_admin", { workDays: { proposals: [ret, acc] } }).pgWdBack).toContain("Not the day we worked");
  });

  it("says a returned day with the Owner's reason, and keeps the Project manager and Sales read-only", () => {
    const back = live("owner_admin", { workDays: { proposals: [{ ...WORK_DAYS.proposals[0]!, status: "returned", reason: "Not the day we worked", decidedAt: AT }] } });
    expect(back.pgWdBack).toBe("The Owner returned the proposed day Dec 11, 2026: Not the day we worked");
    expect(back.pgWdHasProp).toBe(false);
    for (const r of ["project_manager", "estimator"]) {
      const v = live(r);
      expect([v.pgWdAsk, v.pgWdDrop, v.pgWdOwner, v.pgEntAdd, v.pgWoPub, v.pgCrewAssign, v.pgGcAnswer]).toEqual([false, false, false, false, false, false, false]);
    }
  });
});

describe("the cards that are not on this page yet", () => {
  it("draws the change-order and site cards in their own empty state, with a notice for each control and no claim that nothing changed", () => {
    const said: string[] = [];
    const v = live("owner_admin", {}, { act: { ...NO_ACTIONS, notice: (x) => said.push(x) } });
    expect(v.pgFull).toBe(true);
    expect(v.pgTilesNone).toBe(false);
    expect(v.pgTilesOn).toBe(false);
    expect(v.pgHcElse).toBe(false);
    expect(v.pgPermitCard).toBe(false);
    expect(v.pgCoCards).toEqual([]);
    expect(v.pgSiteDone).toBe(false);
    expect(v.pgSiteNoneText).toBe("The site review is not shown on this page yet.");
    expect(v.pgSiteFor).toBe("Install dates: Dec 16, 2026 to Dec 17, 2026, tentative");
    (v.pgCoPrepGo as () => void)();
    (v.pgSiteGo as () => void)();
    expect(said).toEqual([
      "Change orders are not on this page yet. Nothing was prepared.",
      "Recording a site review is not on this page yet. Nothing was recorded.",
    ]);
  });

  it("keeps the frame's buttons off in part 1 and sets the tab to Production", () => {
    const v = live("owner_admin");
    expect(v.kitFrHasActs).toBe(false);
    expect(v.kitFrActs).toEqual([]);
    expect(v.kitFrCrumbTab).toBe("Production");
    expect((v.kitFrTabsList as Array<{ label: string; cur: string | null; href: string }>).find((x) => x.cur === "page")).toMatchObject({ label: "Production", href: `/projects/${JOB}/production` });
  });
});

describe("the job states", () => {
  it("draws the permission panel for a job that cannot be opened, and nothing while it loads", () => {
    expect(live("owner_admin", { head: "denied" }).shPermTitle).toBe("Permission needed");
    expect(live("owner_admin", { head: "missing" }).shPermTitle).toBe("Job not found");
    expect(live("owner_admin", { head: "unavailable" }).shPermTitle).toBe("Could not load the job");
    expect(live("owner_admin", { head: "loading" }).shPageOk).toBe(false);
    expect(live("owner_admin").shPageOk).toBe(true);
  });

  it("names the job number in the sheets' titles, and the crew member or the Owner by their role words, never a sample name", () => {
    const v = live("owner_admin");
    expect(v.pgSignTitle).toBe("Sign off: ready to start · P-2001");
    expect(v.pgHcTitle).toBe("Add what the crew found · P-2001");
    expect(v.pgLienNote).toBe("Only a day the Owner accepts counts toward the lien date.");
    expect(v.pgNoNote).toBe("Only the Owner or an Admin records No, with a reason.");
  });
});

describe("the page's words", () => {
  const files = ["bag", "data", "ui", "words", "repin-keys"].map((f) => `app/pages/project/production/${f}.ts`).concat(["app/pages/project/production/Production.tsx"]);
  const wordFiles = ["bag", "data"].map((f) => `app/pages/project/production/${f}.ts`);
  it("has every fixed sentence this page writes in both word files, with the same markers", () => {
    const found = new Set<string>();
    for (const f of wordFiles) for (const m of read(f).matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));
    expect(found.size).toBeGreaterThan(100);
    const bad: string[] = [];
    for (const w of found) {
      const k = wordKey(w);
      if ((en as Record<string, string>)[k] !== w && !Object.values(en).includes(w)) bad.push(`en: ${w}`);
      if ((en as Record<string, string>)[k] === w && !(es as Record<string, string>)[k]) bad.push(`es: ${w}`);
    }
    expect(bad).toEqual([]);
    const marks = (s: string) => [...s.matchAll(/\{(\d)#?\}/g)].map((x) => x[1]).sort().join("");
    for (const w of found) {
      const k = wordKey(w);
      if ((en as Record<string, string>)[k] === w) expect(marks((es as Record<string, string>)[k]!), w).toBe(marks(w));
    }
  });

  it("holds none of the design's sample names or job numbers", () => {
    const sentinels = sampleSentinels(read("fixtures/canvas/registry.ts")) as string[];
    const all = files.map(read).join("\n");
    expect(sentinels.filter((s) => all.includes(s))).toEqual([]);
    for (const s of ["Jaran", "Carson", "10:12", "10:09", "P-1036"]) expect(all, s).not.toContain(s);
  });

  it("imports nothing from the design's logic, the canvas fixtures or the sample build", () => {
    expect(files.map(read).join("\n")).not.toMatch(/from "[^"]*(ui\/legacy|fixtures\/canvas|app\/sample|\/sample\/)/);
  });
});
