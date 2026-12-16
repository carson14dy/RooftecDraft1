import { readdirSync, readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeWords } from "../../app/lib/words";
import { NO_ACTIONS, productionBag, type ProductionInput } from "../../app/pages/project/production/bag";
import { appliedChange, applyCard, impactTiles } from "../../app/pages/project/production/co-apply";
import { loadApply, mediaTypeOf, NO_SIGNED_FORM, runApplySave } from "../../app/pages/project/production/co-apply-save";
import type { ChangeOrdersBody, ChangeRequestView } from "../../app/pages/project/production/co-data";
import { runCoSave } from "../../app/pages/project/production/co-save";
import { LOADING, type PageData } from "../../app/pages/project/production/data";
import { foundText, hiddenText } from "../../app/pages/project/production/hc-bag";
import { currentHidden, type HiddenRow } from "../../app/pages/project/production/hc-data";
import { chosenIds, eligiblePhotos, runHcSave } from "../../app/pages/project/production/hc-save";
import type { SaveEnv } from "../../app/pages/project/production/save";
import { NO_UI, type UiState } from "../../app/pages/project/production/ui";
import { walkWords } from "../../app/shell/words";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Production";
import { I } from "../../app/ui/runtime";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { FDoc } from "../support/fake-dom";

// A36b PR 4: the hidden condition, the signed form, the apply and the impact tiles of the Production page. Synthetic data only; nothing below is a design sample or a real job.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const page = read("app/ui/generated/_pages/Project-Production.tsx");
const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
const PAGE_KEYS = keysOf(page.slice(page.indexOf("export function PageBody(")));

const JOB = "11111111-1111-1111-1111-111111111111";
const SECTION = "22222222-2222-2222-2222-222222222222";
const HC_ID = "33333333-3333-3333-3333-333333333333";
const AT = "2026-12-10T18:00:00.000Z";
const GC_ID = "u-gc";
const OWNER_ID = "u-owner";
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const overview = (photos: unknown[] = []) => ({ step: { id: "install", label: "Install", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Confirm the install date", on: "2026-12-20" } }, sections: [{ id: SECTION, name: "Main roof", squares: "25.00", pitch: "6/12", measured: true }], photos, funding: "cash", lien: { known: false, deadline: null, label: "unknown", basis: null } }) as never;
const LEVELS: Record<string, string> = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };

const hcRow = (over: Partial<HiddenRow> = {}): HiddenRow => ({
  id: HC_ID, what: "soft_decking", sectionId: SECTION, sheets: 3, note: null, supersedesId: null, createdBy: "u-crew", createdByName: "Cruz Crew", createdAt: AT,
  photos: [{ linkId: "l1", photoId: "p1", stage: "inspection", state: "synced" }, { linkId: "l2", photoId: "p2", stage: "inspection", state: "synced" }], ...over,
});
const hidden = (row: HiddenRow | null = hcRow(), may = true): PageData["hidden"] => ({
  hiddenCondition: { current: row ? { known: true, value: row } : { known: false, reason: "none reported" }, history: row ? [row] : [] }, may: { reportHidden: may },
});
const reqView = (over: Partial<ChangeRequestView> = {}): ChangeRequestView => ({
  id: "r1", kind: "scope", reason: "Synthetic reason.", midInstall: false, status: "open", price: "unknown", costsWithheld: false,
  lines: [{ text: "Flash the skylight", quantity: 42, unit: "ft", costCents: "12000" }], returnReason: null, createdBy: GC_ID, createdByName: "Gray Contractor", createdAt: AT, ...over,
});
const ver = (over: Partial<ChangeOrdersBody["changes"][number]> = {}): ChangeOrdersBody["changes"][number] => ({
  versionId: "v3", number: 3, state: "approved", kind: "scope", reason: "Synthetic reason.", midInstall: false, oldTotal: "1000000", change: "120000", newTotal: "1120000",
  lines: [{ text: "Flash the skylight", cents: "120000" }], acceptedAt: null, documentSha256: "ab".repeat(32), returnFiles: [], ...over,
});
const ORDERS = (changes: ChangeOrdersBody["changes"] = [], impact: ChangeOrdersBody["impact"] = []): ChangeOrdersBody => ({ root: { versionId: "v2", number: 2, total: "1000000" }, contractVersionId: "v2", contractTotal: "1000000", changes, impact });

const data = (extra: Partial<PageData> = {}): PageData => ({
  ...LOADING, head, overview: overview(), levels: LEVELS, access: [{ area: "production", level: "full" }], readAt: new Date("2026-12-12T17:40:00Z"),
  readiness: "denied", schedule: "denied", workOrders: "denied", workDays: "denied", crew: "denied", permit: "denied",
  changes: { changeRequests: [] }, changeOrders: ORDERS(), hidden: hidden(), assignedToMe: null, ...extra,
});
const live = (role: string, extra: Partial<PageData> = {}, more: Partial<ProductionInput> = {}) =>
  productionBag({ jobId: JOB, role: role as never, data: data(extra), now: null, online: true, act: NO_ACTIONS, me: { userId: role === "owner_admin" ? OWNER_ID : role === "general_contractor" ? GC_ID : "u-other", name: "Wren Tester" }, ...more });
const textOf = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "function" ? undefined : x));
/** The text segments a bag value draws: a string is one, a list of sentences is one for each (the spaces between them are not text). */
const segments = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x !== "string").map((x) => String((x as { props: { children: unknown } }).props.children)) : [String(v)]);
const rowsOf = (v: Record<string, unknown>, k: string) => v[k] as Array<Record<string, unknown>>;
const ROLES = ["owner_admin", "project_manager", "estimator", "general_contractor"];
const asRole = (r: string): Partial<PageData> => (r === "general_contractor" ? { assignedToMe: true, generalContractors: 2 } : {});

describe("the hidden condition card", () => {
  it("reads 'Scope change: …' to the General contractor, and who recorded what, with the photos and the PRC-10 sentence, to everyone else", () => {
    const gc = live("general_contractor", asRole("general_contractor"));
    expect(gc.pgHcText).toBe("Scope change: 3 sheets of soft decking, Main roof.");
    for (const role of ["owner_admin", "project_manager", "estimator"]) {
      // Two sentences, each its own text segment (so that each has its own row in Español).
      expect(segments(live(role, asRole(role)).pgHcText)).toEqual(["Cruz Crew recorded 3 sheets of soft decking, Main roof with 2 photos.", "Hidden-condition prices are unknown (PRC-10), so this needs a change order."]);
    }
    // A single sheet and a single photo are singular; a count that was not taken says so and is never 0.
    expect(foundText(hcRow({ sheets: 1 }), null)).toBe("1 sheet of soft decking");
    expect(foundText(hcRow({ sheets: null }), "Main roof")).toBe("soft decking, Main roof, sheets not counted");
    expect(foundText(hcRow({ what: "other", note: "Rotted fascia", sheets: 2 }), null)).toBe("2 sheets of Rotted fascia");
    expect(hiddenText(hcRow({ photos: hcRow().photos.slice(0, 1) }), "x", false)).toBe("Cruz Crew recorded x with 1 photo.");
    expect(textOf(live("owner_admin"))).not.toMatch(/\$\s?0\b|\b0 sheets\b/);
  });

  it("shows the PRC-10 chip as unset to every role but the General contractor, and no price anywhere", () => {
    for (const role of ROLES) {
      const v = live(role, asRole(role));
      const chip = (v.kitChips as Record<string, { label: string; word: string }>).PRC10!;
      expect(chip.word).toBe("unknown");
      expect(chip.label).toContain("PRC-10");
      expect(chip.label).not.toMatch(/\bset ·/);
      expect(v.pgHcChip).toBe(role !== "general_contractor");
      expect(textOf(v.pgHcText)).not.toMatch(/\$/);
    }
  });

  it("draws the banner in the Change orders card when the requests are read, the card of its own when they are not, and nothing without a hidden condition", () => {
    const v = live("owner_admin");
    expect(v).toMatchObject({ pgHcOn: true, pgHcElse: false });
    const alone = live("owner_admin", { changes: "denied" });
    expect(alone).toMatchObject({ pgHcOn: false, pgHcElse: true });
    for (const h of [hidden(null), "denied", "loading", "unavailable"] as const) {
      expect(live("owner_admin", { hidden: h })).toMatchObject({ pgHcOn: false, pgHcElse: false, pgHcText: "" });
    }
    const html = renderToStaticMarkup(Page(alone) as never);
    expect(html).toContain('data-s="hidden"');
    expect(html).toContain("Hidden condition");
    expect(renderToStaticMarkup(Page(v) as never)).not.toContain('data-s="hidden"');
  });

  it("offers 'Start the change order' to whom PG-83 is offered, once, and opens PG-83 with the hidden_condition kind", () => {
    const opened: Array<[string, unknown]> = [];
    const act = { ...NO_ACTIONS, open: (s: string, init?: unknown) => void opened.push([s, init]) } as never;
    const start = (role: string, extra: Partial<PageData> = {}) => live(role, { ...asRole(role), ...extra }, { act });
    expect(start("owner_admin").pgHcStart).toBe(true);
    expect(start("general_contractor").pgHcStart).toBe(true);
    for (const role of ["project_manager", "estimator"]) expect(start(role).pgHcStart).toBe(false);
    (start("general_contractor").pgHcGo as () => void)();
    expect(opened[0]![0]).toBe("co");
    expect(opened[0]![1]).toMatchObject({ f: { kind: "hidden_condition", l0t: "Replace what was found: 3 sheets of soft decking, Main roof", l0q: "3 sheets" } });
    // An open or priced request from it ends the offer; a returned or withdrawn one does not.
    const from = (status: ChangeRequestView["status"], price: ChangeRequestView["price"] = "unknown") => ({ changes: { changeRequests: [reqView({ kind: "hidden_condition", hiddenConditionId: HC_ID, status, price })] } });
    expect(start("owner_admin", from("open"))).toMatchObject({ pgHcStart: false, pgHcHasStarted: true, pgHcStarted: "A change request was started from this." });
    expect(start("owner_admin", { ...from("priced", { versionId: "v3", state: "draft" }), changeOrders: ORDERS([ver({ state: "draft" })]) })).toMatchObject({ pgHcHasStarted: true, pgHcStarted: "Change order v3 was started from this." });
    for (const s of ["returned", "withdrawn"] as const) expect(start("owner_admin", from(s))).toMatchObject({ pgHcStart: true, pgHcHasStarted: false });
  });

  it("offers PG-83 the hidden_condition kind only while a hidden condition exists, and the entry only where the server says so", () => {
    const kinds = (v: Record<string, unknown>) => rowsOf(v, "pgCoKinds").map((k) => k.label);
    expect(kinds(live("owner_admin"))).toEqual(["Scope", "Credit", "Hidden condition"]);
    expect(kinds(live("owner_admin", { hidden: hidden(null) }))).toEqual(["Scope", "Credit"]);
    expect(kinds(live("owner_admin", { hidden: "denied" }))).toEqual(["Scope", "Credit"]);
    expect(live("owner_admin", { hidden: hidden(null) }).pgHcAdd).toBe(true);
    expect(live("owner_admin").pgHcAdd).toBe(false);
    expect(live("owner_admin", { hidden: hidden(null, false) }).pgHcAdd).toBe(false);
    expect(live("general_contractor", { ...asRole("general_contractor"), hidden: hidden(null, false) }).pgHcAdd).toBe(false);
    expect(live("owner_admin", { hidden: "denied" }).pgHcAdd).toBe(false);
  });

  it("draws the PG-HC sheet with the three kinds, the other-text only for Other, and the job's sections", () => {
    const sheet = (f: Record<string, string>) => live("owner_admin", { hidden: hidden(null) }, { ui: { ...NO_UI, sheet: "hc", f } });
    const v = sheet({ what: "other" });
    expect((v.shp as Record<string, boolean>).PGHC).toBe(true);
    expect(rowsOf(v, "pgHcWhats").map((o) => o.label)).toEqual(["Soft decking", "Extra layer", "Other"]);
    expect(v.pgHcOther).toBe(true);
    expect(sheet({ what: "soft_decking" }).pgHcOther).toBe(false);
    expect(rowsOf(v, "pgHcWheres").map((o) => o.label)).toEqual(["Main roof"]);
    expect(v.pgHcTitle).toBe("Add what the crew found · P-2001");
  });

  it("lists the job's uploaded inspection and decking photos in the PG-HC sheet, newest first, none chosen, each toggling into the sheet's field; with none uploaded it says so and Record is off", () => {
    const fields: Array<[string, string]> = [];
    const act = { ...NO_ACTIONS, field: (k: string, v: string) => fields.push([k, v]) };
    const photos = [
      { id: "p-old", stage: "inspection", state: "uploaded", by: "A", at: "2026-12-01T16:00:00Z" },
      { id: "p-new", stage: "decking_repairs", state: "uploaded", by: "A", at: "2026-12-05T16:30:00Z" },
      { id: "p-phone", stage: "inspection", state: "on phone", by: "A", at: "2026-12-06T10:00:00Z" },
      { id: "p-other", stage: "finished_cleanup", state: "uploaded", by: "A", at: "2026-12-07T10:00:00Z" },
    ];
    const sheet = (f: Record<string, string>, ph: unknown[] = photos, more: Partial<UiState> = {}) =>
      live("owner_admin", { hidden: hidden(null), overview: overview(ph) }, { act, ui: { ...NO_UI, sheet: "hc", f, ...more } });
    const v = sheet({});
    const hp = v.hcPhotos as Record<string, any>;
    expect(hp).toMatchObject({ on: true, legend: "Photos of what the crew found", none: false, err: "" });
    expect(hp.rows.map((r: any) => [r.id, r.label, r.checked])).toEqual([
      ["p-new", "Decking and repairs photo, taken Dec 5, 2026, 10:30 am", false],
      ["p-old", "Inspection photo, taken Dec 1, 2026, 10:00 am", false],
    ]);
    expect(v.pgSaveOff).toBe(false);
    hp.rows[1].pick();
    expect(fields).toEqual([["photos", "p-old"]]);
    const two = sheet({ photos: "p-old" }).hcPhotos as Record<string, any>;
    expect(two.rows.map((r: any) => r.checked)).toEqual([false, true]);
    two.rows[0].pick();
    two.rows[1].pick();
    expect(fields.slice(1)).toEqual([["photos", "p-old,p-new"], ["photos", ""]]);
    expect((sheet({}, photos, { err: { photos: "Choose at least one photo of it." } }).hcPhotos as Record<string, any>).err).toBe("Choose at least one photo of it.");
    const empty = sheet({}, [photos[2], photos[3]]);
    expect(empty.hcPhotos).toMatchObject({ on: true, none: true, noneText: "Add at least one photo of it first. The crew phone takes the photos of the job.", rows: [] });
    expect(empty.pgSaveOff).toBe(false);
    expect(live("owner_admin", { hidden: hidden(null) }).hcPhotos).toEqual({ on: false });
    // Drawn into the sheet by the page, not by the generated markup: no CSS class is added and the words are whole sentences.
    const src = read("app/pages/project/production/hc-photos.tsx");
    expect(src).not.toMatch(/className="(?!kit-|sv-)/);
  });

  it("sets every key the page reads in every state, for every role", () => {
    const states: Array<[string, (r: string) => Record<string, unknown>]> = [
      ["hidden", (r) => live(r, asRole(r))],
      ["hidden alone", (r) => live(r, { ...asRole(r), changes: "denied" })],
      ["none", (r) => live(r, { ...asRole(r), hidden: hidden(null) })],
      ["sheet hc with photos", (r) => live(r, { ...asRole(r), hidden: hidden(null), overview: overview([{ id: "p1", stage: "inspection", state: "uploaded", by: "A", at: AT }]) }, { ui: { ...NO_UI, sheet: "hc", f: { photos: "p1" } } })],
      ["sheet hc", (r) => live(r, { ...asRole(r), hidden: hidden(null) }, { ui: { ...NO_UI, sheet: "hc", f: {} } })],
      ["sheet up", (r) => live(r, { ...asRole(r), changeOrders: ORDERS([ver()]) }, { ui: { ...NO_UI, sheet: "up", entId: "v3", f: {} } })],
      ["sheet ap", (r) => live(r, { ...asRole(r), changeOrders: ORDERS([ver()]) }, { ui: { ...NO_UI, sheet: "ap", entId: "v3", apply: { state: "ready", message: "", revision: 4, until: "2027-01-05" }, f: {} } })],
      ["applied", (r) => live(r, { ...asRole(r), changeOrders: ORDERS([ver({ state: "accepted" })]) })],
    ];
    const missing: string[] = [];
    for (const [name, make] of states) for (const r of ROLES) {
      const v = make(r);
      for (const k of PAGE_KEYS) if (!(k in v) && !k.startsWith("$")) missing.push(`${name}/${r}: ${k}`);
      expect(() => renderToStaticMarkup(Page(v) as never), `${name}/${r}`).not.toThrow();
      expect(() => renderToStaticMarkup(PageAfter(v) as never), `${name}/${r}`).not.toThrow();
    }
    expect([...new Set(missing)]).toEqual([]);
  });

  it("reads the current, non-superseded hidden condition", () => {
    const old = hcRow({ id: "old" });
    const next = hcRow({ id: "new", supersedesId: "old", sheets: 5 });
    const h = { hiddenCondition: { current: { known: true as const, value: next }, history: [old, next] }, may: { reportHidden: true } };
    expect(currentHidden(h)?.id).toBe("new");
    expect(currentHidden("loading")).toBeNull();
    expect(currentHidden(hidden(null))).toBeNull();
  });
});

describe("what the hidden condition sends", () => {
  const calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
  const answer = (...replies: Array<{ status: number; json: unknown }>) => {
    let i = 0;
    vi.stubGlobal("fetch", async (path: string, init: { method: string; body?: unknown; headers?: Record<string, string> }) => {
      calls.push({ method: init.method, path, body: typeof init.body === "string" ? JSON.parse(init.body) : { bytes: init.body, headers: init.headers } });
      const r = replies[Math.min(i++, replies.length - 1)]!;
      return { ok: r.status < 400, status: r.status, text: async () => JSON.stringify(r.json) };
    });
  };
  afterEach(() => {
    calls.length = 0;
    vi.unstubAllGlobals();
  });
  const env = (ui: Partial<UiState>, d: Partial<PageData> = {}): SaveEnv => ({ jobId: JOB, ui: { ...NO_UI, ...ui }, data: data(d), today: "2026-12-11", key: "key-12345678", role: "owner_admin", me: { userId: OWNER_ID, name: "Wren Tester" } });
  const photos = [
    { id: "p-old", stage: "inspection", state: "uploaded", by: "A", at: "2026-12-01T10:00:00Z" },
    { id: "p-new", stage: "decking_repairs", state: "uploaded", by: "A", at: "2026-12-05T10:00:00Z" },
    { id: "p-phone", stage: "inspection", state: "on phone", by: "A", at: "2026-12-06T10:00:00Z" },
    { id: "p-other", stage: "finished_cleanup", state: "uploaded", by: "A", at: "2026-12-07T10:00:00Z" },
  ];

  it("sends the kind, the sheets, the section and only the photos the person chose, never one he did not, and no price", async () => {
    answer({ status: 201, json: {} });
    const d = { overview: overview(photos), hidden: hidden(null) };
    expect(eligiblePhotos(d.overview).map((p) => p.id)).toEqual(["p-new", "p-old"]);
    expect(chosenIds("a,,b")).toEqual(["a", "b"]);
    expect(chosenIds(undefined)).toEqual([]);
    // Two are eligible, one is chosen: one is sent (the job's other photo is not attached for him).
    const o = await runHcSave(env({ sheet: "hc", f: { what: "soft_decking", n: "3", where: SECTION, photos: "p-old" } }, d));
    expect(o).toEqual({ done: true, notice: "What the crew found is recorded." });
    expect(calls[0]).toMatchObject({ method: "POST", path: `/api/projects/${JOB}/inspection/hidden-condition`, body: { what: "soft_decking", sheets: 3, sectionId: SECTION, photoIds: ["p-old"] } });
    expect(JSON.stringify(calls[0]!.body)).not.toMatch(/price|cents|amount/i);
    // Both chosen: both, newest first. A chosen id that is on a phone, in another stage or not on the job is dropped.
    await runHcSave(env({ sheet: "hc", f: { what: "other", other: " Rotted fascia ", n: "2", where: SECTION, photos: "p-old,p-phone,p-other,p-gone,p-new" } }, d));
    expect(calls[1]!.body).toMatchObject({ what: "other", note: "Rotted fascia", sheets: 2, photoIds: ["p-new", "p-old"] });
  });

  it("refuses a missing kind, other-text, count or place, and more than 20 photos, before any request; no photo is the server's warning, not a stop", async () => {
    const d = { overview: overview(photos), hidden: hidden(null) };
    const bad = await runHcSave(env({ sheet: "hc", f: { what: "other", n: "0" } }, d));
    expect(bad).toEqual({ done: false, err: { other: "Say what it is.", n: "Enter how many sheets, as a whole number like 2.", where: "Choose where." } });
    expect(await runHcSave(env({ sheet: "hc", f: {} }, d))).toMatchObject({ done: false, err: { what: "Choose what was found." } });
    const many = Array.from({ length: 21 }, (_v, i) => ({ id: `q${i}`, stage: "inspection", state: "uploaded", by: "A", at: `2026-12-01T10:${String(i).padStart(2, "0")}:00Z` }));
    expect(await runHcSave(env({ sheet: "hc", f: { what: "soft_decking", n: "3", where: SECTION, photos: many.map((p) => p.id).join(",") } }, { overview: overview(many), hidden: hidden(null) }))).toEqual({ done: false, err: { photos: "Choose 20 photos or fewer." } });
    expect(calls).toEqual([]);
  });

  it("sends no photo as it is: the first press shows the server's warning, the next press on the same sheet acknowledges it and records", async () => {
    const warning = { key: "inspection.hidden_condition_without_photo", text: "A hidden condition is normally reported with at least one photo of it, and this one has none.", values: {}, fingerprint: "fp-hc", acknowledged: null };
    answer({ status: 409, json: { error: "acknowledge_required", message: warning.text, warnings: [warning] } }, { status: 201, json: {} });
    const sheet = env({ sheet: "hc", f: { what: "soft_decking", n: "3", where: SECTION, photos: "" } }, { overview: overview([]), hidden: hidden(null) });
    const first = await runHcSave(sheet);
    expect(first).toEqual({ done: false, msg: `${warning.text} Press Record again to record it as it is.` });
    expect(calls[0]!.body).toMatchObject({ what: "soft_decking", sheets: 3, photoIds: [] });
    expect(calls[0]!.body).not.toHaveProperty("acknowledge");
    expect(await runHcSave(sheet)).toEqual({ done: true, notice: "What the crew found is recorded." });
    expect(calls[1]!.body).toMatchObject({ photoIds: [], acknowledge: ["fp-hc"] });
  });

  it("sends a hidden_condition request with the current hidden condition's id, and never without one", async () => {
    answer({ status: 201, json: {} });
    const f = { n: "1", kind: "hidden_condition", reason: "Cruz found soft decking.", mid: "no", l0t: "Replace soft decking", l0q: "3 sheets" };
    expect(await runCoSave(env({ sheet: "co", f }))).toMatchObject({ done: true });
    expect(calls[0]!.body).toMatchObject({ kind: "hidden_condition", hiddenConditionId: HC_ID, lines: [{ text: "Replace soft decking", quantity: 3, unit: "sheets" }] });
    expect(calls[0]!.body.lines).toEqual([{ text: "Replace soft decking", quantity: 3, unit: "sheets" }]);
    calls.length = 0;
    const none = await runCoSave(env({ sheet: "co", f }, { hidden: hidden(null) }));
    expect(none).toMatchObject({ done: false, err: { kind: "Choose the kind." } });
    expect(calls).toEqual([]);
    await runCoSave(env({ sheet: "co", f: { ...f, kind: "scope" } }));
    expect(calls[0]!.body).not.toHaveProperty("hiddenConditionId");
  });
});

describe("the signed form and the apply", () => {
  const calls: Array<{ method: string; path: string; headers?: Record<string, string>; body: unknown }> = [];
  const answer = (...replies: Array<{ status: number; json: unknown }>) => {
    let i = 0;
    vi.stubGlobal("fetch", async (path: string, init: { method: string; body?: unknown; headers?: Record<string, string> }) => {
      calls.push({ method: init.method, path, headers: init.headers, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
      const r = replies[Math.min(i++, replies.length - 1)]!;
      return { ok: r.status < 400, status: r.status, text: async () => JSON.stringify(r.json) };
    });
  };
  afterEach(() => {
    calls.length = 0;
    vi.unstubAllGlobals();
  });
  const env = (ui: Partial<UiState>, d: Partial<PageData> = {}): SaveEnv => ({ jobId: JOB, ui: { ...NO_UI, ...ui }, data: data(d), today: "2026-12-11", key: "key-12345678", role: "owner_admin", me: { userId: OWNER_ID, name: "Wren Tester" } });
  const pdf = (name = "signed.pdf", size = 2000) => ({ name, type: "application/pdf", size, arrayBuffer: async () => new TextEncoder().encode("%PDF-1.4 synthetic").buffer as ArrayBuffer });
  const owner = (changes: ChangeOrdersBody["changes"], ui: Partial<UiState> = {}) => live("owner_admin", { changeOrders: ORDERS(changes) }, { ui: { ...NO_UI, ...ui } });

  const NOTE = "No signed form is on file for this change order. You can still apply it: you will be asked to acknowledge that none was on file.";
  it("offers the upload and Apply to the Owner on an approved change order: Apply is on, and with no signed form the card says so (Carson, 2026-12-16; D113.10 lifted)", () => {
    expect(NO_SIGNED_FORM()).toBe(NOTE);
    const v = owner([ver()]);
    expect(rowsOf(v, "pgCoCards")[0]).toMatchObject({ canUpload: true, canApply: true, applyOff: false, hasApplyWhy: true, applyWhy: [{ t: NOTE }], hasSigned: false });
    const filed = owner([ver({ returnFiles: [{ id: "f1", method: "pdf_returned", createdAt: AT }] })]);
    expect(rowsOf(filed, "pgCoCards")[0]).toMatchObject({ canUpload: true, canApply: true, applyOff: false, hasApplyWhy: false, applyWhy: [], hasSigned: true, signed: "Signed form recorded Dec 10, 2026 · Signed PDF returned" });
    // Not on a draft, a returned or accepted one, or one that a newer version superseded; never for anyone but the Owner.
    for (const state of ["draft", "returned", "accepted"]) expect(rowsOf(owner([ver({ state })]), "pgCoCards")[0]).toMatchObject({ canUpload: false, canApply: false });
    const old = rowsOf(owner([ver(), ver({ versionId: "v4", number: 4, state: "draft" })]), "pgCoCards").find((c) => c.head === "Change order v3");
    expect(old).toMatchObject({ canUpload: false, canApply: false });
    for (const role of ["general_contractor", "project_manager", "estimator"]) {
      const v2 = live(role, { ...asRole(role), changes: { changeRequests: [reqView({ status: "priced", price: { versionId: "v3", state: "approved" } })] } });
      for (const c of rowsOf(v2, "pgCoCards")) expect(c).toMatchObject({ canUpload: false, canApply: false, hasSigned: false });
    }
    expect(applyCard({ owner: true, online: false, superseded: false, ver: ver(), why: "w", act: NO_ACTIONS, dayOf: (x) => x })).toMatchObject({ upOff: true, applyOff: true, applyWhy: [{ t: NOTE }, { t: "Applying needs a connection." }] });
  });

  it("draws PG-85 with the three ways and the chosen file, and PG-86 with the version's own figures and no sample", () => {
    const up = owner([ver()], { sheet: "up", entId: "v3", f: { how: "pdf_returned" }, file: pdf("form.pdf", 2048) });
    expect((up.shp as Record<string, boolean>).PG85).toBe(true);
    expect(up.pgSgH).toBe("Upload the signed form · change order v3");
    expect(rowsOf(up, "pgHows").map((h) => [h.label, h.pressed])).toEqual([["Signed PDF returned", "true"], ["Photo of the signed form", "false"], ["Paper signed in person", "false"]]);
    expect(up).toMatchObject({ pgFileName: "form.pdf · 2 KB", pgFileHint: true });
    const ap = owner([ver({ returnFiles: [{ id: "f1", method: "pdf_returned", createdAt: AT }] })], { sheet: "ap", entId: "v3", apply: { state: "ready", message: "", revision: 4, until: "2027-01-05" } });
    expect((ap.shp as Record<string, boolean>).PG86).toBe(true);
    expect(ap).toMatchObject({ pgApH: "Apply change order v3 · P-2001", pgApVer: "Change order v3, amends v2", pgApOld: "$10,000.00", pgApChg: "+$1,200.00", pgApNew: "$11,200.00", pgApUntil: "Price valid until Jan 5, 2027, set when it was approved.", pgApOff: false, pgApBlocked: false, pgApBlocks: [], pgApLabel: "Apply" });
    const none = owner([ver()], { sheet: "ap", entId: "v3", apply: { state: "ready", message: "", revision: 4, until: null } });
    expect(none).toMatchObject({ pgApUntil: "No valid-until date on this version.", pgApOff: false, pgApBlocked: true, pgApBlocks: [{ t: NOTE }] });
    // Apply is off only while the sheet reads the version or is busy; the press itself answers offline in words (save.ts press).
    expect(owner([ver()], { sheet: "ap", entId: "v3", apply: { state: "loading", message: "", revision: 0, until: null } }).pgApOff).toBe(true);
    expect(owner([ver()], { sheet: "ap", entId: "v3", busy: true, apply: { state: "ready", message: "", revision: 4, until: null } })).toMatchObject({ pgApOff: true, pgApLabel: "Applying…" });
    // After the server asked: its sentences replace the note, and the button acknowledges (Apply on, reasons as warnings).
    const asked = [
      { key: "change_order.accept_job_closed", text: "Rule: a change order is accepted while the job is open. The job is closed.", values: {}, fingerprint: "f".repeat(64), acknowledged: null },
      { key: "change_order.accept_without_signed_copy", text: "Rule: a change order is accepted on the customer's returned signed copy. None is on file.", values: {}, fingerprint: "e".repeat(64), acknowledged: { by: "Wren Tester", at: "2026-12-16T10:00:00.000Z" } },
    ];
    const warned = owner([ver()], { sheet: "ap", entId: "v3", apply: { state: "ready", message: "", revision: 4, until: null, warnings: asked } });
    expect(warned).toMatchObject({ pgApOff: false, pgApBlocked: true, pgApBlocks: [{ t: asked[0]!.text }], pgApLabel: "Acknowledge and apply" });
    const text = textOf(ap);
    expect(text).not.toMatch(/ridge vent|Jaran|Carson|\b42 ft\b/);
  });

  it("uploads the signed form's own bytes with its type, hash and way; a press on the Apply sheet asks the server, shows its warnings, and the next press acknowledges them", async () => {
    answer({ status: 201, json: { file: { id: "f1" } } });
    const d = { changeOrders: ORDERS([ver()]) };
    const up = await runApplySave(env({ sheet: "up", entId: "v3", f: { how: "pdf_returned" }, file: pdf() }, d));
    expect(up).toEqual({ done: true, notice: "Signed form recorded for change order v3." });
    expect(calls[0]).toMatchObject({ method: "POST", path: "/api/quote-versions/v3/change-return-files" });
    expect(calls[0]!.headers).toMatchObject({ "content-type": "application/pdf", "x-rooftec-method": "pdf_returned", "x-rooftec-idempotency-key": "key-12345678" });
    expect(calls[0]!.headers!["x-rooftec-sha256"]).toMatch(/^[0-9a-f]{64}$/);
    calls.length = 0;
    const files = [{ id: "f1", method: "pdf_returned", createdAt: AT }, { id: "f2", method: "field_form_photo", createdAt: AT }];
    const ready = { state: "ready" as const, message: "", revision: 4, until: "2027-01-05" };
    const withFiles = { changeOrders: ORDERS([ver({ returnFiles: files })]) };
    const warning = { key: "change_order.accept_job_closed", text: "Rule: the job is closed.", values: { versionNumber: 3 }, fingerprint: "a".repeat(64), acknowledged: null };
    answer({ status: 409, json: { error: "acknowledge_required", message: warning.text, warnings: [warning] } }, { status: 200, json: { version: { state: "accepted" } } });
    const first = await runApplySave(env({ sheet: "ap", entId: "v3", apply: ready }, withFiles));
    expect(first).toEqual({ done: false, warnings: [warning] });
    expect(calls[0]).toMatchObject({ method: "POST", path: "/api/quote-versions/v3/accept", body: { revision: 4, idempotencyKey: "key-12345678", returnFileId: "f2" } });
    expect(calls[0]!.body).not.toHaveProperty("acknowledge");
    const second = await runApplySave(env({ sheet: "ap", entId: "v3", apply: { ...ready, warnings: [warning] } }, withFiles));
    expect(second).toEqual({ done: true, notice: "Change order v3 applied." });
    expect(calls[1]!.body).toMatchObject({ revision: 4, idempotencyKey: "key-12345678", returnFileId: "f2", acknowledge: [warning.fingerprint] });
    // Any other 409 is the page's: the sentence, a new read, the sheet closed.
    calls.length = 0;
    answer({ status: 409, json: { error: "stale_revision", message: "This record changed since you read it." } });
    expect(await runApplySave(env({ sheet: "ap", entId: "v3", apply: ready }, withFiles))).toEqual({ done: false, msg: "This record changed since you read it.", reload: true, close: true });
  });

  it("refuses an upload with no file, no way, a wrong type or too large a file or no read, and an apply with no read, before any request", async () => {
    const d = { changeOrders: ORDERS([ver()]) };
    expect(await runApplySave(env({ sheet: "up", entId: "v3", f: {} }, d))).toEqual({ done: false, err: { file: "Choose the signed form.", how: "Choose how it came back." } });
    expect(await runApplySave(env({ sheet: "up", entId: "v3", f: { how: "pdf_returned" }, file: { ...pdf("a.txt"), type: "text/plain" } }, d))).toEqual({ done: false, err: { file: "A PDF, JPEG or PNG." } });
    expect(await runApplySave(env({ sheet: "up", entId: "v3", f: { how: "pdf_returned" }, file: pdf("big.pdf", 50_000_001) }, d))).toEqual({ done: false, err: { file: "The file is over 50 MB. Choose a smaller one." } });
    expect(await runApplySave(env({ sheet: "ap", entId: "v3", apply: { state: "loading", message: "", revision: 0, until: null } }, d))).toEqual({ done: false, msg: "The change order was not read, so nothing was saved." });
    expect(await runApplySave(env({ sheet: "up", entId: "gone", f: { how: "pdf_returned" }, file: pdf() }, d))).toMatchObject({ done: false, reload: true });
    expect(calls).toEqual([]);
    expect(mediaTypeOf({ name: "photo.JPG", type: "" })).toBe("image/jpeg");
  });

  it("closes the upload sheet with the server's sentence when the record moved, and reads the apply sheet's version", async () => {
    answer({ status: 409, json: { code: "superseded", message: "Version 3 has a newer version; it cannot take a signed form." } });
    const o = await runApplySave(env({ sheet: "up", entId: "v3", f: { how: "pdf_returned" }, file: pdf() }, { changeOrders: ORDERS([ver()]) }));
    expect(o).toEqual({ done: false, msg: "Version 3 has a newer version; it cannot take a signed form.", reload: true, close: true });
    calls.length = 0;
    answer({ status: 200, json: { version: { revision: 7, validUntil: { known: true, value: "2027-01-05" } } } });
    expect(await loadApply("v3")).toEqual({ state: "ready", message: "", warnings: [], revision: 7, until: "2027-01-05" });
    answer({ status: 200, json: { version: { revision: 7, validUntil: { known: false, reason: "unset (CLK-10)" } } } });
    expect((await loadApply("v3")).until).toBeNull();
    answer({ status: 404, json: { message: "Not found." } });
    expect(await loadApply("v3")).toMatchObject({ state: "failed", message: "Not found." });
  });
});

describe("the impact tiles", () => {
  const applied = (n = 4): Partial<PageData> => ({ changeOrders: ORDERS([ver({ versionId: "v3", number: 3, state: "accepted" }), ver({ versionId: "v" + n, number: n, state: "accepted" })]) });
  const tilesOf = (role: string, extra: Partial<PageData> = {}) => rowsOf(live(role, { ...asRole(role), ...extra }), "pgTiles");
  const wo = { headId: "w2", workOrders: [{ id: "w2", number: 2, content: { number: 2, contractVersionNumber: 2, property: "x", sections: [], materials: [], dates: { startsOn: null, endsOn: null }, notes: [] }, createdAt: AT, createdBy: "u", createdByName: "x", contractVersionId: "v2", isHead: true, decisions: [] }] };
  const facts = (...s: string[]) => ({ facts: s.map((status, i) => ({ line: "l" + i, status, code: "ok", source: null, nextAction: null })), allowed: { ok: true }, factsSha256: "x", current: {}, signoffs: [], changedSinceSignoff: [] }) as never;

  it("reads the newest applied change order, or says none was applied once the reads are back", () => {
    expect(appliedChange(data(applied()))).toEqual({ applied: true, number: 4 });
    expect(appliedChange(data({ changeOrders: ORDERS([ver()]) }))).toEqual({ applied: false, number: null });
    const none = live("owner_admin");
    expect(none).toMatchObject({ pgTilesOn: false, pgTilesNone: true, pgTiles: [] });
    // Reads that are not back claim nothing.
    expect(live("owner_admin", { changeOrders: "loading" })).toMatchObject({ pgTilesOn: false, pgTilesNone: false });
    expect(live("owner_admin", { changes: "loading" })).toMatchObject({ pgTilesNone: false });
  });

  it("draws five tiles for the Owner, each from a real record or as 'Check … against change order vN', with no design sample", () => {
    const tiles = tilesOf("owner_admin", { ...applied(), workOrders: wo, readiness: facts("ready", "not_ready", "unknown") });
    expect(tiles.map((x) => x.k)).toEqual(["Materials", "Crew", "Dates", "Readiness", "Invoices"]);
    expect(tiles.map((x) => x.t)).toEqual([
      "Check the order against change order v4.",
      "A new work order is needed: work order v2 was made from contract v2.",
      "Check the install dates against change order v4.",
      "2 of 3 readiness lines are not ready.",
      "Check the invoices against change order v4.",
    ]);
    expect(tiles.map((x) => x.whoLine)).toEqual(["Who acts on it: the General contractor", "Who acts on it: the Owner or the General contractor", "Who acts on it: the Owner or the General contractor", "Who acts on it: the Owner", "Who acts on it: the Owner"]);
    expect(tiles[0]).toMatchObject({ isLink: true, href: `/projects/${JOB}/materials` });
    const made = tilesOf("owner_admin", { ...applied(), workOrders: { ...wo, workOrders: [{ ...wo.workOrders[0]!, content: { ...wo.workOrders[0]!.content, contractVersionNumber: 4 } }] }, readiness: facts("ready") });
    expect(made[1]!.t).toBe("Work order v2 is made from contract v4, which holds this change.");
    expect(made[3]!.t).toBe("Every readiness line is ready.");
    expect(textOf(tiles)).not.toMatch(/ridge vent|\b42 ft\b|Jaran|Carson|roof vents/);
    expect(textOf(tilesOf("owner_admin", applied()))).toContain("Check the work order against change order v4.");
    expect(tilesOf("owner_admin", { ...applied(), workOrders: { headId: null, workOrders: [] } })[1]!.t).toBe("No work order is published yet.");
  });

  it("draws the tiles for the others from the request read, without a number or an amount, and none of Invoices", () => {
    const applied2: Partial<PageData> = { changeOrders: "denied", changes: { changeRequests: [reqView({ status: "priced", price: { versionId: "v3", state: "accepted" } })] } };
    const gc = tilesOf("general_contractor", applied2);
    expect(gc.map((x) => x.k)).toEqual(["Materials", "Crew", "Dates", "Readiness"]);
    expect(gc[0]!.t).toBe("Check the order against the applied change order.");
    expect(tilesOf("estimator", applied2).map((x) => x.k)).toEqual(["Materials", "Crew", "Dates"]);
    expect(textOf(gc)).not.toContain("$");
    expect(impactTiles({ role: "project_manager", data: data(applied2), act: NO_ACTIONS, tabHref: (k) => "/" + k, mayOpen: () => false }).pgTiles).toHaveLength(4);
    const shut = impactTiles({ role: "owner_admin", data: data({ ...applied(), levels: { ...LEVELS, materials: "none", payments: "none" } }), act: NO_ACTIONS, tabHref: (k) => "/" + k, mayOpen: (k) => k !== "materials" && k !== "payments" });
    expect((shut.pgTiles as Array<Record<string, unknown>>)[0]).toMatchObject({ isLink: false, btn: false, href: "" });
  });

  it("holds no hard-coded design literal in the page's own code", () => {
    const dir = "app/pages/project/production/";
    const all = readdirSync(new URL(`../../${dir}`, import.meta.url)).filter((f) => /\.tsx?$/.test(f)).map((f) => read(dir + f)).join("\n");
    expect(all).not.toMatch(/ridge vent|42 ft ridge|roof vents ordered|Add 42/i);
    expect(all).not.toMatch(/from "[^"]*(ui\/legacy|fixtures\/canvas|app\/sample|\/sample\/)/);
  });
});

describe("in Español", () => {
  const W = makeWords({ en, es }, rules as never);
  const spanish = (x: string) => W.translate(x, "es");
  /** The value drawn as the page draws it (a text hole in a paragraph) and walked by the shell: what the person reads, one string for each text segment. */
  const read = (v: unknown): string[] => {
    const doc = new FDoc(`<div data-sh-words>${renderToStaticMarkup(createElement("p", { className: "kit-p" }, I(v)))}</div>`);
    walkWords(doc as unknown as Document, W, "es");
    return doc.texts().filter((x) => x.trim());
  };
  const ENGLISH = /\b(sheets?|soft decking|extra layer|photos?|recorded|reported|prices|unknown|scope change|counted|change order|hidden-condition|replace what|found)\b/i;

  it("reads the Hidden condition card whole in Español, for every kind, count and place, with the PRC-10 sentence as its own line", () => {
    const owner = read(live("owner_admin").pgHcText);
    expect(owner).toEqual(["Cruz Crew registró 3 láminas de tablero blando, Main roof con 2 fotos.", "Los precios de condiciones ocultas se desconocen (PRC-10), así que esto necesita una orden de cambio."]);
    expect(read(live("general_contractor", asRole("general_contractor")).pgHcText)).toEqual(["Cambio de alcance: 3 láminas de tablero blando, Main roof."]);
    const left: string[] = [];
    for (const role of ROLES) for (const what of ["soft_decking", "extra_layer", "other"] as const) for (const sheets of [null, 1, 3]) for (const where of [SECTION, null]) for (const photos of [1, 2]) {
      const row = hcRow({ what, sheets, sectionId: where, note: what === "other" ? "Rotted fascia" : null, photos: hcRow().photos.slice(0, photos) });
      const v = live(role, { ...asRole(role), hidden: hidden(row) }).pgHcText;
      const shown = read(v);
      expect(shown.length, `${role}/${what}/${sheets}/${where}`).toBe(role === "general_contractor" ? 1 : 2);
      // Typed text (the note "Rotted fascia", the place "Main roof", the person's name) stays as typed; every word of the page's own is Español.
      for (const line of shown) if (ENGLISH.test(line.replace(/Rotted fascia|Main roof|Cruz Crew|\(PRC-10\)/g, ""))) left.push(`${role}/${what}/${sheets}/${where}/${photos}: ${line}`);
    }
    expect(left).toEqual([]);
    // The kinds and counts read as words: lámina in the singular, "sin contar" for a count not taken.
    const one = read(live("owner_admin", { hidden: hidden(hcRow({ what: "extra_layer", sheets: 1, photos: hcRow().photos.slice(0, 1) })) }).pgHcText);
    expect(one[0]).toBe("Cruz Crew registró 1 lámina de capa extra, Main roof con 1 foto.");
    expect(read(live("owner_admin", { hidden: hidden(hcRow({ sheets: null })) }).pgHcText)[0]).toBe("Cruz Crew registró tablero blando, Main roof, láminas sin contar con 2 fotos.");
    expect(read(live("owner_admin", { hidden: hidden(hcRow({ what: "other", note: "Rotted fascia", sheets: 2 })) }).pgHcText)[0]).toBe("Cruz Crew registró 2 láminas de Rotted fascia, Main roof con 2 fotos.");
  });

  it("writes PG-83's prefilled reason and line in the viewer's language, the same English when he has none", () => {
    for (const [role, l0q] of [["owner_admin", undefined], ["general_contractor", "3 láminas"]] as const) {
      const opened: Array<[string, unknown]> = [];
      const act = { ...NO_ACTIONS, open: (s: string, init?: unknown) => void opened.push([s, init]) } as never;
      const run = (more: Partial<ProductionInput>) => (live(role, asRole(role), { act, ...more }).pgHcGo as () => void)();
      run({ tr: spanish });
      const f = (opened[0]![1] as { f: Record<string, string> }).f;
      expect(f.reason).toBe("Cruz Crew informó que encontró 3 láminas de tablero blando, Main roof.");
      expect(f.l0t).toBe("Reemplazar lo encontrado: 3 láminas de tablero blando, Main roof");
      expect(f.l0q).toBe(l0q);
      for (const x of [f.reason!, f.l0t!, f.l0q ?? ""]) expect(x.replace(/Cruz Crew|Main roof/g, ""), x).not.toMatch(ENGLISH);
      run({});
      expect((opened[1]![1] as { f: Record<string, string> }).f).toMatchObject({ reason: "Cruz Crew reported finding 3 sheets of soft decking, Main roof.", l0t: "Replace what was found: 3 sheets of soft decking, Main roof" });
    }
  });

  it("lists the Apply sheet's materials line once, however many items the server names", () => {
    const item = (n: number) => ({ area: "materials", code: "order_line_" + n, subject: "line " + n });
    const impact = [...Array.from({ length: 9 }, (_x, i) => item(i)), { area: "readiness", code: "readiness_cleared", subject: "permit_issued" }, { area: "readiness", code: "readiness_cleared", subject: "permit_issued" }];
    const ap = live("owner_admin", { changeOrders: ORDERS([ver({ returnFiles: [{ id: "f1", method: "pdf_returned", createdAt: AT }] })], impact) }, { ui: { ...NO_UI, sheet: "ap", entId: "v3", apply: { state: "ready", message: "", revision: 4, until: null } } });
    expect(rowsOf(ap, "pgApImpact").map((r) => r.t)).toEqual(["Materials: check the order against the new lines.", "Readiness: re-check the permit issued line before sign-off."]);
  });
});
