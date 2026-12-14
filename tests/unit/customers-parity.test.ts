import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import type { CustomerDetail, CustomerRow } from "../../app/pages/team/customers/panel";
import { customersValues, type Board } from "../../app/pages/team/customers/values";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import type { Bag } from "../../app/ui/runtime";
import { rewrittenLogic } from "./rewritten-logic";

// A45 T2: the Customers values builder gives the same keys, with the same item field names, as the design's own logic (TeamHub-Customers and
// CustomerDrawer, the Owner). The sample render stays on the design logic; this test keeps the two from drifting.
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>(["../../app/ui/generated/TeamHub-Customers.tsx", "../../app/ui/generated/CustomerDrawer.tsx"]);
// The design logic of both boards moved to the sample build (logic move, 2026-12-14: app/sample/teamhub-customers-design.ts and customer-drawer-design.ts).
const logics = import.meta.glob("../../app/ui/legacy/*.logic.ts");
const FILE = { list: "TeamHub-Customers", drawer: "CustomerDrawer" } as const;

async function design(board: Board): Promise<Bag> {
  vi.resetModules();
  const s = await screens[`../../app/ui/generated/${FILE[board]}.tsx`]!();
  const L = await rewrittenLogic(FILE[board], logics);
  const host = new DcHost({ file: FILE[board], Logic: withInstance(L), screen: s.default, props: boardProps(s.meta, { viewAs: "owner" }) });
  const { bag, error } = host.bag();
  expect(error, "renderVals").toBeNull();
  return bag as Bag;
}

const record: ViewerRecord = {
  userId: "u1", id: "m1", name: "Test Owner", role: "owner_admin", isOwner: true, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: true,
};
const jobs = [{ projectId: "pr-1", jobNumber: "P-1061", status: "open", workType: "re_roof", role: "customer", address: "6100 W Example St", unit: null, city: "Sioux Falls" }];
const rows: CustomerRow[] = [
  { id: "c-1", name: "Robin Example", revision: 1, jobs, doNotContact: { call: false, text: false, email: false, optedOut: false } },
  { id: "c-2", name: "Sam Sample", revision: 1, jobs, doNotContact: { call: false, text: false, email: false, optedOut: false } },
];
const detail: CustomerDetail = {
  id: "c-1", name: "Robin Example", revision: 1,
  contactPoints: [{ id: "p1", contactId: "c-1", kind: "phone", contact: "605-555-0100", consent: { call: true, text: true, email: false } }],
  mergedContactIds: [], jobs,
  doNotContact: { optedOut: false, call: { suppressed: false, consented: true, stopped: null }, text: { suppressed: false, consented: null, stopped: null }, email: { suppressed: false, consented: false, stopped: null } },
  deliveries: [{ id: "d1", projectId: "pr-1", purpose: "executed_copy", channel: "email_carson_mailbox", status: "sent", suppressedReason: null, createdAt: "2026-12-08T15:00:00.000Z", sentAt: "2026-12-09T15:00:00.000Z" }],
};
const mine = (board: Board) =>
  customersValues({ viewer: viewerFrom(record), board, list: { state: "ready", customers: rows }, selectedId: "c-1", panel: { state: "ready", detail } });

const keys = (b: Bag) => Object.keys(b).sort();
/** The field names of an item list: every field any item has. */
const fields = (xs: Bag[]) => [...new Set(xs.flatMap((x) => Object.keys(x)))].sort();

/** Parts the page does not draw live: the chat keys (single user), the hint, and the New chat / Message everyone handlers. Their markup is hidden by place or never reached. */
const OFF = new Set(["pgEveryone", "pgNewChat", "pgHint"]);

const src = (file: string) => readFileSync(`app/ui/generated/${file}.tsx`, "utf8");
const part = (s: string, from: string, to: string) => s.slice(s.indexOf(from), to ? s.indexOf(to, s.indexOf(from)) : undefined);
const reads = (s: string, re: RegExp) => new Set((s.match(re) ?? []).map((m) => m.slice(2)));

describe("the Customers values builder matches the design logic's keys (A45)", () => {
  it("every pg key the Team Hub board's header, tabs and list read is a key the design gives and a key here", async () => {
    const s = src("_pages/TeamHub-Customers");
    // The page's own head, tab strip and list; the chat thread, its details and the New chat and name dialogs are off (single user).
    const read = reads(part(s, "export function Page", "{(v.pgTeamOn)"), /\bv\.(pg\w+)/g);
    for (const k of OFF) read.delete(k);
    expect([...read].sort()).toEqual(["pgAsOf", "pgCo", "pgList", "pgPn", "pgTabs"]);
    const want = await design("list");
    const got = mine("list");
    expect([...read].filter((k) => !(k in want)), "read but not in the design").toEqual([]);
    expect([...read].filter((k) => !(k in got)), "read but missing here").toEqual([]);
    // The list's own keys, nested.
    for (const k of ["title", "sub", "search", "fLabel", "filters", "hasAdd", "addText", "add", "rows", "none", "noneAct", "noneLabel", "noneGo", "isNone", "q", "onQ"]) {
      expect(k in want.pgList, "design pgList." + k).toBe(true);
      expect(k in got.pgList, "pgList." + k).toBe(true);
    }
    for (const k of ["ready", "first", "loading", "unavailable", "retry"]) expect(k in got.pgPn, "pgPn." + k).toBe(true);
    for (const k of ["pgTeamOn", "pgCustOn", "pgAsOf", "pgDetails"]) expect(k in got, k).toBe(true);
  }, 30_000);

  it("every pg key the drawer board reads is a key the design gives and a key here", async () => {
    const s = src("_pages/CustomerDrawer");
    const read = reads(s, /\bv\.(pg\w+)/g);
    expect(read.size).toBeGreaterThan(12);
    const want = await design("drawer");
    const got = mine("drawer");
    expect([...read].filter((k) => !(k in want)), "read but not in the design").toEqual([]);
    expect([...read].filter((k) => !(k in got)), "read but missing here").toEqual([]);
  }, 30_000);

  it("every cp key the panel and its popups read is a key the design gives and a key here", async () => {
    const panel = src("_panels/PanelCustomer");
    const popups = src("_panels/PanelCustomerPopups");
    const top = reads(popups, /\bv\.(cp\w+)/g);
    const sub = new Set([...panel.matchAll(/\bv\.cp\?\.(\w+)/g)].map((m) => m[1]!));
    expect(sub.size).toBeGreaterThan(50);
    expect(top.size).toBeGreaterThan(15);
    for (const board of ["list", "drawer"] as const) {
      const want = await design(board);
      const got = mine(board);
      expect([...sub].filter((k) => !(k in want.cp)), board + ": cp read but not in the design").toEqual([]);
      expect([...sub].filter((k) => !(k in got.cp)), board + ": cp read but missing here").toEqual([]);
      expect([...top].filter((k) => !(k in want)), board + ": popup key read but not in the design").toEqual([]);
      expect([...top].filter((k) => !(k in got)), board + ": popup key read but missing here").toEqual([]);
    }
  }, 30_000);

  it("the item shapes carry the same field names", async () => {
    const l = await design("list");
    const m = mine("list");
    expect(fields(m.pgList.rows)).toEqual(fields(l.pgList.rows));
    expect(fields(m.pgTabs)).toEqual(fields(l.pgTabs));
    expect(fields(m.pgList.filters)).toEqual(fields(l.pgList.filters));
    expect(Object.keys(m.pgPn).sort()).toEqual(expect.arrayContaining(["first", "loading", "ready", "unavailable"]));
    expect(fields(m.cp.facts)).toEqual(fields(l.cp.facts));
    expect(fields(m.cp.links)).toEqual(fields(l.cp.links));
    expect(fields(m.cp.prefs)).toEqual(fields(l.cp.prefs));
    // The design's docs rows come in two kinds (drawn and delivery-log); the delivery-log kind carries the reason fields.
    expect(fields(m.cp.docs)).toEqual(fields(l.cp.docs).concat(fields(l.cp.docs).includes("why") ? [] : ["hasWhy", "why"]).sort());
    const d = await design("drawer");
    const n = mine("drawer");
    expect(fields(n.pgSwItems)).toEqual(fields(d.pgSwItems));
    expect(fields(n.pgStill)).toEqual(fields(d.pgStill));
    // The merge picker's rows are the design's CP-PICK rows.
    expect(fields(n.cpPickItems)).toEqual(fields(d.cpPickItems.length ? d.cpPickItems : [{ name: 1, meta: 1, on: 1, pick: 1 }]));
    expect(keys(n.cp).filter((k) => !(k in d.cp))).toEqual([]);
  }, 30_000);

  it("the design's pgTabs, rows and panel header words are the ones kept", async () => {
    const l = await design("list");
    const m = mine("list");
    expect(l.pgTabs.map((t: Bag) => [t.id, t.label, t.icon]).filter((t: string[]) => t[0] === "customers")).toEqual(m.pgTabs.map((t: Bag) => [t.id, t.label, t.icon]));
    expect(m.pgList.title).toBe(l.pgList.title);
    expect(m.pgList.search).toBe(l.pgList.search);
    expect(m.pgList.fLabel).toBe(l.pgList.fLabel);
    expect(m.pgList.filters[0].label).toBe(l.pgList.filters[0].label);
    expect(m.cp.prefs.map((p: Bag) => p.label)).toEqual(l.cp.prefs.map((p: Bag) => p.label));
    expect(m.cp.facts.map((f: Bag) => f.k)).toEqual(l.cp.facts.map((f: Bag) => f.k));
    expect(m.cp.dncLabel).toBe("Do not contact");
    expect(l.cp.dncLabel).toBe("Do not contact");
    expect(m.cpPickTitle).toBe("Merge with another customer");
  }, 30_000);
});
