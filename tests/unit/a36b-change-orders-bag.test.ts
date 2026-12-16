import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeWords } from "../../app/lib/words";
import { NO_ACTIONS, productionBag, type ProductionInput } from "../../app/pages/project/production/bag";
import { changeReads, type ChangeOrdersBody, type ChangeRequestView } from "../../app/pages/project/production/co-data";
import { centsToDollars, dollarsToCents, loadApproval, parseQuantity, runCoSave, runRequestWithdraw, signedCents } from "../../app/pages/project/production/co-save";
import { LOADING, type PageData } from "../../app/pages/project/production/data";
import type { SaveEnv } from "../../app/pages/project/production/save";
import { NO_UI, type UiState } from "../../app/pages/project/production/ui";
import { wordKey } from "../../app/pages/project/production/words";
import { walkWords } from "../../app/shell/words";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Production";
import { I } from "../../app/ui/runtime";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { FDoc } from "../support/fake-dom";
// @ts-expect-error: plain JavaScript module without type declarations
import { sampleSentinels } from "../../scripts/words-check.mjs";

// A36b PR 3: the Change orders card of the Production page, through approval. Synthetic data only; nothing below is a design sample or a real job.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const page = read("app/ui/generated/_pages/Project-Production.tsx");
const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
const PAGE_KEYS = keysOf(page.slice(page.indexOf("export function PageBody(")));

const JOB = "11111111-1111-1111-1111-111111111111";
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const overview = { step: { id: "install", label: "Install", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Confirm the install date", on: "2026-12-20" } }, sections: [], funding: "cash", lien: { known: false, deadline: null, label: "unknown", basis: null } } as never;
const LEVELS: Record<string, string> = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };
const AT = "2026-12-10T18:00:00.000Z";
const GC_ID = "u-gc";
const OWNER_ID = "u-owner";

const reqView = (over: Partial<ChangeRequestView> = {}): ChangeRequestView => ({
  id: "r1", kind: "scope", reason: "The customer wants a skylight flashed.", midInstall: false, status: "open", price: "unknown", costsWithheld: false,
  lines: [{ text: "Flash the skylight", quantity: 42, unit: "ft", costCents: "12000" }, { text: "Extra underlayment", quantity: null, unit: null, costCents: null }],
  returnReason: null, createdBy: GC_ID, createdByName: "Gray Contractor", createdAt: AT, ...over,
});
const ver = (over: Partial<ChangeOrdersBody["changes"][number]> = {}): ChangeOrdersBody["changes"][number] => ({
  versionId: "v3", number: 3, state: "draft", kind: "scope", reason: "The customer wants a skylight flashed.", midInstall: false, oldTotal: "1000000", change: "120000", newTotal: "1120000",
  lines: [{ text: "Flash the skylight", cents: "90000" }, { text: "Extra underlayment", cents: "30000" }], acceptedAt: null, ...over,
});
const ORDERS = (changes: ChangeOrdersBody["changes"] = []): ChangeOrdersBody => ({ root: { versionId: "v2", number: 2, total: "1000000" }, contractVersionId: "v2", contractTotal: "1000000", changes });

const data = (extra: Partial<PageData> = {}): PageData => ({
  ...LOADING, head, overview, levels: LEVELS, access: [{ area: "production", level: "full" }], readAt: new Date("2026-12-12T17:40:00Z"),
  readiness: "denied", schedule: "denied", workOrders: "denied", workDays: "denied", crew: "denied", permit: "denied",
  changes: { changeRequests: [reqView()] }, changeOrders: ORDERS(), assignedToMe: null, ...extra,
});
const live = (role: string, extra: Partial<PageData> = {}, more: Partial<ProductionInput> = {}) =>
  productionBag({ jobId: JOB, role: role as never, data: data(extra), now: null, online: true, act: NO_ACTIONS, me: { userId: role === "owner_admin" ? OWNER_ID : role === "general_contractor" ? GC_ID : "u-other", name: "Wren Tester" }, ...more });
const textOf = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "function" ? undefined : x));
const rowsOf = (v: Record<string, unknown>, k: string) => v[k] as Array<Record<string, unknown>>;
const ROLES = ["owner_admin", "project_manager", "estimator", "general_contractor"];
const gcData = { assignedToMe: true, generalContractors: 2 } as Partial<PageData>;
const asRole = (r: string) => (r === "general_contractor" ? gcData : {});

describe("the card's keys", () => {
  it("sets every key the page reads, with the card filled, for every role", () => {
    const states: Array<[string, (r: string) => Record<string, unknown>]> = [
      ["unpriced", (r) => live(r, asRole(r))],
      ["priced", (r) => live(r, { ...asRole(r), changes: { changeRequests: [reqView({ status: "priced", price: { versionId: "v3", state: "draft" } })] }, changeOrders: ORDERS([ver()]) })],
      ["loading", (r) => live(r, { changes: "loading", changeOrders: "loading" })],
      ["denied", (r) => live(r, { changes: "denied", changeOrders: "denied" })],
      ["sheet co", (r) => live(r, asRole(r), { ui: { ...NO_UI, sheet: "co", f: { n: "2" } } })],
      ["sheet price", (r) => live(r, asRole(r), { ui: { ...NO_UI, sheet: "price", entId: "r1" } })],
    ];
    const missing: string[] = [];
    for (const [name, make] of states) for (const r of ROLES) {
      const v = make(r);
      for (const k of PAGE_KEYS) if (!(k in v) && !k.startsWith("$")) missing.push(`${name}/${r}: ${k}`);
    }
    expect([...new Set(missing)]).toEqual([]);
  });

  it("gives each card, line and sheet row every key the page reads from it", () => {
    const priced = live("owner_admin", { changes: { changeRequests: [reqView({ status: "priced", price: { versionId: "v3", state: "draft" } })] }, changeOrders: ORDERS([ver()]) }, { ui: { ...NO_UI, sheet: "price", entId: "r1" } });
    const block = (from: string, to: string) => page.slice(page.indexOf(from), page.indexOf(to, page.indexOf(from)));
    const used = (src: string, v: string) => [...new Set([...src.matchAll(new RegExp(`\\$${v}\\?\\.([A-Za-z]+)`, "g"))].map((m) => m[1]!))];
    const card = used(block("(v.pgCoCards).map(", "{(v.pgQuick)"), "c");
    expect(card.length).toBeGreaterThan(30);
    for (const k of card) expect(k in rowsOf(priced, "pgCoCards")[0]!, `pgCoCards.${k}`).toBe(true);
    for (const k of used(block("(v.pgCoCards).map(", "{(v.pgQuick)"), "l")) expect(k in rowsOf(priced, "pgCoCards")[0]!.lines![0 as never] || k === "t", `lines.${k}`).toBe(true);
    for (const k of used(block("(v.pgCoLines).map(", "{(v.pgCoErrLines)"), "l")) expect(k in rowsOf(priced, "pgCoLines")[0]!, `pgCoLines.${k}`).toBe(true);
    for (const k of used(block("(v.pgPrLines).map(", "{(v.pgPrErr)"), "l")) expect(k in rowsOf(priced, "pgPrLines")[0]!, `pgPrLines.${k}`).toBe(true);
    for (const k of used(block("(v.pgLin).map(", "<div className={\"pg-prac\""), "v")) expect(k in rowsOf(priced, "pgLin")[0]!, `pgLin.${k}`).toBe(true);
    expect(rowsOf(priced, "pgPrLines").length).toBe(2);
  });

  it("draws the whole page and its sheets to markup for every role, with no design sample and no $0", () => {
    const sentinels = sampleSentinels(read("fixtures/canvas/registry.ts")) as string[];
    for (const r of ROLES) for (const sheet of ["", "co", "price"] as const) {
      const v = live(r, asRole(r), { ui: { ...NO_UI, sheet, entId: "r1", f: { n: "1" } } });
      const html = renderToStaticMarkup(Page(v) as never) + renderToStaticMarkup(PageAfter(v) as never);
      expect(sentinels.filter((s) => html.includes(s) || textOf(v).includes(s)), r).toEqual([]);
      for (const s of ["Carson", "Jaran", "P-1036", "Gabe", "$0.00", "$0 "]) expect(html, `${r}/${sheet}: ${s}`).not.toContain(s);
    }
  });
});

describe("the roles", () => {
  it("offers the start control to the Owner and to the General contractor on a job he may write, and to nobody else", () => {
    expect(live("owner_admin").pgCoPrep).toBe(true);
    expect(live("general_contractor", gcData).pgCoPrep).toBe(true);
    // Two General contractors, and this job not assigned to him; one assigned job of one; the Project manager; Sales.
    expect(live("general_contractor", { assignedToMe: false, generalContractors: 2 }).pgCoPrep).toBe(false);
    expect(live("general_contractor", { assignedToMe: false, generalContractors: 1 }).pgCoPrep).toBe(true);
    expect(live("project_manager").pgCoPrep).toBe(false);
    expect(live("estimator").pgCoPrep).toBe(false);
    // A read that was refused or has not come back offers nothing.
    expect(live("owner_admin", { changes: "denied" }).pgCoPrep).toBe(false);
    expect(live("owner_admin", { changes: "loading" }).pgCoPrep).toBe(false);
  });

  it("asks only the Owner and Admins for the amounts, and every role with the Production read for the requests", () => {
    expect(changeReads("owner_admin", true)).toEqual({ requests: true, orders: true });
    for (const r of ["project_manager", "estimator", "general_contractor", "crew"]) expect(changeReads(r, r !== "crew").orders, r).toBe(false);
    expect(changeReads("crew", false).requests).toBe(false);
  });

  it("gives the General contractor a card of scope only: no amount, no cost, no price control, and the design's sentence", () => {
    const v = live("general_contractor", { ...gcData, changes: { changeRequests: [reqView({ status: "priced", price: { versionId: "v3", state: "draft" } }), reqView({ id: "r2" })] }, changeOrders: "denied" });
    const cards = rowsOf(v, "pgCoCards");
    expect(cards.length).toBe(2);
    for (const c of cards) {
      expect(c.gcScope).toBe("Scope change. No amounts are shown here.");
      expect(c.hasGcScope).toBe(true);
      expect([c.hasTotals, c.hasPriceLine, c.canPrice, c.canApprove, c.canOpen, c.canUpload, c.canApply]).toEqual([false, false, false, false, false, false, false]);
    }
    expect(textOf({ cards, lin: v.pgLin, c: v.pgCoContract, n: v.pgCoPrepNote })).not.toMatch(/\$|cost \d|cost not|price unknown/);
    expect(v.pgCoContract).toBe("");
    // His own open request has the one control he is given: take it back.
    expect(cards[1]!.canReturn).toBe(true);
    expect(cards[1]!.retLabel).toBe("Withdraw request…");
    expect(cards[1]!.canApprove).toBe(false);
  });

  it("gives the Project manager and Sales the scope to read, and no control", () => {
    for (const r of ["project_manager", "estimator"]) {
      const v = live(r, { changeOrders: "denied" });
      const c = rowsOf(v, "pgCoCards")[0]!;
      expect(c.hasGcScope, r).toBe(true);
      expect([c.own, c.canReturn, c.canPrice, c.canApprove], r).toEqual([false, false, false, false]);
      expect(textOf(v.pgCoCards), r).not.toMatch(/\$/);
    }
  });

  it("gives a page that was refused its own words, not an empty card, and never a control", () => {
    const v = live("general_contractor", { ...gcData, changes: "denied" });
    expect(v.pgCoContract).toBe("Not read for your role: the change orders.");
    expect(v.pgCoCards).toEqual([]);
    expect(live("owner_admin", { changes: "loading" }).pgCoContract).toBe("Still loading the change orders…");
    expect(live("owner_admin", { changes: "unavailable" }).pgCoContract).toBe("Cannot be shown right now: the change orders.");
    // The Owner's amounts that were not read leave the scope and no amount.
    const o = live("owner_admin", { changeOrders: "unavailable" });
    expect(textOf(rowsOf(o, "pgCoCards")[0]!.lines)).not.toMatch(/\$/);
    expect(o.pgCoCards).toHaveLength(1);
  });
});

describe("unknown is not zero", () => {
  it("reads an unpriced request as unknown to the Owner, with no amount and no $0", () => {
    const v = live("owner_admin", { changes: { changeRequests: [reqView()] } });
    const c = rowsOf(v, "pgCoCards")[0]!;
    expect(c.totals).toBe("Customer price: unknown. It is set before the change order is approved.");
    expect(c.hasTotals).toBe(true);
    const lines = (c.lines as Array<{ t: string }>).map((l) => l.t);
    expect(lines[0]).toBe("Flash the skylight · estimated quantity 42 ft · estimated cost $120.00 · price unknown");
    // A quantity and a cost that were not entered are said so, never 0.
    expect(lines[1]).toBe("Extra underlayment · quantity unknown · estimated cost not entered · price unknown");
    expect(textOf(v.pgCoCards)).not.toContain("$0");
    expect(c.canPrice).toBe(true);
    expect(c.canApprove).toBe(false);
    expect(c.word).toBe("Sent for pricing and approval");
  });

  it("withholds a cost the read withheld, rather than printing it as nothing", () => {
    const v = live("owner_admin", { changes: { changeRequests: [reqView({ costsWithheld: true, lines: [{ text: "Flash the skylight", quantity: 42, unit: "ft" }] })] } });
    expect(textOf(v.pgCoCards)).not.toMatch(/cost \$|cost not entered/);
  });

  it("shows a priced request once, with its version's amounts, and the Owner's controls by the version's state", () => {
    const priced = reqView({ status: "priced", price: { versionId: "v3", state: "draft" } });
    const v = live("owner_admin", { changes: { changeRequests: [priced] }, changeOrders: ORDERS([ver()]) });
    const cards = rowsOf(v, "pgCoCards");
    expect(cards).toHaveLength(1);
    expect(cards[0]!.head).toBe("Change order v3");
    expect(cards[0]!.totals).toBe("Old contract $10,000.00 · This change +$1,200.00 · New contract $11,200.00");
    expect((cards[0]!.lines as Array<{ t: string }>)[0]!.t).toBe("Flash the skylight · estimated quantity 42 ft · estimated cost $120.00 · +$900.00");
    expect([cards[0]!.canApprove, cards[0]!.canPrice, cards[0]!.canReturn, cards[0]!.noSend]).toEqual([true, false, true, false]);
    expect(cards[0]!.retLabel).toBe("Return change order v3…");
    expect(v.pgCoContract).toBe("Contract in force v2 · $10,000.00");
    expect(rowsOf(v, "pgLin").map((l) => l.t)).toEqual(["v2 · Accepted (contract)", "v3 · Change order · Priced, waiting for approval"]);
    // An approved one is a practice copy: no send control, and the design's own note shows. The signed form and the apply are offered (PR 4); Apply is on (2026-12-16) and asks for an acknowledgement when no signed form is on file.
    const approved = live("owner_admin", { changes: { changeRequests: [{ ...priced, price: { versionId: "v3", state: "approved" } }] }, changeOrders: ORDERS([ver({ state: "approved" })]) });
    expect(rowsOf(approved, "pgCoCards")[0]).toMatchObject({ canApprove: false, noSend: true, word: "Approved", canUpload: true, canApply: true, applyOff: false });
    const html = renderToStaticMarkup(Page(approved) as never);
    expect(html).toContain("Practice copy. This is not a change order and binds no one.");
    expect(html).toContain("unknown, set by counsel");
    expect(html).not.toMatch(/Send by email<|>Send by email|>Send by text</);
  });

  it("reads a change order that a newer one followed as superseded, with no approve, return or send line; only the newest is live", () => {
    const old = reqView({ id: "r1", status: "priced", price: { versionId: "v3", state: "approved" } });
    const next = reqView({ id: "r2", status: "priced", price: { versionId: "v4", state: "draft" } });
    const v = live("owner_admin", { changes: { changeRequests: [next, old] }, changeOrders: ORDERS([ver({ state: "approved" }), ver({ versionId: "v4", number: 4 })]) });
    const [newest, oldest] = rowsOf(v, "pgCoCards");
    expect(newest).toMatchObject({ head: "Change order v4", canApprove: true, hasSuperseded: false });
    expect(oldest).toMatchObject({ head: "Change order v3", word: "Superseded", superseded: "Superseded by change order v4.", hasSuperseded: true, canApprove: false, canReturn: false, noSend: false, own: false });
    expect(rowsOf(v, "pgLin").map((l) => l.t)).toEqual(["v2 · Accepted (contract)", "v3 · Change order · Superseded", "v4 · Change order · Priced, waiting for approval"]);
    // An applied one stays applied, whatever follows it.
    const applied = live("owner_admin", { changes: { changeRequests: [] }, changeOrders: ORDERS([ver({ state: "accepted", acceptedAt: AT }), ver({ versionId: "v4", number: 4 })]) });
    expect(rowsOf(applied, "pgCoCards")[1]).toMatchObject({ word: "Applied", hasSuperseded: false });
  });

  it("puts a cost on a line of the priced version only when the request's lines match it, and draws nothing for a Crew login", () => {
    const priced = reqView({ status: "priced", price: { versionId: "v3", state: "draft" } });
    const mismatch = live("owner_admin", { changes: { changeRequests: [priced] }, changeOrders: ORDERS([ver({ lines: [{ text: "Flash the skylight", cents: "90000" }] })]) });
    expect((rowsOf(mismatch, "pgCoCards")[0]!.lines as Array<{ t: string }>).map((l) => l.t)).toEqual(["Flash the skylight · +$900.00"]);
    const crew = live("crew", { head: "denied", changes: "denied", changeOrders: "denied" });
    expect([crew.shPageDenied, crew.pgCoCards, crew.pgCoPrep]).toEqual([true, [], false]);
  });

  it("returns a returned request with its reason and no control", () => {
    const v = live("owner_admin", { changes: { changeRequests: [reqView({ status: "returned", returnReason: "Quantities do not add up." })] } });
    const c = rowsOf(v, "pgCoCards")[0]!;
    expect(c.returned).toBe("Returned to Gray Contractor: Quantities do not add up.");
    expect([c.hasReturned, c.own, c.word]).toEqual([true, false, "Returned"]);
  });
});

describe("the sheets", () => {
  it("draws PG-83 as a request for every role that may start one: scope or credit only, quantities and costs, never an amount", () => {
    for (const r of ["owner_admin", "general_contractor"]) {
      const v = live(r, asRole(r), { ui: { ...NO_UI, sheet: "co", f: { n: "2", l0t: "Flash it", l0q: "42 ft" } } });
      expect((v.shp as Record<string, boolean>).PG83, r).toBe(true);
      expect([v.pgCoGc, v.pgCoAmt, v.pgCoLiveOn], r).toEqual([true, false, false]);
      expect(rowsOf(v, "pgCoKinds").map((k) => k.label)).toEqual(["Scope", "Credit"]);
      expect(rowsOf(v, "pgCoLines")).toHaveLength(2);
      expect(rowsOf(v, "pgCoLines")[0]).toMatchObject({ t: "Flash it", qty: "42 ft", canDel: true });
      expect(v.pgCoMore).toBe(true);
    }
  });

  it("draws PG-PR for the Owner with one field per line of the request", () => {
    const v = live("owner_admin", {}, { ui: { ...NO_UI, sheet: "price", entId: "r1", f: { p0: "900.00" } } });
    expect((v.shp as Record<string, boolean>).PGPR).toBe(true);
    expect(rowsOf(v, "pgPrLines").map((l) => [l.label, l.v])).toEqual([["Flash the skylight · estimated quantity 42 ft · estimated cost $120.00", "900.00"], ["Extra underlayment · quantity unknown · estimated cost not entered", ""]]);
    expect(v.pgPrH).toBe("Set the customer price · Scope");
  });

  it("draws P-84 as the shell's sheet with the changed-price list, or the sentence when every price is a default, and requires the date when CLK-10 is unset", () => {
    const owner = (appr: UiState["appr"], f: Record<string, string> = {}) =>
      live("owner_admin", { changes: { changeRequests: [] }, changeOrders: ORDERS([ver()]) }, { ui: { ...NO_UI, sheet: "appr", entId: "v3", appr, f } });
    const ready = { state: "ready" as const, message: "", revision: 4, snapshotSha256: "ab".repeat(32), holdUnset: false, changed: [] };
    const v = owner(ready);
    expect(v).toMatchObject({ kitSheetS: true, kitSheetId: "P-84" });
    expect(v.kitAp).toMatchObject({ on: true, isCo: true, noChg: true, hasChg: false, total: "+$1,200.00", after: "$11,200.00", off: false, label: "Approve" });
    const listed = owner({ ...ready, holdUnset: true, changed: [
      { id: "PRC-1", what: "Cash rate", default: { known: true, value: "$4.00" }, value: "$4.50", by: "Wren Tester", at: AT, amountHidden: false },
      { id: "LAB-1", what: "Labor", by: "Wren Tester", at: AT, amountHidden: true },
    ] });
    const ap = listed.kitAp as Record<string, unknown>;
    expect(ap).toMatchObject({ hasChg: true, noChg: false });
    expect((ap.chg as Array<{ t: string }>).map((x) => x.t)).toEqual([
      "Cash rate (PRC-1): default $4.00, used $4.50, changed from the default by Wren Tester, Dec 10, 2026",
      "Labor (LAB-1): price not shown, changed from the default by Wren Tester, Dec 10, 2026",
    ]);
    expect(ap.untilHelp).toBe("Required, because the price-hold days are not set (CLK-10).");
    // While it reads, and after a read that failed, the button is off.
    expect((owner({ ...ready, state: "loading" }).kitAp as Record<string, unknown>).off).toBe(true);
    expect((owner({ ...ready, state: "failed", message: "Boom." }).kitAp as Record<string, unknown>)).toMatchObject({ off: true, why: "Boom." });
    // Only the Owner and Admins read the amounts, so no other role's page opens it.
    expect(live("general_contractor", { ...gcData, changeOrders: "denied" }, { ui: { ...NO_UI, sheet: "appr", entId: "v3", appr: ready } }).kitSheetS).toBe(false);
  });

  it("draws the return dialog for a request and for a version, with the limit each route holds", () => {
    const ret = (rk: string, id: string) => live("owner_admin", { changes: { changeRequests: [reqView()] }, changeOrders: ORDERS([ver()]) }, { ui: { ...NO_UI, sheet: "ret", entId: id, f: { rk, reason: "x" } } }).coRet as Record<string, unknown>;
    expect(ret("request", "r1")).toMatchObject({ on: true, title: "Return the change request to Gray", max: 1000, text: "x" });
    expect(ret("version", "v3")).toMatchObject({ on: true, title: "Send change order v3 back", max: 500 });
    expect(live("owner_admin").coRet).toEqual({ on: false });
  });
});

describe("what each save sends", () => {
  const calls: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
  const answer = (...replies: Array<{ status: number; json: unknown }>) => {
    let i = 0;
    vi.stubGlobal("fetch", async (path: string, init: { method: string; body?: string }) => {
      calls.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : {} });
      const r = replies[Math.min(i++, replies.length - 1)]!;
      return { ok: r.status < 400, status: r.status, text: async () => JSON.stringify(r.json) };
    });
  };
  afterEach(() => {
    calls.length = 0;
    vi.unstubAllGlobals();
  });
  const env = (ui: Partial<UiState>, d: Partial<PageData> = {}): SaveEnv => ({ jobId: JOB, ui: { ...NO_UI, ...ui }, data: data(d), today: "2026-12-11", key: "key-12345678", role: "owner_admin", me: { userId: OWNER_ID, name: "Wren Tester" } });
  const path = (tail: string) => `/api/projects/${JOB}${tail}`;

  it("submits a request with the quantity and its unit, a cost in cents, and no price; a blank quantity or cost is absent, never 0", async () => {
    answer({ status: 201, json: { changeRequest: {} } });
    const o = await runCoSave(env({ sheet: "co", f: { n: "2", kind: "scope", reason: " Skylight ", mid: "no", l0t: "Flash the skylight", l0q: "42 ft", l0c: "120.00", l1t: "Extra underlayment" } }));
    expect(o).toEqual({ done: true, notice: "Change request sent for pricing and approval." });
    expect(calls).toEqual([{
      method: "POST", path: path("/change-requests"),
      body: { idempotencyKey: "key-12345678", kind: "scope", reason: "Skylight", midInstall: false, lines: [{ text: "Flash the skylight", quantity: 42, unit: "ft", costCents: "12000" }, { text: "Extra underlayment" }] },
    }]);
    expect(JSON.stringify(calls[0]!.body)).not.toMatch(/amount|price|total|"quantity":0|"costCents":"0"/);
  });

  it("refuses a request that is not whole, before any call, with the problem under its field", async () => {
    answer({ status: 201, json: {} });
    const none = await runCoSave(env({ sheet: "co", f: { n: "1" } }));
    expect(none).toMatchObject({ done: false, err: { kind: "Choose the kind.", reason: "Say why the job changes.", mid: "Say whether the install has started.", lines: "Enter at least one change line." } });
    const bare = await runCoSave(env({ sheet: "co", f: { n: "1", kind: "credit", reason: "r", mid: "yes", l0t: "Flash", l0q: "42" } }));
    expect(bare).toMatchObject({ done: false, err: { lines: "Line 1: enter the quantity with its unit, like 42 ft. Leave it empty when it is not known." } });
    const cost = await runCoSave(env({ sheet: "co", f: { n: "1", kind: "credit", reason: "r", mid: "yes", l0t: "Flash", l0c: "abc" } }));
    expect(cost).toMatchObject({ done: false, err: { lines: "Line 1: enter the cost as a number, like 120.00." } });
    expect(calls).toEqual([]);
  });

  it("parses a quantity, a cost and a signed price without a float or a zero", () => {
    expect(parseQuantity("")).toEqual({ ok: true, quantity: null, unit: null });
    expect(parseQuantity("42 ft")).toEqual({ ok: true, quantity: 42, unit: "ft" });
    expect(parseQuantity("1.5sq")).toEqual({ ok: true, quantity: 1.5, unit: "sq" });
    expect(parseQuantity("1,200 sq ft")).toEqual({ ok: true, quantity: 1200, unit: "sq ft" });
    expect(parseQuantity("1,200.5 ft")).toEqual({ ok: true, quantity: 1200.5, unit: "ft" });
    for (const bad of ["42", "3", "0 ft", "ft", "-3 ft", "1.5.3 ft", "1,20 ft", "1,2000 ft", "42 3ft", "1,200"]) expect(parseQuantity(bad).ok, bad).toBe(false);
    expect(dollarsToCents("120.00")).toBe("12000");
    expect(dollarsToCents("1,200")).toBe("120000");
    expect(dollarsToCents("0")).toBe("0");
    expect(dollarsToCents("x")).toBeNull();
    expect(signedCents("-180.00")).toEqual({ ok: true, cents: -18000n });
    expect(signedCents("$450")).toEqual({ ok: true, cents: 45000n });
    expect(signedCents("0.00").ok).toBe(false);
    expect(signedCents("").ok).toBe(false);
    expect(centsToDollars(-30000n)).toBe("-300.00");
    expect(centsToDollars(5n)).toBe("0.05");
  });

  it("prices a request through the prepare route: the contract's total plus the typed lines, the request's own kind, and the head it read", async () => {
    answer({ status: 201, json: { version: {} } });
    const d: Partial<PageData> = { changes: { changeRequests: [reqView({ kind: "credit", midInstall: true })] }, changeOrders: ORDERS([ver({ versionId: "v3", number: 3, state: "returned" })]) };
    const o = await runCoSave(env({ sheet: "price", entId: "r1", f: { p0: "900.00", p1: "-300.00" } }, d));
    expect(o).toEqual({ done: true, notice: "Customer price set. Approve it next." });
    expect(calls).toEqual([{
      method: "POST", path: path("/quote-versions"),
      body: {
        idempotencyKey: "key-12345678", expectedHeadVersionId: "v3", pricing: { mode: "final-entered", total: "10600.00" },
        changeOrder: { kind: "credit", reason: "The customer wants a skylight flashed.", midInstall: true, changeRequestId: "r1", lines: [{ text: "Flash the skylight", amount: "900.00" }, { text: "Extra underlayment", amount: "-300.00" }] },
      },
    }]);
  });

  it("refuses a price that is missing, zero or leaves the contract at nothing, before any call; and a request that was not read", async () => {
    answer({ status: 201, json: {} });
    const missing = await runCoSave(env({ sheet: "price", entId: "r1", f: { p0: "900.00" } }));
    expect(missing).toMatchObject({ done: false, err: { p1: "1", prices: "Line 2: enter the customer price, like 450.00 or -180.00." } });
    const zero = await runCoSave(env({ sheet: "price", entId: "r1", f: { p0: "0", p1: "5" } }));
    expect(zero).toMatchObject({ done: false, err: { prices: "Line 1: the price is not valid. Enter an amount above zero." } });
    const flat = await runCoSave(env({ sheet: "price", entId: "r1", f: { p0: "-10000", p1: "-500" } }));
    expect(flat).toMatchObject({ done: false, err: { prices: "The new contract would not be above $0.00." } });
    expect(await runCoSave(env({ sheet: "price", entId: "nope", f: {} }))).toMatchObject({ done: false, reload: true });
    expect(await runCoSave(env({ sheet: "price", entId: "r1", f: {} }, { changeOrders: "denied" }))).toMatchObject({ done: false, reload: true });
    expect(calls).toEqual([]);
  });

  it("closes the sheet with the server's sentence when the head moved under a price", async () => {
    answer({ status: 409, json: { error: "head_moved", message: "A newer version of this option exists; reload and prepare from it." } });
    expect(await runCoSave(env({ sheet: "price", entId: "r1", f: { p0: "1", p1: "1" } }))).toEqual({ done: false, msg: "A newer version of this option exists; reload and prepare from it.", reload: true, close: true });
  });

  it("approves on the revision and snapshot the sheet read, with a typed date only when one was typed, and requires one when CLK-10 is unset", async () => {
    const appr = { state: "ready" as const, message: "", revision: 4, snapshotSha256: "ab".repeat(32), holdUnset: false, changed: [] };
    answer({ status: 200, json: { version: {} } });
    expect(await runCoSave(env({ sheet: "appr", entId: "v3", appr, f: {} }))).toEqual({ done: true, notice: "Change order approved." });
    expect(calls[0]).toEqual({ method: "POST", path: "/api/quote-versions/v3/approve", body: { revision: 4, snapshotSha256: "ab".repeat(32) } });
    await runCoSave(env({ sheet: "appr", entId: "v3", appr, f: { until: "Jan 5, 2027" } }));
    expect(calls[1]!.body).toEqual({ revision: 4, snapshotSha256: "ab".repeat(32), validUntil: "2027-01-05" });
    const n = calls.length;
    expect(await runCoSave(env({ sheet: "appr", entId: "v3", appr: { ...appr, holdUnset: true }, f: {} }))).toEqual({ done: false, err: { until: "Enter the date this price is valid until." } });
    expect(await runCoSave(env({ sheet: "appr", entId: "v3", appr, f: { until: "soon" } }))).toEqual({ done: false, err: { until: "Enter the date like Nov 30, 2026." } });
    expect(await runCoSave(env({ sheet: "appr", entId: "v3", appr: { ...appr, state: "loading" }, f: {} }))).toMatchObject({ done: false, reload: true });
    expect(calls).toHaveLength(n);
  });

  it("returns a request on its own route and a version on the version's, with the revision it reads", async () => {
    answer({ status: 200, json: { changeRequest: {} } });
    expect(await runCoSave(env({ sheet: "ret", entId: "r1", f: { rk: "request", reason: "  Add the quantities. " } }))).toEqual({ done: true, notice: "Request returned." });
    expect(calls[0]).toEqual({ method: "POST", path: "/api/change-requests/r1/return", body: { idempotencyKey: "key-12345678", reason: "Add the quantities." } });
    calls.length = 0;
    answer({ status: 200, json: { version: { revision: 7 } } });
    expect(await runCoSave(env({ sheet: "ret", entId: "v3", f: { rk: "version", reason: "Too high." } }))).toEqual({ done: true, notice: "Change order returned." });
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([["GET", "/api/quote-versions/v3", {}], ["POST", "/api/quote-versions/v3/return", { reason: "Too high.", revision: 7 }]]);
    calls.length = 0;
    expect(await runCoSave(env({ sheet: "ret", entId: "v3", f: { rk: "version", reason: "" } }))).toEqual({ done: false, err: { reason: "Enter the reason." } });
    expect(await runCoSave(env({ sheet: "ret", entId: "v3", f: { rk: "version", reason: "x".repeat(501) } }))).toMatchObject({ done: false, err: { reason: "The reason is 500 characters at most." } });
    expect(calls).toEqual([]);
  });

  it("withdraws a request on its route, and reads the Approve sheet's two reads", async () => {
    answer({ status: 200, json: { changeRequest: {} } });
    expect(await runRequestWithdraw("r1", "k-12345678")).toEqual({ done: true, notice: "Request withdrawn." });
    expect(calls[0]).toEqual({ method: "POST", path: "/api/change-requests/r1/withdraw", body: { idempotencyKey: "k-12345678" } });
    calls.length = 0;
    const entry = { id: "PRC-1", what: "Cash rate", by: "Wren", at: AT, isCost: false, amountHidden: false };
    answer({ status: 200, json: { version: { revision: 5, snapshotSha256: "cd".repeat(32), validUntil: { known: false, reason: "unset (CLK-10)" } }, changedPrices: [entry] } });
    const a = await loadApproval("v3");
    expect(a).toMatchObject({ state: "ready", revision: 5, snapshotSha256: "cd".repeat(32), holdUnset: true });
    expect(a.changed).toHaveLength(1);
    expect(calls.map((c) => c.path).sort()).toEqual(["/api/quote-versions/v3", "/api/quote-versions/v3/changed-prices"]);
    answer({ status: 403, json: { message: "Your role does not allow this." } });
    expect(await loadApproval("v3")).toMatchObject({ state: "failed", message: "Your role does not allow this." });
  });
});

describe("the words", () => {
  it("has every fixed sentence of this card's files in both word files, with the same markers", () => {
    const files = ["co-bag", "co-save", "co-data"].map((f) => `app/pages/project/production/${f}.ts`);
    const found = new Set<string>();
    for (const f of files) for (const m of read(f).matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));
    expect(found.size).toBeGreaterThan(60);
    const bad: string[] = [];
    for (const w of found) {
      const k = wordKey(w);
      if ((en as Record<string, string>)[k] !== w && !Object.values(en).includes(w)) bad.push(`en: ${w}`);
      if ((en as Record<string, string>)[k] === w && !(es as Record<string, string>)[k]) bad.push(`es: ${w}`);
    }
    expect(bad).toEqual([]);
    const marks = (s: string) => [...s.matchAll(/\{(\d)#?\}/g)].map((x) => x[1]).sort().join("");
    for (const w of found) if ((en as Record<string, string>)[wordKey(w)] === w) expect(marks((es as Record<string, string>)[wordKey(w)]!), w).toBe(marks(w));
  });

  it("turns the card's rows and the Approve sheet's changed-price rows into Español, each as one whole sentence, with the thousands comma", () => {
    const W = makeWords({ en, es }, rules as never);
    const spanish = (x: string) => W.translate(x, "es");
    const card = live("owner_admin", { changes: { changeRequests: [reqView({ status: "priced", price: { versionId: "v3" } as never })] }, changeOrders: ORDERS([ver()]) });
    const rows = (rowsOf(card, "pgCoCards").flatMap((c) => c.lines as Array<{ t: string }>)).map((l) => l.t);
    expect(rows.map(spanish)).toEqual(["Flash the skylight · cantidad estimada 42 pies · costo estimado $120.00 · +$900.00", "Extra underlayment · cantidad desconocida · costo estimado sin dato · +$300.00"]);
    for (const r of rows.map(spanish)) expect(r, r).not.toMatch(/\b(quantity|cost)\b/);
    // A quantity with no unit, and the sheet where the price request is made, speak Español as well.
    const bare = live("owner_admin", { changes: { changeRequests: [reqView({ lines: [{ text: "Extra", quantity: 3, unit: null, costCents: "9000" }] })] } }, { ui: { ...NO_UI, sheet: "price", entId: "r1" } });
    expect(rowsOf(bare, "pgPrLines").map((l) => spanish(String(l.label)))).toEqual(["Extra · cantidad estimada 3 · costo estimado $90.00"]);
    // The Approve sheet: the server's English parts are put together from its fields, not read out of its sentence.
    const ready = { state: "ready" as const, message: "", revision: 4, snapshotSha256: "ab".repeat(32), holdUnset: false };
    const sheet = live("owner_admin", { changes: { changeRequests: [] }, changeOrders: ORDERS([ver()]) }, { ui: { ...NO_UI, sheet: "appr", entId: "v3", appr: { ...ready, changed: [
      { id: "PRC-11", what: "Typed final price", default: { known: false, reason: "calculated from the rates" }, value: "$10450.00", by: "Wren Tester", at: AT, amountHidden: false },
      { id: "PRC-1", what: "Cash base rate per square", default: { known: true, value: "$1234.50" }, value: "$4.50", by: null, at: null, amountHidden: false },
      { id: "LAB-1", what: "Labor per square", by: "Wren Tester", at: AT, amountHidden: true },
    ] } } });
    const chg = ((sheet.kitAp as Record<string, unknown>).chg as Array<{ t: string }>).map((x) => x.t);
    expect(chg[0]).toBe("Typed final price (PRC-11): no default (calculated from the rates), used $10,450.00, changed from the default by Wren Tester, Dec 10, 2026");
    expect(chg[1]).toContain("default $1,234.50, used $4.50");
    const es3 = chg.map(spanish);
    expect(es3[0]).toBe("Precio final escrito (PRC-11): sin predeterminado (calculated from the rates), usado $10,450.00, cambiado respecto al predeterminado por Wren Tester, dic 10, 2026");
    expect(es3[1]).toContain("predeterminado $1,234.50, usado $4.50, cambiado respecto al predeterminado por desconocido, hora desconocida");
    expect(es3[2]).toContain("precio no mostrado, cambiado respecto al predeterminado por Wren Tester");
    for (const r of es3) expect(r, r).not.toMatch(/\b(used|default|changed)\b/);
  });

  it("reads the card's note to the General contractor in Español, each sentence by itself", () => {
    const W = makeWords({ en, es }, rules as never);
    const shown = (v: unknown): string[] => {
      const doc = new FDoc(`<div data-sh-words>${renderToStaticMarkup(createElement("p", { className: "kit-p" }, I(v)))}</div>`);
      walkWords(doc as unknown as Document, W, "es");
      return doc.texts().filter((x) => x.trim());
    };
    const note = live("general_contractor", { ...gcData, changes: { changeRequests: [] } }).pgCoPrepNote;
    expect(shown(note)).toEqual(["Todavía no hay solicitud ni orden de cambio en este trabajo.", W.translate("You enter the scope, quantities and costs. The Owner sets the customer price, approves and applies it.", "es")]);
    for (const x of shown(note)) expect(x, x).not.toMatch(/\b(You|enter|scope|The Owner|change request|No change)\b/);
    // One sentence alone is plain text, and none draws nothing (the card is hidden on a falsy value).
    expect(live("project_manager", { changes: { changeRequests: [reqView()] } }).pgCoPrepNote).toBe("The General contractor, the Owner or an Admin starts a change order. You read it here.");
    expect(live("owner_admin").pgCoPrepNote).toBe("");
  });

  it("holds none of the design's sample names, and imports nothing from the design's logic, the canvas fixtures or the sample build", () => {
    const sentinels = sampleSentinels(read("fixtures/canvas/registry.ts")) as string[];
    const all = ["co-bag.ts", "co-save.ts", "co-data.ts", "co-dialog.tsx"].map((f) => read(`app/pages/project/production/${f}`)).join("\n");
    expect(sentinels.filter((s) => all.includes(s))).toEqual([]);
    for (const s of ["Jaran", "Carson", "P-1036", "Gabe"]) expect(all, s).not.toContain(s);
    expect(all).not.toMatch(/from "[^"]*(ui\/legacy|fixtures\/canvas|app\/sample|\/sample\/)/);
  });
});
