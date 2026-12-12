// A45 T2: the Customers values builders (app/pages/team/customers/values.ts and panel.ts) from fixture data: the list, the panel by role, the
// do-not-contact controls, merge, the switcher, and Page(v) and PageAfter(v) of both boards drawn from them with none of the design's sample rows.
import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import { FALLBACK_WORDS, LIST_DOWN_LINE, LIST_LOADING_LINE, panelValues, type CustomerDetail, type CustomerRow, type DeliveryRecord } from "../../app/pages/team/customers/panel";
import {
  CUSTOMERS_UNDRAWN, CUSTOMERS_UNDRAWN_TALK, customersUndrawn, customersValues, madeByCode, selectedOf,
  type Board, type CustomersInput, type CustomersUi, type LoadState,
} from "../../app/pages/team/customers/values";
import { Page as DrawerPage, PageAfter as DrawerAfter } from "../../app/ui/generated/_pages/CustomerDrawer";
import { Page as ListPage, PageAfter as ListAfter } from "../../app/ui/generated/_pages/TeamHub-Customers";
import type { Bag } from "../../app/ui/runtime";
import { attr, parseHtml, selectAll, type MEl } from "../support/mini-select";

const record: ViewerRecord = {
  userId: "u1", id: "m1", name: "Test Owner", role: "owner_admin", isOwner: true, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: true,
};
const owner = viewerFrom(record);
const pm = viewerFrom({ ...record, role: "project_manager", isOwner: undefined });
const sales = viewerFrom({ ...record, role: "estimator", isOwner: undefined });
const gc = viewerFrom({ ...record, role: "general_contractor", isOwner: undefined });

const job = (n: number, over: Partial<CustomerRow["jobs"][number]> = {}) => ({
  projectId: "pr-" + n, jobNumber: "P-10" + n, status: "open", workType: "re_roof", role: "customer", address: n + "00 W Example St", unit: null, city: "Sioux Falls", ...over,
});
const row = (id: string, name: string, jobs = [job(61)], over: Partial<CustomerRow["doNotContact"]> = {}): CustomerRow => ({
  id, name, revision: 1, jobs, doNotContact: { call: false, text: false, email: false, optedOut: false, ...over },
});
const ROWS = [row("c-1", "Robin Example", [job(61), job(62)]), row("c-2", "Sam Sample", [job(63, { address: null })]), row("c-3", "Terry Testcase", [job(64)], { text: true })];

const delivery = (id: string, purpose: string, over: Partial<DeliveryRecord> = {}): DeliveryRecord => ({
  id, projectId: "pr-61", purpose, channel: "email_carson_mailbox", status: "sent", suppressedReason: null, createdAt: "2026-12-08T15:00:00.000Z", sentAt: "2026-12-09T15:00:00.000Z", ...over,
});
const detail = (over: Partial<CustomerDetail> = {}): CustomerDetail => ({
  id: "c-1", name: "Robin Example", revision: 3,
  contactPoints: [
    { id: "p1", contactId: "c-1", kind: "phone", contact: "605-555-0100", consent: { call: true, text: true, email: false } },
    { id: "p2", contactId: "c-1", kind: "email", contact: "robin@example.test", consent: { call: false, text: false, email: true } },
  ],
  mergedContactIds: [],
  doNotContact: { optedOut: false, call: { suppressed: false, consented: true, stopped: null }, text: { suppressed: false, consented: null, stopped: null }, email: { suppressed: false, consented: false, stopped: null } },
  jobs: ROWS[0]!.jobs,
  deliveries: [delivery("d1", "executed_copy"), delivery("d2", "reminder"), delivery("d3", "payment_reminder"), delivery("d4", "quote", { status: "failed", sentAt: null, suppressedReason: "no_consent" })],
  ...over,
});
const stopText = detail({ doNotContact: { optedOut: false, call: { suppressed: false, consented: true, stopped: null }, text: { suppressed: true, consented: true, stopped: { at: "2026-12-09T15:00:00.000Z", by: "u9" } }, email: { suppressed: false, consented: false, stopped: null } } });
const optedOut = detail({ doNotContact: { optedOut: true, call: { suppressed: true, consented: true, stopped: null }, text: { suppressed: true, consented: true, stopped: { at: "2026-12-09T15:00:00.000Z", by: "u9" } }, email: { suppressed: true, consented: false, stopped: null } } });
const noDeliveries = (d: CustomerDetail): CustomerDetail => { const { deliveries: _x, ...rest } = d; return rest; };

type Over = Partial<Omit<CustomersInput, "ui">> & { ui?: CustomersUi };
const build = (board: Board, over: Over = {}) =>
  customersValues({ viewer: owner, board, list: { state: "ready", customers: ROWS }, selectedId: "c-1", panel: { state: "ready", detail: detail() }, ...over });
const text = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === "function" ? undefined : v));

describe("the list board", () => {
  it("has the Customers tab only, no As of, no chat parts and the company as its sub", () => {
    const v = build("list");
    expect(v.pgTabs.map((t: Bag) => [t.id, t.label, t.on])).toEqual([["customers", "Customers", "true"]]);
    expect(v).toMatchObject({ pgAsOf: false, pgTeamOn: false, pgCustOn: true, pgDetails: false, pgCo: "Example Roofing" });
    for (const k of ["pgT", "pgNcPeople", "pgNameTitle", "pgNewChat", "pgEveryone", "pgHint"]) expect(k in v, k).toBe(false);
  });
  it("rows: the second line is the first job's address, never a phone; the job chip; the selected row", () => {
    const rows = build("list").pgList.rows as Bag[];
    expect(rows.map((r) => [r.name, r.msg, r.job, r.cur])).toEqual([
      ["Robin Example", "6100 W Example St, Sioux Falls", "P-1061 · Open", "true"],
      ["Sam Sample", "no address yet", "P-1063 · Open", "false"],
      ["Terry Testcase", "6400 W Example St, Sioux Falls", "P-1064 · Open", "false"],
    ]);
    expect(rows[0]).toMatchObject({ ini: "RE", hasJob: true, draft: false, unread: "0", hasN: false, n: 0, when: "", chip: "", hasChip: false });
    expect(text(rows)).not.toMatch(/\d{3}-\d{3}-\d{4}|605/);
  });
  it("the first row is open when none is named; a named one is marked; a row's pick calls pick", () => {
    expect(selectedOf(ROWS, null)!.id).toBe("c-1");
    const pick = vi.fn();
    const v = build("list", { selectedId: "c-2", actions: { pick } });
    expect((v.pgList.rows as Bag[]).map((r) => r.cur)).toEqual(["false", "true", "false"]);
    v.pgList.rows[2].pick();
    expect(pick).toHaveBeenCalledWith("c-3");
  });
  it("a customer with every channel stopped, or opted out, says so on its row", () => {
    const rows = build("list", { list: { state: "ready", customers: [row("a", "A", [job(61)], { call: true, text: true, email: true }), row("b", "B", [job(62)], { optedOut: true }), row("c", "C")] } }).pgList.rows as Bag[];
    expect(rows.map((r) => [r.chip, r.hasChip])).toEqual([["Do not contact", true], ["Opted out", true], ["", false]]);
  });
  it("search matches the name or the address; All is the one filter; the sub counts for everyone and reads read-only for the General contractor", () => {
    const search = vi.fn();
    const v = build("list", { ui: { q: " 6300 " }, actions: { search } });
    expect(v.pgList.rows.map((r: Bag) => r.name)).toEqual([]);
    expect(build("list", { ui: { q: " sam " } }).pgList.rows.map((r: Bag) => r.name)).toEqual(["Sam Sample"]);
    expect(build("list", { ui: { q: "w example" } }).pgList.rows.map((r: Bag) => r.name)).toEqual(["Robin Example", "Terry Testcase"]);
    expect(build("list", { ui: { q: "zzz" } }).pgList).toMatchObject({ isNone: true, none: "No customer matches." });
    v.pgList.onQ({ target: { value: "x" } });
    expect(search).toHaveBeenCalledWith("x");
    expect(v.pgList.filters).toEqual([expect.objectContaining({ label: "All", n: "3", on: "true" })]);
    expect(v.pgList.sub).toBe("3 customers");
    expect(build("list", { list: { state: "ready", customers: [ROWS[0]!] } }).pgList.sub).toBe("1 customer");
    expect(build("list", { viewer: gc }).pgList.sub).toBe("Contact details, read only");
    expect(build("list", { viewer: sales }).pgList).toMatchObject({ hasAdd: false });
  });
  it("loading, failed and first use: a failed read is never none, and the empty list never says conversations", () => {
    expect(build("list", { list: { state: "loading", customers: [] } }).pgPn).toMatchObject({ loading: false, ready: false, first: false, unavailable: false });
    expect(build("list", { list: { state: "loading", customers: [] } }).pgList).toMatchObject({ isNone: false });
    const retry = vi.fn();
    const bad = build("list", { list: { state: "unavailable", customers: [] }, actions: { retry } });
    // The design's own failed line says "conversations": it stays off, and the list's none slot draws our words with a button that stays.
    expect(bad.pgPn).toMatchObject({ unavailable: false, loading: false, ready: true, first: false });
    expect(bad.pgList).toMatchObject({ sub: "", filters: [], isNone: true, none: "Customers can't be shown right now.", noneAct: true, noneLabel: "Try again" });
    bad.pgList.noneGo(); expect(retry).toHaveBeenCalledTimes(1);
    const page = html("list", { list: { state: "unavailable", customers: [] }, panel: { state: "unavailable", detail: null } });
    expect(page).toContain("Customers can&#x27;t be shown right now.");
    expect(page).toContain("Try again");
    expect(page).not.toContain("conversations");
    expect(page).not.toContain("No customers yet.");
    expect(html("list", { list: { state: "loading", customers: [] }, panel: { state: "loading", detail: null } })).not.toMatch(/No customers yet|can&#x27;t be shown|conversations/);
    const empty = build("list", { list: { state: "ready", customers: [] }, panel: { state: "ready", detail: null }, selectedId: null });
    expect(empty.pgPn).toMatchObject({ ready: true, first: false });
    expect(empty.pgList).toMatchObject({ isNone: true, none: "No customers yet." });
    expect(empty.cp.show).toBe(false);
  });
});

describe("the panel by role", () => {
  const cp = (viewer = owner, d: CustomerDetail | null = detail(), over: Partial<Parameters<typeof panelValues>[0]> = {}) =>
    panelValues({ viewer, state: "ready", detail: d, customers: ROWS, ...over }).cp as Bag;

  it("Owner: header, contact points, jobs that open the project, Documents sent from the delivery log, merge", () => {
    const c = cp();
    expect(c).toMatchObject({ show: true, name: "Robin Example", ini: "RE", sub: "Customer · 2 jobs", job: "P-1061 · Open", jobHref: "/projects/pr-61", talk: true, ro: false, canMerge: true, dnc: false, details: true });
    expect(c.facts.map((f: Bag) => [f.k, f.v])).toEqual([["Phone", "605-555-0100"], ["Email", "robin@example.test"], ["Address", "6100 W Example St, Sioux Falls"]]);
    expect(c.facts[1].parts).toEqual(["robin", "@example", ".test"]);
    expect(c.links.map((l: Bag) => [l.href, l.sub])).toEqual([["/projects/pr-61", "Project · Open"], ["/projects/pr-62", "Project · Open"]]);
    expect(c.docs.map((r: Bag) => [r.label, r.channel, r.status, r.note, r.hasWhy])).toEqual([
      ["Executed copy, P-1061", "By email", "Sent", "Sent Dec 9, 2026", false],
      ["Quote, P-1061", "By email", "Failed", "Made Dec 8, 2026", true],
    ]);
    expect(c.docs[1].why).toBe("Reason: no consent");
    expect(c).toMatchObject({ hasDocs: true, noDocs: false, canSee: false });
  });
  it("Documents sent lists only deliveries whose purpose names a document", () => {
    const only = detail({ deliveries: [delivery("a", "reminder"), delivery("b", "payment_reminder"), delivery("c", "mystery")] });
    expect(cp(owner, only)).toMatchObject({ docs: [], hasDocs: false, noDocs: true });
    for (const p of ["quote", "agreement", "executed_copy", "change_order", "completion_certificate", "warranty", "invoice", "receipt"]) {
      expect(cp(owner, detail({ deliveries: [delivery("x", p)] })).docs, p).toHaveLength(1);
    }
  });
  it("General contractor: read only, no sent document, no stop, no merge, no calls", () => {
    const c = cp(gc, noDeliveries(detail()));
    expect(c).toMatchObject({ talk: false, ro: true, canMerge: false, dncAct: false, canTeam: false, hasDocs: false, noDocs: false, canSee: false, show: true });
    expect(c.facts[0].v).toBe("605-555-0100");
    expect(cp(owner, noDeliveries(detail()))).toMatchObject({ hasDocs: false, noDocs: false });
  });
  it("Sales and the Project manager record a stop; only the Owner clears one; only the Owner merges", () => {
    for (const who of [sales, pm]) expect(cp(who), who.roleName).toMatchObject({ dncAct: true, canMerge: false, talk: true });
    expect(cp(owner)).toMatchObject({ dncAct: true, canMerge: true });
    for (const who of [sales, pm]) expect(cp(who, stopText), who.roleName).toMatchObject({ dncAct: false, dncOn: "true", dncLabel: "Do not contact is on" });
    expect(cp(owner, stopText)).toMatchObject({ dncAct: true, dncOn: "true", dncLabel: "Do not contact is on" });
  });
  it("the one button sends the channels not yet stopped, or clears the stopped ones; the page sends the revision", () => {
    const stop = vi.fn(); const clear = vi.fn();
    cp(owner, detail(), { actions: { stop, clear } }).dncToggle();
    expect(stop).toHaveBeenCalledWith(["call", "text", "email"]);
    expect(clear).not.toHaveBeenCalled();
    cp(owner, stopText, { actions: { stop, clear } }).dncToggle();
    expect(clear).toHaveBeenCalledWith(["text"]);
    expect(stop).toHaveBeenCalledTimes(1);
  });
  it("a recorded opt-out cannot be cleared: no button, the line says so, and a stray press does nothing", () => {
    const stop = vi.fn(); const clear = vi.fn();
    const c = cp(owner, optedOut, { actions: { stop, clear } });
    expect(c).toMatchObject({ dnc: true, dncAct: false });
    c.dncToggle();
    expect(stop).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(html("list", { panel: { state: "ready", detail: optedOut } })).toContain("Customer opted out. Every send to ");
    expect(html("list", { panel: { state: "ready", detail: stopText } })).not.toContain("Customer opted out");
  });
  it("unknown consent shows as unknown, never given or refused; a stop is its own word", () => {
    const prefs = cp().prefs as Bag[];
    expect(prefs.map((p) => [p.label, p.value, p.meta])).toEqual([["May call", "Yes", ""], ["May text", "Unknown", "not asked yet"], ["May email", "No", ""]]);
    expect(prefs[1]!.cls).toBe("cp-pv is-unk");
    const none = detail({ doNotContact: { optedOut: false } });
    expect(cp(owner, none).prefs.map((p: Bag) => p.value)).toEqual(["Unknown", "Unknown", "Unknown"]);
    const stopped = cp(owner, stopText).prefs as Bag[];
    expect(stopped[1]).toMatchObject({ value: "Stopped", meta: "Stop recorded Dec 9, 2026. Consent on file: yes.", cls: "cp-pv is-no" });
  });
  it("contact points that are not on file read so; no job reads no address", () => {
    const c = cp(owner, detail({ contactPoints: [], jobs: [] }));
    expect(c.facts.map((f: Bag) => f.v)).toEqual(["not on file", "not on file", "no address yet"]);
    expect(c).toMatchObject({ sub: "Customer · 0 jobs", job: "", jobHref: undefined, links: [] });
  });
  it("the details toggle and the merged note", () => {
    const toggle = vi.fn();
    expect(cp(owner, detail(), { ui: { details: false }, actions: { toggleDetails: toggle } })).toMatchObject({ details: false, detailsOn: "false" });
    cp(owner, detail(), { actions: { toggleDetails: toggle } }).detailsToggle();
    expect(toggle).toHaveBeenCalled();
    const v = build("drawer", { panel: { state: "ready", detail: detail({ mergedContactIds: ["x", "y"] }) } });
    expect(v).toMatchObject({ pgHasNote: true, pgNote: "Robin Example: 2 other contact records are merged into this customer." });
    expect(build("drawer").pgHasNote).toBe(false);
  });
  it("a failed read is not the panel: nothing is shown, the failure is said, and a retry reaches the page", () => {
    const retry = vi.fn();
    const bad = panelValues({ viewer: owner, state: "unavailable", detail: null, actions: { retry } });
    expect(bad.cp).toMatchObject({ show: false, unavailable: true, loading: false, canMerge: false, dncAct: false });
    expect(bad).toMatchObject({ cuPanelState: "unavailable" });
    bad.cuPanelRetry();
    expect(retry).toHaveBeenCalled();
    expect(panelValues({ viewer: owner, state: "loading", detail: null }).cp).toMatchObject({ show: false, loading: true });
    expect(panelValues({ viewer: owner, state: "unavailable", detail: detail() }).cp.show).toBe(false);
  });
  it("calls and texts are off: no call keys, no tel: or sms: link anywhere", () => {
    const v = panelValues({ viewer: owner, state: "ready", detail: detail(), customers: ROWS });
    expect(v.cp).toMatchObject({ canCall: false, noCall: false, canTeam: false, msgs: [], drafts: [], hasFiles: false, canSee: false });
    expect(v).toMatchObject({ cpCallTel: "", cpCallPhone: "", cpCallName: "" });
    for (const board of ["list", "drawer"] as const) expect(html(board, { ui: { pop: "CP-PICK" } })).not.toMatch(/tel:|sms:/);
  });
});

describe("merge", () => {
  it("the picker lists the other customers, marks the pick, and the confirm reaches the page", () => {
    const merge = vi.fn(); const pick = vi.fn(); const needs = vi.fn(); const open = vi.fn();
    const v = panelValues({ viewer: owner, state: "ready", detail: detail(), customers: ROWS, actions: { merge, mergePick: pick, mergeNeedsPick: needs, mergeOpen: open }, ui: { pickId: "c-2", pop: "CP-PICK" } });
    expect(v.cpPickItems.map((x: Bag) => [x.name, x.on, x.meta])).toEqual([["Sam Sample", "true", "P-1063 · Open · no address yet"], ["Terry Testcase", "false", "P-1064 · Open · 6400 W Example St, Sioux Falls"]]);
    expect(v).toMatchObject({ cpPickAny: true, cpPickNone: false, cpPickHasErr: false, cpPickTitle: "Merge with another customer" });
    v.cpPickItems[1].pick(); expect(pick).toHaveBeenCalledWith("c-3");
    v.cpPickUse(); expect(merge).toHaveBeenCalledWith("c-2");
    v.cp.merge("e"); expect(open).toHaveBeenCalledWith("e");
    panelValues({ viewer: owner, state: "ready", detail: detail(), customers: ROWS, actions: { merge, mergeNeedsPick: needs } }).cpPickUse();
    expect(needs).toHaveBeenCalled();
    expect(merge).toHaveBeenCalledTimes(1);
  });
  it("a list that is loading or failed is never \"no other customer\": Merge is not offered, and the picker says why", () => {
    for (const [state, line] of [["unavailable", "Customers can't be shown right now."], ["loading", "Reading the customers…"]] as const) {
      const v = panelValues({ viewer: owner, state: "ready", detail: detail(), customers: [], customersState: state });
      expect(v).toMatchObject({ cpPickAny: false, cpPickNone: true, cpPickNoneLine: line });
      expect(v.cpPickNoneLine).not.toBe("No other customer to merge with.");
      expect(v.cp.canMerge).toBe(false);
      expect(panelValues({ viewer: owner, state: "ready", detail: detail(), customers: ROWS, customersState: state }).cpPickItems).toEqual([]);
    }
    expect(panelValues({ viewer: owner, state: "ready", detail: detail(), customers: ROWS, customersState: "ready" }).cp.canMerge).toBe(true);
  });
  it("nobody to merge with, and a refused merge is said in the picker", () => {
    const v = panelValues({ viewer: owner, state: "ready", detail: detail(), customers: [ROWS[0]!], ui: { mergeErr: "Stale." } });
    expect(v).toMatchObject({ cpPickAny: false, cpPickNone: true, cpPickNoneLine: "No other customer to merge with.", cpPickHasErr: true, cpPickErr: "Stale." });
  });
});

describe("the drawer board: the switcher, the still, the links", () => {
  it("the switcher lists the customers with the open one marked; search; pick", () => {
    const pick = vi.fn(); const sw = vi.fn();
    const v = build("drawer", { actions: { pick, swSearch: sw } });
    expect(v.pgSwItems.map((x: Bag) => [x.name, x.sub, x.cur])).toEqual([["Robin Example", "P-1061, P-1062 · Open", "true"], ["Sam Sample", "P-1063 · Open", "false"], ["Terry Testcase", "P-1064 · Open", "false"]]);
    v.pgSwItems[1].pick(); expect(pick).toHaveBeenCalledWith("c-2");
    v.pgSwIn({ target: { value: "ter" } }); expect(sw).toHaveBeenCalledWith("ter");
    expect(v.pgSwAria).toBe("Switch customer. Open now: Robin Example");
    expect(build("drawer", { ui: { swQ: "p-1063" } }).pgSwItems.map((x: Bag) => x.name)).toEqual(["Sam Sample"]);
    expect(build("drawer", { ui: { swQ: "zzz" } })).toMatchObject({ pgSwNone: true });
    // A failed or loading list is not "No customer matches.": one row says so, and the failed one reads the list again.
    const retry = vi.fn();
    const bad = build("drawer", { list: { state: "unavailable", customers: [] }, actions: { retry } });
    expect(bad.pgSwNone).toBe(false);
    expect(bad.pgSwItems.map((x: Bag) => [x.name, x.sub])).toEqual([["Customers can't be shown right now.", "Try again"]]);
    bad.pgSwItems[0].pick(); expect(retry).toHaveBeenCalledTimes(1);
    const wait = build("drawer", { list: { state: "loading", customers: [] } });
    expect(wait.pgSwNone).toBe(false);
    expect(wait.pgSwItems.map((x: Bag) => x.name)).toEqual(["Reading the customers…"]);
    expect(build("drawer", { ui: { pop: "PG-SWITCH" } })).toMatchObject({ pgSwX: "true" });
  });
  it("the still behind lists the jobs with their customers; the full-page and close links", () => {
    const close = vi.fn();
    const v = build("drawer", { actions: { close } });
    expect(v.pgStill.map((j: Bag) => [j.id, j.step, j.cust])).toEqual([["P-1061", "Open", "Robin Example"], ["P-1062", "Open", "Robin Example"], ["P-1063", "Open", "Sam Sample"], ["P-1064", "Open", "Terry Testcase"]]);
    expect(v).toMatchObject({ pgStillOn: true, pgFullHref: "/team/customers", pgSub: "3 customers" });
    v.pgCloseGo("e"); expect(close).toHaveBeenCalledWith("e");
    expect(build("drawer", { viewer: gc }).pgSub).toBe("Contact details, read only");
    const many = Array.from({ length: 20 }, (_x, i) => row("m" + i, "M" + i, [job(70 + i)]));
    expect(build("drawer", { list: { state: "ready", customers: many } }).pgStill).toHaveLength(12);
    expect(build("drawer", { list: { state: "ready", customers: [] }, selectedId: null, panel: { state: "ready", detail: null } })).toMatchObject({ pgStillOn: false, pgSwNone: true });
  });
});

// ---- Page(v) and PageAfter(v) of both boards, drawn from the bags
const html = (board: Board, over: Over = {}) => {
  const v = build(board, over);
  const [P, A] = board === "list" ? [ListPage, ListAfter] : [DrawerPage, DrawerAfter];
  return renderToStaticMarkup(createElement("div", null, P(v), A(v)));
};

const registry = readFileSync("fixtures/canvas/registry.ts", "utf8");
/** The design's sample customers' names (the registry's CUSTOMERS block, as tests/unit/client-bundle.test.ts reads them) and its sample job numbers. */
function sampleStrings(): string[] {
  const at = registry.indexOf("const CUSTOMERS = [");
  const names = [...registry.slice(at, registry.indexOf("];", at)).matchAll(/name: '([^']+)'/g)].map((m) => m[1]!).filter((n) => n !== "DeYoung Contracting");
  const jobs = (registry.match(/P-10\d\d/g) ?? []).filter((id) => id !== "P-1001");
  return [...new Set(["Allen", "Lindgren", "P-1039", "Larkspur", ...names, ...jobs])];
}

/** The visible text of the markup once the parts left undrawn for this viewer are taken out. */
function visibleText(markup: string, viewer: typeof owner): string {
  const root = parseHtml(markup);
  for (const sel of customersUndrawn(viewer)) for (const e of selectAll(root, sel)) e.parentNode!.childNodes = e.parentNode!.childNodes.filter((k) => k !== e);
  const out: string[] = [];
  const walk = (n: MEl) => { for (const k of n.childNodes ?? []) { if (k.nodeName === "#text") out.push((k as unknown as { value: string }).value); else walk(k); } };
  walk(root);
  return out.join(" ");
}

describe("Page(v) and PageAfter(v) drawn from the bags", () => {
  const sample = sampleStrings();
  it("the sample strings are the registry's (names and job numbers are read, not typed)", () => {
    expect(sample.length).toBeGreaterThan(10);
    expect(sample).toEqual(expect.arrayContaining(["Allen", "Lindgren", "P-1039"]));
  });
  for (const board of ["list", "drawer"] as const) {
    for (const [who, viewer] of [["Owner", owner], ["Sales", sales], ["GC", gc]] as const) {
      const states: [string, Over][] = [
        ["filled", { viewer, panel: { state: "ready", detail: viewer === gc ? noDeliveries(detail()) : detail() } }],
        ["empty", { viewer, list: { state: "ready", customers: [] }, selectedId: null, panel: { state: "ready", detail: null } }],
        ["loading", { viewer, list: { state: "loading", customers: [] }, panel: { state: "loading", detail: null } }],
        ["failed", { viewer, list: { state: "unavailable", customers: [] }, panel: { state: "unavailable", detail: null } }],
      ];
      for (const [name, over] of states) {
        it(`${board}, ${who}, ${name}: renders without throwing and without the design's sample rows`, () => {
          const out = html(board, over);
          expect(out.length).toBeGreaterThan(200);
          const seen = visibleText(out, viewer);
          for (const s of sample) expect(seen, s).not.toContain(s);
        });
      }
    }
  }
  it("filled: the list draws its rows and the panel its jobs, contact points, stop button and documents", () => {
    const l = html("list");
    for (const s of ["Robin Example", "Sam Sample", "no address yet", "P-1061 · Open", "Search customers and addresses", "robin", "Do not contact", "Documents sent", "Executed copy, P-1061", "Merge with another customer…", "May text", "Unknown"]) expect(l, s).toContain(s);
    expect(l).toContain('href="/projects/pr-61"');
    expect(l).toContain('href="/projects/pr-62"');
    const d = html("drawer");
    for (const s of ["Switch customer", "Robin Example", "Documents sent", "P-1063"]) expect(d, s).toContain(s);
    expect(html("drawer", { ui: { pop: "PG-SWITCH" } })).toContain("Terry Testcase");
    expect(html("list", { ui: { pop: "CP-PICK", pickId: "c-2" } })).toContain("Merge with another customer");
  });
  it("the GC's panel draws no Documents sent and no merge; Sales and the Project manager see Documents sent", () => {
    const g = html("list", { viewer: gc, panel: { state: "ready", detail: noDeliveries(detail()) } });
    expect(g).not.toContain("Documents sent");
    expect(g).not.toContain("Merge with another customer");
    expect(g).toContain("Contact preferences");
    expect(html("list", { viewer: sales })).toContain("Documents sent");
    expect(html("list", { viewer: pm })).toContain("Documents sent");
    expect(html("list", { viewer: pm })).not.toContain("Merge with another customer");
  });
  it("the list's empty and failed states draw their own words, never the design's conversations", () => {
    expect(html("list", { list: { state: "ready", customers: [] }, selectedId: null, panel: { state: "ready", detail: null } })).toContain("No customers yet.");
    expect(html("list", { list: { state: "ready", customers: [] }, selectedId: null, panel: { state: "ready", detail: null } })).not.toContain("No conversations yet.");
    expect(html("list", { list: { state: "unavailable", customers: [] }, panel: { state: "unavailable", detail: null } })).not.toContain("No customers yet.");
  });
});

// ---- CUSTOMERS_UNDRAWN: each selector finds the one element it is for, by its place in the pinned markup
describe("words the code makes", () => {
  it("madeByCode tells a fallback word from a record's own text", () => {
    for (const t of ["not on file", "no address yet", "no job yet", "P-1063 · Open · no address yet", "P-1 · no address yet", "Customers can't be shown right now.", "Try again"]) expect(madeByCode(t), t).toBe(true);
    for (const t of ["6400 W Example St, Sioux Falls", "605-555-0100", "Sam Sample", "P-1063 · Open · 6400 W Example St", "", null, undefined]) expect(madeByCode(t), String(t)).toBe(false);
  });
});

describe("CUSTOMERS_UNDRAWN against the pinned markup", () => {
  const count = (board: Board, sel: string, over: Over = {}) => selectAll(parseHtml(html(board, over)), sel).length;
  const filled = (viewer: typeof owner): Over => ({ viewer, panel: { state: "ready", detail: viewer === gc ? noDeliveries(detail()) : detail() } });

  it("no selector reads a label, text or attribute", () => {
    expect([...CUSTOMERS_UNDRAWN, ...CUSTOMERS_UNDRAWN_TALK].join(" ")).not.toMatch(/aria-label|\[/);
  });
  it("each always-on selector matches exactly one element where it applies (the General contractor's panel draws the read-only line)", () => {
    // The header's two buttons and the hint are the Team Hub board's; the read-only line is the General contractor's; the Team section is the panel's.
    const where: Record<string, { board: Board; viewer: typeof owner }[]> = {
      ".th-head > .th-acts > .th-bi:nth-child(1)": [{ board: "list", viewer: owner }, { board: "list", viewer: gc }],
      ".th-head > .th-acts > .th-bi:nth-child(2)": [{ board: "list", viewer: owner }, { board: "list", viewer: gc }],
      ".th-tabsw > .th-hint": [{ board: "list", viewer: owner }, { board: "list", viewer: gc }],
      ".cp-det > .th-sec:nth-child(3)": [{ board: "list", viewer: owner }, { board: "drawer", viewer: owner }, { board: "list", viewer: gc }, { board: "drawer", viewer: gc }],
      ".cp-thread > .cp-ro": [{ board: "list", viewer: gc }, { board: "drawer", viewer: gc }],
    };
    expect(Object.keys(where).sort()).toEqual([...CUSTOMERS_UNDRAWN].sort());
    for (const [sel, cases] of Object.entries(where)) for (const c of cases) expect(count(c.board, sel, filled(c.viewer)), `${sel} on ${c.board} as ${c.viewer.roleName}`).toBe(1);
  });
  it("what they hide is what the ticket names: Message everyone, New chat, the hint, the read-only line, Team on this customer", () => {
    const one = (board: Board, sel: string, over: Over) => selectAll(parseHtml(html(board, over)), sel)[0]!;
    const all = (e: MEl): string => (e.nodeName === "#text" ? (e as unknown as { value: string }).value : (e.childNodes ?? []).map(all).join(""));
    expect(all(one("list", CUSTOMERS_UNDRAWN[0], filled(owner)))).toContain("Message everyone");
    expect(all(one("list", CUSTOMERS_UNDRAWN[1], filled(owner)))).toContain("New chat");
    expect(all(one("list", CUSTOMERS_UNDRAWN[2], filled(owner)))).toBe("");
    expect(all(one("list", CUSTOMERS_UNDRAWN[3], filled(owner)))).toContain("Team on this customer");
    expect(all(one("list", CUSTOMERS_UNDRAWN[4], filled(gc)))).toContain("Customer messages are for");
  });
  it("each talk-on selector matches exactly one element for a viewer with talk on, on both boards", () => {
    expect(CUSTOMERS_UNDRAWN_TALK).toHaveLength(6);
    for (const viewer of [owner, sales, pm]) for (const board of ["list", "drawer"] as const) for (const sel of CUSTOMERS_UNDRAWN_TALK) expect(count(board, sel, filled(viewer)), `${sel} on ${board} as ${viewer.roleName}`).toBe(1);
  });
  it("and they are the call and video buttons, the message log, the composer, the Link button and the Files section", () => {
    const root = parseHtml(html("list", filled(owner)));
    const one = (sel: string) => selectAll(root, sel)[0]!;
    const all = (e: MEl): string => (e.nodeName === "#text" ? (e as unknown as { value: string }).value : (e.childNodes ?? []).map(all).join(""));
    const hrefs = (e: MEl) => selectAll(e, "use").map((u) => attr(u, "href"));
    expect(hrefs(one(CUSTOMERS_UNDRAWN_TALK[0]))).toEqual(["#cpi-call"]);
    expect(hrefs(one(CUSTOMERS_UNDRAWN_TALK[1]))).toEqual(["#cpi-video"]);
    expect(attr(one(CUSTOMERS_UNDRAWN_TALK[2]), "role")).toBe("log");
    expect(attr(one(CUSTOMERS_UNDRAWN_TALK[3]), "class")).toBe("th-comp");
    expect(all(one(CUSTOMERS_UNDRAWN_TALK[4]))).toContain("Link project or customer");
    expect(all(one(CUSTOMERS_UNDRAWN_TALK[5]))).toContain("Files");
  });
  it("for the General contractor the same positions hold other things, so the talk-on selectors are not his: Show details and Contact preferences stay", () => {
    expect(customersUndrawn(gc)).toEqual([...CUSTOMERS_UNDRAWN]);
    expect(customersUndrawn(owner)).toEqual([...CUSTOMERS_UNDRAWN, ...CUSTOMERS_UNDRAWN_TALK]);
    const root = parseHtml(html("list", filled(gc)));
    expect(selectAll(root, ".cp-thread .th-icons > .th-ib").map((b) => selectAll(b, "use").map((u) => attr(u, "href")))).toEqual([["#cpi-details"]]);
    expect(selectAll(root, ".cp-thread > .th-comp, .cp-thread > .th-msgs")).toEqual([]);
    expect(selectAll(root, ".cp-det > .th-sec:nth-child(5) .cp-prefs")).toHaveLength(1);
    // The General contractor's talk-on positions would hit Show details and Contact preferences: that is why they are kept apart.
    expect(selectAll(root, CUSTOMERS_UNDRAWN_TALK[0]).length + selectAll(root, CUSTOMERS_UNDRAWN_TALK[5]).length).toBe(2);
  });
});

describe("the words this code makes are recognised in both languages (A45 review: a walked node is not taken for a record's text)", () => {
  it("MADE_BY_CODE_ES matches the Spanish rows, and madeByCode knows both forms", async () => {
    const { MADE_BY_CODE_ES, madeByCode } = await import("../../app/pages/team/customers/values");
    const en = JSON.parse(readFileSync(new URL("../../public/words/en.json", import.meta.url), "utf8")) as Record<string, string>;
    const es = JSON.parse(readFileSync(new URL("../../public/words/es.json", import.meta.url), "utf8")) as Record<string, string>;
    for (const w of [...FALLBACK_WORDS, LIST_DOWN_LINE, LIST_LOADING_LINE, "Try again"]) {
      const keys = Object.keys(en).filter((k) => en[k] === w);
      expect(keys.length, w).toBeGreaterThan(0);
      expect(keys.map((k) => es[k]), w).toContain(MADE_BY_CODE_ES[w]);
      expect(madeByCode(w), w).toBe(true);
      expect(madeByCode(MADE_BY_CODE_ES[w]), MADE_BY_CODE_ES[w]).toBe(true);
    }
    expect(madeByCode("Zelda Lindqvist")).toBe(false);
  });
});
