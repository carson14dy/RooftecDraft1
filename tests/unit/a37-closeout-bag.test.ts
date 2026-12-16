import { readFileSync } from "node:fs";

import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { closeoutBag, type CloseoutInput, NO_ACTIONS, NO_UI, reasonText, usdText, type UiState, warrantyReady } from "../../app/pages/project/closeout/bag";
import { type CloseoutBody, LOADING, type PageData } from "../../app/pages/project/closeout/data";
import { warrantyBody } from "../../app/pages/project/closeout/save";
import { wordKey } from "../../app/pages/project/closeout/words";
import { makeWords } from "../../app/lib/words";
import { walkWords } from "../../app/shell/words";
import rules from "../../app/words/rules.json";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Closeout";
import { FDoc } from "../support/fake-dom";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
// @ts-expect-error: plain JavaScript module without type declarations
import { sampleSentinels } from "../../scripts/words-check.mjs";

// A37 screen: the Closeout page's bag. The keys come from the generated page itself (PageBody, PageAfter and the project frame it draws first), so a key the page adds is caught
// here. Synthetic data only: nothing below is a design sample or a real job.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const page = read("app/ui/generated/_pages/Project-Closeout.tsx");
const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
const PAGE_KEYS = keysOf(page.slice(page.indexOf("export function PageBody(")));
const FRAME_KEYS = keysOf(read("app/ui/generated/_shell/ProjectFrame.tsx"));

const JOB = "11111111-1111-1111-1111-111111111111";
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const overview = (lien: Record<string, unknown>) =>
  ({ step: { id: "closeout", label: "Closeout", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Close the job", on: "2026-12-20" } }, sections: [{ measured: true, squares: "25.00" }], funding: "cash", lien }) as never;
const LIEN_KNOWN = { known: true, deadline: "2027-03-16", label: "provisional - counsel", basis: "work_day" };
const LIEN_UNKNOWN = { known: false, deadline: null, label: "Unknown: no agreement yet, so no lien deadline is running.", basis: null };
const LEVELS: Record<string, string> = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };
const rec = (kind: "physical" | "paperwork" | "closed", name = "Wren Tester") => ({ id: "r-" + kind, kind, at: "2026-12-10T18:00:00.000Z", by: "u1", name, completedOn: kind === "physical" ? "2026-12-09" : null, supersedesId: null });
const DOC = (kind: "completion_certificate" | "warranty", n: number) => ({ id: `00000000-0000-0000-0000-00000000000${n}`, kind, contractVersionId: "v1", sha256: "ab", createdAt: "2026-12-10T18:00:00.000Z" });
const WARRANTY = { id: "w1", laborYears: 5, laborYearsDisplay: "5 years", registrationNumber: null, product: "Synthetic shingle", color: "Synthetic gray", startsOn: "2026-12-09", shiftCodeDocumentId: null, receiptDocumentId: null, registrationDocumentId: null, by: "u1", at: "2026-12-10T18:00:00.000Z" };

/** A closeout read, as the server sends it to the Owner: blocked on the permit and the labor years, one open punch item, one callback. */
function body(over: Partial<CloseoutBody> = {}): CloseoutBody {
  return {
    flags: { physical: false, paperwork: false, paid: { known: true, value: false } }, callback: false, records: { physical: null, paperwork: null, closed: null },
    stages: { present: ["before_work", "decking_repairs"], missing: ["underlayment_flashing", "finished_cleanup"] },
    punch: [{ id: "p1", text: "Loose strap, north corner", status: "open", photoId: null }, { id: "p2", text: "Ridge cap gap", status: "done", photoId: null }],
    checks: [{ id: "c1", lineKey: "cleanup", done: true, evidenceTable: null, evidenceId: null, note: "Magnet sweep done", by: "u1", at: "2026-12-10T18:00:00.000Z" }],
    documents: [], laborWarranty: { years: null, display: "Not set" }, permit: null, warranty: null, callbacks: [],
    closeAllowed: { ok: false, reasons: [
      { code: "physical_missing", message: "Physical completion is not recorded." },
      { code: "not_paid", message: "A balance, a pending payment or a held payment remains." },
      { code: "labor_years_not_set", message: "Warranty: labor years not set" },
      { code: "permit_final_not_passed", message: "Permit: final inspection not passed" },
    ] },
    commission: { hasSeller: true }, money: { contract: "9250.00", collected: "3000.00", outstanding: "6250.00" }, note: "Paid status is tracked separately.",
    ...over,
  };
}
/** What each role's closeout read leaves out: the money and the seller fact are the Owner's or an Admin's alone. */
const forRole = (role: string, b: CloseoutBody): CloseoutBody => (role === "owner_admin" ? b : { ...b, money: null, commission: null });
const data = (b: CloseoutBody | PageData["closeout"], extra: Partial<PageData> = {}): PageData => ({ ...LOADING, head, overview: overview(LIEN_UNKNOWN), closeout: b, levels: LEVELS, assignedToMe: null, contact: "skipped", ...extra });
const live = (role: string, b: CloseoutBody | PageData["closeout"], extra: Partial<PageData> = {}, ui: UiState = NO_UI, more: Partial<CloseoutInput> = {}) =>
  closeoutBag({ jobId: JOB, role: role as never, data: data(typeof b === "string" ? b : forRole(role, b), extra), now: null, online: true, ui, act: NO_ACTIONS, ...more });
const ROLES = ["owner_admin", "project_manager", "estimator", "general_contractor"];
const textOf = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "function" ? undefined : x));

describe("the page's keys", () => {
  it("sets every key the generated page and its frame read, in every state and for every role", () => {
    expect(PAGE_KEYS.length).toBeGreaterThan(120);
    const states: Array<[string, (role: string) => Record<string, unknown>]> = [
      ["loading", (r) => live(r, "loading")],
      ["unavailable", (r) => live(r, "unavailable")],
      ["loaded", (r) => live(r, body())],
      ["closed", (r) => live(r, body({ records: { physical: rec("physical"), paperwork: rec("paperwork"), closed: rec("closed") }, closeAllowed: { ok: true }, documents: [DOC("completion_certificate", 1), DOC("warranty", 2)], warranty: WARRANTY }))],
      ["denied", (r) => live(r, "denied")],
    ];
    const missing: string[] = [];
    for (const [name, make] of states) for (const r of ROLES) {
      const v = make(r);
      for (const k of [...PAGE_KEYS, ...FRAME_KEYS]) if (!(k in v) && !k.startsWith("$")) missing.push(`${name}/${r}: ${k}`);
    }
    expect([...new Set(missing)]).toEqual([]);
  });

  it("gives each list row every key the page reads from it", () => {
    const v = live("owner_admin", body({ documents: [DOC("completion_certificate", 1)], callbacks: [{ id: "k1", status: "open", nextAction: "Look at the flashing", createdAt: "2026-12-11T00:00:00.000Z" }], warranty: WARRANTY }), { overview: overview(LIEN_KNOWN) });
    const lists: Record<string, string[]> = {};
    for (const m of page.matchAll(/\(v\.(pg[A-Za-z]+)\)\.map\(\(\$(\w+): Bag[\s\S]*?<\/Fragment>\) : null\}/g)) {
      lists[m[1]!] = [...new Set([...m[0].matchAll(new RegExp(`\\$${m[2]}\\?\\.([A-Za-z]+)`, "g"))].map((x) => x[1]!))];
    }
    for (const list of ["pgReasons", "pgCloseWhy", "pgChecks", "pgStages", "pgPunch", "pgDocs", "pgWp", "pgCbs", "pgLien"]) {
      const rows = v[list] as Array<Record<string, unknown>>;
      expect(rows.length, list).toBeGreaterThan(0);
      for (const k of lists[list] ?? []) expect(k in rows[0]!, `${list}.${k}`).toBe(true);
      expect((lists[list] ?? []).length, list).toBeGreaterThan(0);
    }
  });

  it("draws the whole page and its sheets to markup for every role without the design's sample", () => {
    const sentinels = sampleSentinels(read("fixtures/canvas/registry.ts")) as string[];
    for (const r of ROLES) {
      const v = live(r, body({ documents: [DOC("completion_certificate", 1)], warranty: WARRANTY, callbacks: [{ id: "k1", status: "open", nextAction: "Look at the flashing", createdAt: "2026-12-11T00:00:00.000Z" }] }), { overview: overview(LIEN_KNOWN) });
      const html = renderToStaticMarkup(Page(v) as never) + renderToStaticMarkup(PageAfter(v) as never);
      expect(html.length).toBeGreaterThan(2000);
      expect(sentinels.filter((s) => html.includes(s) || textOf(v).includes(s)), r).toEqual([]);
      for (const s of ["As of 10:12", "Carson changed this", "Sat Nov 21", "Mon Dec 14", "Lee Novak", "(605) 555", "3310 S Juniper"]) expect(html, `${r}: ${s}`).not.toContain(s);
    }
  });
});

describe("what each role sees", () => {
  const b = body();
  it("shows the close button to the Owner or an Admin alone, with the server's reasons and no figure the role may not read", () => {
    const owner = live("owner_admin", b);
    expect(owner.pgCloseOn).toBe(true);
    expect(owner.pgCloseOff).toBe(true);
    const reasons = (owner.pgReasons as Array<{ t: string }>).map((x) => x.t);
    expect(reasons).toEqual(["Physical completion not recorded", "Balance outstanding: $6,250.00", "Warranty: labor years not set", "Permit: final inspection not passed"]);
    expect((owner.pgCloseWhy as Array<{ t: string }>).map((x) => x.t)).toEqual(reasons);
    for (const r of ["project_manager", "estimator", "general_contractor"]) {
      const v = live(r, b);
      expect(v.pgCloseOn, r).toBe(false);
      expect(v.pgComm, r).toBe("");
      const rs = (v.pgReasons as Array<{ t: string }>).map((x) => x.t);
      expect(rs, r).toContain("Warranty: labor years not set");
      expect(rs, r).toContain("Permit: final inspection not passed");
      expect(textOf(v), r).not.toContain("6,250");
      expect(textOf(v), r).not.toContain("9,250");
    }
    expect((live("general_contractor", b).pgReasons as Array<{ t: string }>).map((x) => x.t)).toContain("Balance: Not paid");
    expect((live("project_manager", b).pgReasons as Array<{ t: string }>).map((x) => x.t)).toContain("Balance outstanding");
  });

  it("enables Close the job once the server lists no reason, and says it is closed after", () => {
    const ok = body({ closeAllowed: { ok: true }, records: { physical: rec("physical"), paperwork: rec("paperwork"), closed: null } });
    const v = live("owner_admin", ok);
    expect(v.pgCloseOn).toBe(true);
    expect(v.pgCloseOff).toBe(false);
    expect(v.pgNrNone).toBe(true);
    expect(v.pgNrTitle).toBe("Ready to close");
    const closed = live("owner_admin", { ...ok, records: { ...ok.records, closed: rec("closed") } });
    expect(closed.pgCloseOn).toBe(false);
    expect(closed.pgNrTitle).toBe("Closed");
    expect(String(closed.pgClosedLine)).toContain("Wren Tester");
  });

  it("says the seller's commission is trued up for the Owner or an Admin on a job with a seller, and for nobody else", () => {
    expect(live("owner_admin", body()).pgComm).toBe("Closing trues up the seller’s commission from the job’s actual costs.");
    expect(live("owner_admin", body({ commission: { hasSeller: false } })).pgComm).toBe("");
    // The server sends the fact to the Owner or an Admin only; a reader it was withheld from gets no line even if the page were handed one.
    for (const r of ["project_manager", "estimator", "general_contractor"]) expect(live(r, body({ commission: { hasSeller: true } })).pgComm, r).toBe("");
    expect(live("owner_admin", body({ commission: { hasSeller: true }, records: { physical: null, paperwork: null, closed: rec("closed") } })).pgComm).toBe("");
  });

  it("lets the General contractor record physical completion on his job and open a callback, with no close button, and says the callback waits for an assignment", () => {
    const ready = body({ stages: { present: ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"], missing: [] }, punch: [] });
    const done = { ...ready, records: { physical: rec("physical"), paperwork: null, closed: null } };
    const gc = live("general_contractor", ready, { assignedToMe: true, generalContractors: 2 });
    const gcDone = live("general_contractor", done, { assignedToMe: true, generalContractors: 2 });
    expect((gc.pgPh as { btn: boolean }).btn).toBe(true);
    expect((gc.pgPh as { off: boolean }).off).toBe(false);
    expect(gc.pgCloseOn).toBe(false);
    expect(gc.pgOwner).toBe(false);
    expect(gc.pgFuDeny).toBe(true);
    expect(gc.pgCbLabel).toBe("Create a callback…");
    expect(gc.pgCbWhy).toBe("Record physical completion first. A callback starts once the work is done.");
    expect(gcDone.pgCbWhy).toBe("With two or more General contractors, a callback you create waits for the Owner, an Admin or the Project manager to assign it.");
    // A job that is not his, with two or more General contractors: the control is not drawn.
    expect((live("general_contractor", ready, { assignedToMe: false, generalContractors: 2 }).pgPh as { btn: boolean }).btn).toBe(false);
    // The company's only General contractor: the server's count rule (gcMayWriteJob) lets him write any job, so the controls are drawn and the "two or more" line is not.
    const sole = live("general_contractor", done, { assignedToMe: false, generalContractors: 1 });
    expect((live("general_contractor", ready, { assignedToMe: false, generalContractors: 1 }).pgPh as { btn: boolean }).btn).toBe(true);
    expect(sole.pgCbLabel).toBe("Create a callback…");
    expect(sole.pgCbWhy).toBe("");
    expect(live("general_contractor", done, { assignedToMe: true, generalContractors: 1 }).pgCbWhy).toBe("");
    // A count that is not read counts as two or more: no control opens and no line is claimed.
    expect((live("general_contractor", ready, { assignedToMe: false, generalContractors: null }).pgPh as { btn: boolean }).btn).toBe(false);
    // The Owner and Admins never see the assignment line.
    expect(live("owner_admin", done).pgCbWhy).toBe("");
  });

  it("holds physical completion back with the server's facts: an open punch item, then a stage with no photo", () => {
    const v = live("owner_admin", body());
    // Gates 3 (2026-12-16): the Owner's tile no longer waits for the rule; the server warns and the sheet asks for an Acknowledge. The reason still shows beside it.
    expect((v.pgPh as { off: boolean; why: string }).off).toBe(false);
    expect((v.pgPh as { why: string }).why).toBe("1 punch item is open.");
    // The sample job is the Owner's practice job: it warns the same way; the General contractor keeps the tile off.
    expect((live("owner_admin", body(), { head: { ...head, sample: true } as never }).pgPh as { off: boolean }).off).toBe(false);
    expect((live("general_contractor", body(), { assignedToMe: true }).pgPh as { off: boolean }).off).toBe(true);
    // The callback tile is open for the Owner before the work is done, on the sample job too
    expect(v.pgCbOff).toBe(false);
    expect(live("owner_admin", body(), { head: { ...head, sample: true } as never }).pgCbOff).toBe(false);
    // paperwork waits only for the two documents, not for physical completion on top (the documents themselves need it)
    expect((v.pgPw as { off: boolean }).off).toBe(true);
    const noPunch = live("owner_admin", body({ punch: [] }));
    expect((noPunch.pgPh as { why: string }).why).toBe("Underlayment and flashing has no uploaded photo.");
  });

  it("keeps the Project manager and Sales read-only: no write control is drawn for them", () => {
    const ready = body({ stages: { present: ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"], missing: [] }, punch: [{ id: "p1", text: "Loose strap", status: "open", photoId: null }] });
    for (const r of ["project_manager", "estimator"]) {
      const v = live(r, ready);
      expect((v.pgPh as { btn: boolean }).btn, r).toBe(false);
      expect((v.pgPw as { btn: boolean }).btn, r).toBe(false);
      expect(v.pgCloseOn, r).toBe(false);
      expect((v.pgPunch as Array<{ canFix: boolean }>).every((p) => !p.canFix), r).toBe(true);
      expect((v.pgChecks as Array<{ canMark: boolean; canWalk: boolean }>).every((c) => !c.canMark && !c.canWalk), r).toBe(true);
      expect((v.pgWp as Array<{ ed: boolean }>).every((w) => !w.ed), r).toBe(true);
      expect(v.kitFrHasActs, r).toBe(false);
      expect(v.pgCbLabel, r).toBe("Ask for a callback…");
      expect(v.pgFuOn, r).toBe(true);
      expect(v.pgOwner, r).toBe(false);
      expect(v.pgNotOwner, r).toBe(true);
    }
  });

  it("follows the Index rule for the certificate and warranty: the Owner, Admins and the General contractor open them, Sales and the Project manager get no link", () => {
    const withDocs = body({ documents: [DOC("completion_certificate", 1), DOC("warranty", 2)], warranty: WARRANTY, laborWarranty: { years: 5, display: "5 years" } });
    for (const r of ["owner_admin", "general_contractor"]) {
      const v = live(r, withDocs);
      expect(v.pgDocsOn, r).toBe(true);
      expect(v.pgDocsDeny, r).toBe(false);
      const docs = v.pgDocs as Array<{ href: string; canGen: boolean; canRep: boolean }>;
      expect(docs.map((d) => d.href)).toEqual(["/api/closeout-documents/00000000-0000-0000-0000-000000000001/document.pdf", "/api/closeout-documents/00000000-0000-0000-0000-000000000002/document.pdf"]);
      expect(docs.some((d) => d.canGen), r).toBe(false);
      expect(docs.some((d) => d.canRep), r).toBe(r === "owner_admin");
    }
    for (const r of ["project_manager", "estimator"]) {
      const v = live(r, withDocs);
      expect(v.pgDocsOn, r).toBe(false);
      expect(v.pgDocsDeny, r).toBe(true);
      expect(String(v.pgCertNote)).toBe("The Owner or an Admin generates and sends the certificate and the warranty.");
      expect(textOf(v), r).not.toContain("/api/closeout-documents/");
    }
  });

  it("offers the certificate's company signature to the Owner or an Admin only (the generate sheet is theirs)", () => {
    const b2 = body({ records: { physical: rec("physical"), paperwork: null, closed: null }, stages: { present: [], missing: [] }, punch: [] });
    const owner = live("owner_admin", b2, {}, { ...NO_UI, sheet: "doc", doc: "certificate" });
    expect((owner.pg92 as { sign: string }).sign).toBe("Only the Owner or an Admin signs the certificate for the company.");
    const rows = live("owner_admin", b2).pgDocs as Array<{ canGen: boolean; genOff: boolean }>;
    expect(rows[0]!.canGen && !rows[0]!.genOff).toBe(true);
    for (const r of ["project_manager", "estimator", "general_contractor"]) expect((live(r, b2).pgDocs as Array<{ canGen: boolean }>).some((d) => d.canGen), r).toBe(false);
  });

  it("holds the warranty back until its record has the product, the color and the labor years", () => {
    expect(warrantyReady(null)).toBe(false);
    expect(warrantyReady({ ...WARRANTY, product: null })).toBe(false);
    expect(warrantyReady({ ...WARRANTY, laborYears: null })).toBe(false);
    expect(warrantyReady(WARRANTY)).toBe(true);
    const phys = { physical: rec("physical"), paperwork: null, closed: null };
    const row = (b2: CloseoutBody) => (live("owner_admin", b2).pgDocs as Array<{ genOff: boolean; why: string }>)[1]!;
    expect(row(body({ records: phys, laborWarranty: { years: 5, display: "5 years" } })).why).toBe("Enter the product and the color in the warranty pack first. The warranty prints them.");
    expect(row(body({ records: phys, laborWarranty: { years: 5, display: "5 years" }, warranty: { ...WARRANTY, laborYears: null } })).why).toBe("Save the product again so the warranty record takes the labor years and the start day.");
    expect(row(body({ records: phys })).why).toBe("Set the labor warranty years in Settings first. The warranty prints them.");
    expect(row(body({ records: phys, laborWarranty: { years: 5, display: "5 years" }, warranty: WARRANTY })).genOff).toBe(false);
  });

  it("names the contact on the review request for the Owner or an Admin only, and 'unknown' when it was not read", () => {
    expect(live("owner_admin", body(), { contact: { name: "Synthetic Customer", phone: "(605) ***-0199", pointId: "pt" } }).pgRvTo).toBe("Synthetic Customer · (605) ***-0199");
    expect(live("owner_admin", body(), { contact: null }).pgRvTo).toBe("unknown");
    for (const r of ["project_manager", "estimator", "general_contractor"]) expect(live(r, body()).pgRvTo, r).toBe("");
  });

  it("lists the older certificate and warranty versions for the Owner, Admins and the General contractor, and builds none for Sales and the Project manager", () => {
    const old = [{ id: "00000000-0000-0000-0000-0000000000a1", sha256: "cd", createdAt: "2026-12-05T18:00:00.000Z" }];
    const withOld = body({ documents: [{ ...DOC("completion_certificate", 1), old }, DOC("warranty", 2)], warranty: WARRANTY, laborWarranty: { years: 5, display: "5 years" } });
    for (const r of ["owner_admin", "general_contractor"]) {
      const docs = live(r, withOld).pgDocs as Array<{ hasOld: boolean; old: Array<{ t: string }> }>;
      expect(docs[0]!.hasOld, r).toBe(true);
      expect(docs[0]!.old.map((x) => x.t), r).toEqual(["Superseded · stored Dec 5, 2026"]);
      expect(docs[1]!.hasOld, r).toBe(false);
    }
    for (const r of ["project_manager", "estimator"]) {
      const v = live(r, withOld);
      expect(v.pgDocs, r).toEqual([]);
      expect(textOf(v), r).not.toContain("0000000000a1");
    }
  });

  const REQ = { id: "rq1", handedToName: "Gabe Tester", handedByName: "Wren Tester", handedAt: "2026-12-10T18:00:00.000Z", result: null, revision: 1 };
  it("shows the handed-over line and the logged result for the roles that read the review request, and never the customer's contact", () => {
    for (const r of ["owner_admin", "project_manager", "estimator"]) {
      const none = live(r, body(), { review: { request: null } });
      expect(none.pgRevLine, r).toBe("Not handed over yet.");
      expect(none.pgResOff, r).toBe(true);
      const sent = live(r, body(), { review: { request: REQ } });
      expect(sent.pgRevLine, r).toBe("Handed over to Gabe Tester by Wren Tester on Dec 10, 2026.");
      expect(sent.pgResOff, r).toBe(false);
      const done = live(r, body(), { review: { request: { ...REQ, result: { kind: "left_a_review", other: null, by: "m1", at: "2026-12-11T18:00:00.000Z" } } } });
      expect(done.pgRevLine, r).toBe("Handed over to Gabe Tester by Wren Tester on Dec 10, 2026. Result logged Dec 11, 2026: left a review");
      expect(done.pgResOff, r).toBe(true);
      expect(textOf(done), r).not.toMatch(/\*\*\*|\(605\)/);
    }
    const other = live("owner_admin", body(), { review: { request: { ...REQ, result: { kind: "other", other: "Will do it Friday", by: "m1", at: "2026-12-11T18:00:00.000Z" } } } });
    expect(String(other.pgRevLine)).toContain("Will do it Friday");
  });

  it("leaves the review request 'not read' when its read failed, and a plain notice for the General contractor", () => {
    for (const r of ["owner_admin", "project_manager", "estimator"]) {
      const v = live(r, body(), { review: null });
      expect(v.pgRevLine, r).toBe("Not read");
      expect(v.pgResOff, r).toBe(true);
    }
    const gc = live("general_contractor", body(), { review: "skipped" });
    expect(gc.pgRevLine).toBe("");
    expect(gc.pgResOff).toBe(true);
    expect(String(gc.pgResWhy)).toContain("Project manager or Sales log");
  });

  it("shows the storm watch's real state, and the switch starts or stops it for the roles with lead.create", () => {
    const calls: boolean[] = [];
    for (const r of ["owner_admin", "project_manager", "estimator"]) {
      const on = live(r, body(), { storm: { propertyId: "pr1", watching: true, id: "w1", since: "2026-12-01T12:00:00.000Z" } }, NO_UI, { onStorm: (s) => calls.push(s) });
      expect(on.pgStormOn, r).toBe("true");
      expect(on.pgStormLine, r).toBe("Watching since Dec 1, 2026");
      (on.pgStormGo as () => void)();
      const off = live(r, body(), { storm: { propertyId: "pr1", watching: false, id: null, since: null } }, NO_UI, { onStorm: (s) => calls.push(s) });
      expect(off.pgStormOn, r).toBe("false");
      expect(off.pgStormLine, r).toBe("Not watched");
      (off.pgStormGo as () => void)();
      const unread = live(r, body(), { storm: null }, NO_UI, { onStorm: (s) => calls.push(s) });
      expect(unread.pgStormLine, r).toBe("Not read");
      (unread.pgStormGo as () => void)();
    }
    expect(calls).toEqual([false, true, false, true, false, true]);
    const gc = live("general_contractor", body(), { storm: "skipped" }, NO_UI, { onStorm: (s) => calls.push(s) });
    expect(gc.pgStormOn).toBe("false");
    expect(String(gc.pgStormLine)).toContain("Owner, an Admin");
    (gc.pgStormGo as () => void)();
    expect(calls).toHaveLength(6);
  });
});

describe("offline", () => {
  it("turns the page's offline flag on, turns every Save off, and says an open sheet's action needs a connection", () => {
    for (const r of ROLES) {
      const online = live(r, body());
      expect(online.pgOffline, r).toBe(false);
      const v = live(r, body(), {}, { ...NO_UI, sheet: "md", line: "cleanup", lineName: "Cleanup" }, { online: false });
      expect(v.pgOffline, r).toBe(true);
      expect(v.pgSaveOff, r).toBe(true);
      expect(v.pgOffLine, r).toBe("Marking a line done needs a connection. Nothing was saved.");
    }
  });
});

describe("the lien dates", () => {
  it("come from the Overview's lien and read 'unknown' while there is none, for every role", () => {
    for (const r of ROLES) {
      const none = live(r, body(), { overview: overview(LIEN_UNKNOWN) });
      expect(none.pgLienKnown, r).toBe(false);
      expect(none.pgLienUnknown, r).toContain("Unknown");
      expect(none.pgLien, r).toEqual([]);
      expect(none.pgLienFile, r).toBe("");
    }
    const known = live("owner_admin", body(), { overview: overview(LIEN_KNOWN) });
    expect(known.pgLienKnown).toBe(true);
    expect(known.pgLienFile).toBe("Mar 16, 2027");
    expect(known.pgLien).toEqual([{ k: "Counted from", v: "the last day of work" }, { k: "Deadline", v: "provisional, until counsel confirms it" }]);
    // An Overview that could not be read is not a deadline.
    const unread = live("owner_admin", body(), { overview: "unavailable" });
    expect(unread.pgLienKnown).toBe(false);
    expect(unread.pgLienUnknown).toBe("unknown");
  });
});

describe("unknown is never zero, and the page is not a total", () => {
  it("shows the stage photo count as '1 or more' or 0, and the balance as unknown when the server did not know", () => {
    const v = live("owner_admin", body({ flags: { physical: false, paperwork: false, paid: { known: false, reason: "no executed agreement" } }, money: null }));
    expect((v.pgBal as { word: string }).word).toBe("unknown");
    const stages = v.pgStages as Array<{ n: string }>;
    expect(stages.map((s) => s.n)).toEqual(["1 or more", "1 or more", "0", "0"]);
  });
  it("formats text money without a float", () => {
    expect(usdText("6250.00")).toBe("$6,250.00");
    expect(usdText("0.00")).toBe("$0.00");
    expect(usdText("-120.5")).toBe("-$120.5");
  });
  it("maps a reason by its code, and passes an unknown code's own sentence", () => {
    expect(reasonText({ code: "missing_stage_photo", message: "x", stage: "before_work" }, "owner_admin", null)).toBe("Before work has no uploaded photo");
    expect(reasonText({ code: "something_new", message: "The server says so." }, "owner_admin", null)).toBe("The server says so.");
  });
});

describe("a sheet", () => {
  it("opens the warranty-pack sheet on the typed field, and saves only that field with the head's other facts carried over", () => {
    const b = body({ records: { physical: rec("physical"), paperwork: null, closed: null }, warranty: { ...WARRANTY, registrationNumber: "REG-1", shiftCodeDocumentId: "00000000-0000-0000-0000-0000000000aa" } });
    const sent = warrantyBody(b, "colour", "Synthetic black", "key-1");
    expect(sent).toEqual({ idempotencyKey: "key-1", supersedesId: "w1", product: "Synthetic shingle", color: "Synthetic black", manufacturerRegistrationNumber: "REG-1", startsOn: "2026-12-09", shiftCodeDocumentId: "00000000-0000-0000-0000-0000000000aa" });
    // The first record names no head, and its start day is the day the work was finished.
    const first = warrantyBody(body({ records: { physical: rec("physical"), paperwork: null, closed: null } }), "product", "Synthetic shingle", "key-2");
    expect(first).toEqual({ idempotencyKey: "key-2", supersedesId: null, product: "Synthetic shingle", startsOn: "2026-12-09" });
  });

  it("draws the Close sheet's facts and the follow-up note, and the Record sheet's day, with no sample", () => {
    const b = body({ closeAllowed: { ok: true }, records: { physical: rec("physical"), paperwork: rec("paperwork"), closed: null }, flags: { physical: true, paperwork: true, paid: { known: true, value: true } }, permit: { required: "no", status: null } });
    const close = live("owner_admin", b, {}, { ...NO_UI, sheet: "close" });
    expect((close.shp as Record<string, boolean>).PGCLOSE).toBe(true);
    expect((close.pgCloseFacts as Array<{ t: string }>).map((x) => x.t)).toEqual(["Physical work status: Recorded on Dec 9, 2026", "Paperwork status: Recorded on Dec 10, 2026", "Balance: Paid. Nothing outstanding, held or waiting.", "Permit: recorded not required"]);
    expect(close.pgCloseNote).toBe("Closing moves this job to Paid and adds a follow-up task 30 days out.");
    expect(close.pgClTitle).toBe("Close the job · P-2001");
    const rec91 = live("owner_admin", body(), { levels: LEVELS }, { ...NO_UI, sheet: "rec", which: "physical" }, { now: new Date("2026-12-11T18:00:00Z") });
    expect((rec91.pg91 as { ev: Array<{ t: string }> }).ev.map((x) => x.t)).toContain("The day the work was finished: Dec 11, 2026");
  });

  it("words the permit line from the permit record, never from a missing reason", () => {
    const ok = (permit: CloseoutBody["permit"]) => live("owner_admin", body({ closeAllowed: { ok: true }, permit })).pgPermitLine;
    expect(ok({ required: "no", status: null })).toBe("Permit: recorded not required");
    expect(ok({ required: "yes", status: "completed" })).toBe("Permit: final inspection passed");
    expect(ok({ required: "yes", status: "drafted" })).toBe("");
    expect(ok(null)).toBe("");
  });

  it("draws a reason with no destination as plain text, and the balance as a link to Payments for the Owner", () => {
    const rows = live("owner_admin", body()).pgReasons as Array<{ t: string; link: boolean; plain: boolean; href: string }>;
    expect(rows.map((r) => [r.link, r.plain])).toEqual([[false, true], [true, false], [false, true], [false, true]]);
    expect(rows[1]!.href).toBe(`/projects/${JOB}/payments`);
    expect((live("general_contractor", body()).pgReasons as Array<{ link: boolean }>).some((r) => r.link)).toBe(false);
  });

  it("opens the kit sheet for a punch item and a callback", () => {
    const p = live("owner_admin", body(), {}, { ...NO_UI, sheet: "punch" });
    expect(p.kitSheetS).toBe(true);
    expect((p.kitOn as Record<string, boolean>).P89).toBe(true);
    const cb = live("owner_admin", body({ records: { physical: rec("physical"), paperwork: null, closed: null } }), {}, { ...NO_UI, sheet: "cb" }, { now: new Date("2026-12-11T18:00:00Z") });
    expect(cb.kitPh).toMatchObject({ date: "2026-12-11" }); // Owner 11: today, in the only form the callback's day parser reads (YYYY-MM-DD; closeout/save.ts), not the design's "Tue Nov 17"
    expect((cb.kitOn as Record<string, boolean>).P94).toBe(true);
    expect((cb.kitCb as { off: boolean }).off).toBe(false);
  });
});

describe("the page's words", () => {
  it("has every fixed sentence this page writes in both word files, with the same markers", () => {
    const files = ["bag", "save", "data", "Closeout", "send", "SendPanels"].map((f) => `app/pages/project/closeout/${f}.ts${f === "Closeout" || f === "SendPanels" ? "x" : ""}`);
    const found = new Set<string>();
    for (const f of files) for (const m of read(f).matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));
    expect(found.size).toBeGreaterThan(150);
    const bad: string[] = [];
    for (const w of found) {
      const k = wordKey(w);
      if ((en as Record<string, string>)[k] !== w && !Object.values(en).includes(w)) bad.push(`en: ${w}`);
      if ((en as Record<string, string>)[k] === w && !(es as Record<string, string>)[k]) bad.push(`es: ${w}`);
    }
    expect(bad).toEqual([]);
  });

  it("holds none of the design's sample names or job numbers", () => {
    const sentinels = sampleSentinels(read("fixtures/canvas/registry.ts")) as string[];
    const src = ["bag", "save", "data", "ui", "words", "repin-keys"].map((f) => read(`app/pages/project/closeout/${f}.ts`)).join("\n") + read("app/pages/project/closeout/Closeout.tsx");
    expect(sentinels.filter((s) => src.includes(s))).toEqual([]);
  });

  it("imports nothing from the design's logic, the canvas fixtures or the sample build", () => {
    const src = ["bag", "save", "data", "ui", "words", "repin-keys"].map((f) => read(`app/pages/project/closeout/${f}.ts`)).join("\n") + read("app/pages/project/closeout/Closeout.tsx");
    expect(src).not.toMatch(/from "[^"]*(ui\/legacy|fixtures\/canvas|app\/sample|\/sample\/)/);
  });
});

describe("the page in Español", () => {
  const W = makeWords({ en, es }, rules);
  const closed = body({ records: { physical: rec("physical"), paperwork: rec("paperwork"), closed: rec("closed") }, closeAllowed: { ok: true }, documents: [DOC("completion_certificate", 1), DOC("warranty", 2)], warranty: WARRANTY });
  const shownIn = (b: CloseoutBody, language: "en" | "es", role = "owner_admin") => {
    const v = live(role, b);
    const doc = new FDoc(`<div data-sh-words>${renderToStaticMarkup(createElement(Fragment, null, Page(v), PageAfter(v)))}</div>`);
    const gaps = walkWords(doc as unknown as Document, W, language);
    return { shown: doc.texts(), gaps };
  };
  const FIXED = ["Physical work", "Record paperwork completion…", "Paid status is tracked separately. A finished, unpaid job is a real state.", "Closing moves the job to Paid and adds a follow-up task 30 days out.", "Mark done…", "Record the walkthrough…", "A stage with no uploaded photo holds back physical completion. Photos still on a phone do not count.", "Add punch item…", "An open punch item holds back physical completion. Resolving takes a photo of the fix.", "Workmanship wording:", "A stored copy never changes. Replace stores a new version and the old one reads Superseded. No document prints a dollar amount.", "Warranty pack", "Export the pack…", "Log the call…", "Ask for a review", "Review link:", "Draft the request…", "Log the result…", "Lien dates"];
  const row = (english: string) => (es as Record<string, string>)[Object.entries(en as Record<string, string>).find(([, v]) => v === english)![0]]!;

  it("turns the design's fixed words and the page's server and stage lines, and leaves what was typed as it is", () => {
    const { shown } = shownIn(body(), "es");
    for (const w of FIXED) {
      expect(shown, w).toContain(row(w));
      expect(shown, w).not.toContain(w);
    }
    // "Before work has no uploaded photo." is the stage word and a sentence with a value: the sentence is a row of its own (with its period).
    expect(shown.filter((x) => /no tiene ninguna foto subida\.$/.test(x))).toHaveLength(1);
    expect(shown.filter((x) => /has no uploaded photo/.test(x))).toEqual([]);
    for (const typed of ["Loose strap, north corner", "Ridge cap gap", "“Magnet sweep done”"]) expect(shown, typed).toContain(typed);
  });

  it("turns the lien line the server words, and the open Español page leaves no fixed English behind", () => {
    const v = live("owner_admin", body(), { overview: overview({ known: false, deadline: null, label: "no work day or material delivery recorded", basis: null }) });
    const doc = new FDoc(`<div data-sh-words>${renderToStaticMarkup(createElement(Fragment, null, Page(v), PageAfter(v)))}</div>`);
    walkWords(doc as unknown as Document, W, "es");
    expect(doc.texts()).toContain("no hay día de trabajo ni entrega de materiales registrados");
    for (const b of [body(), closed]) for (const r of ROLES) {
      const left = shownIn(b, "es", r).gaps.filter((g) => !["WT", "Loose strap, north corner", "Ridge cap gap", "“Magnet sweep done”", "Synthetic shingle", "Synthetic gray"].includes(g));
      expect(left, r).toEqual([]);
    }
  });

  it("leaves English exactly as the page draws it", () => {
    const v = live("owner_admin", body());
    const html = renderToStaticMarkup(createElement(Fragment, null, Page(v), PageAfter(v)));
    const doc = new FDoc(`<div data-sh-words>${html}</div>`);
    const before = doc.texts().join("|");
    walkWords(doc as unknown as Document, W, "en");
    expect(doc.texts().join("|")).toBe(before);
  });
});

// Sample 5 walk (2026-12-15): the review request sheet read "Hand over puts the message on the follow-up person’s phone. the follow-up person sends it from
// his own phone": the design's hole (pgFu) opens the second sentence, and the page filled it with fixed lower-case words. The read now names the person.
describe("the follow-up person in the review request sheet (sample 5)", () => {
  it("is the person the closeout read names", () => {
    expect(live("owner_admin", body({ followUpName: "Wren Tester" })).pgFu).toBe("Wren Tester");
  });
  it("keeps the words when the read names no one, or comes from an older server", () => {
    expect(live("owner_admin", body({ followUpName: null })).pgFu).toBe("the follow-up person");
    expect(live("owner_admin", body()).pgFu).toBe("the follow-up person");
  });
});
