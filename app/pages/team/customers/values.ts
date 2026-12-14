// Customers (A45): the values the generated TeamHub-Customers board's and CustomerDrawer board's Page(v) and PageAfter(v) read, built from the
// server's own answers (GET /customers and GET /customers/:id). A pure builder: no request, no hook, no DOM, no clock. The route fetches the data
// and supplies the actions; the sample build keeps drawing from app/sample/teamhub-customers-design.ts and customer-drawer-design.ts (once app/ui/legacy/), and nothing
// here reads those files' sample rows. Key names and item shapes follow their pageVals (copied here, not imported); the panel's are in panel.ts;
// tests/unit/customers-parity.test.ts keeps them from drifting.
//
// Single user (Carson, 2026-12-09): no conversations, threads, composer, drafts, new chat, Folders, Teams or Channels. A part with no server source
// sets its flag false and draws no sample rows; a part the markup draws with no live meaning is found by its place (CUSTOMERS_UNDRAWN).
import { initials, type Viewer } from "../../../lib/viewer";
import type { Bag } from "../../../ui/runtime";
import {
  addressLine, CUSTOMERS_UNDRAWN_PANEL, CUSTOMERS_UNDRAWN_TALK, FALLBACK_WORDS, jobLabel, LIST_DOWN_LINE, LIST_LOADING_LINE, panelValues, statusWord,
  type CustomerDetail, type CustomerRow, type LoadState, type PanelActions, type PanelUi,
} from "./panel";

export type { Channel, CustomerDetail, CustomerJob, CustomerRow, LoadState, PanelActions, PanelUi } from "./panel";
export { CUSTOMERS_UNDRAWN_PANEL, CUSTOMERS_UNDRAWN_TALK } from "./panel";

/** Which of the design's two boards is drawn: the Customers page (TeamHub-Customers) or the panel over a page (CustomerDrawer). */
export type Board = "list" | "drawer";

const NEUTRAL = "#8A97A6";
const noop = () => {};
const TRY_AGAIN = "Try again";

const MADE_BY_CODE_EN: readonly string[] = [...FALLBACK_WORDS, LIST_DOWN_LINE, LIST_LOADING_LINE, TRY_AGAIN];
/**
 * The same words as the Spanish walk writes them (their rows in public/words/es.json; tests/unit/customers-values.test.ts keeps the two in
 * step). The page decides its marks after every draw, when the walk may already have put these in place: a node reading "no registrado" is
 * still a word this code made, so it stays unmarked and turns back to English when the person switches language (review, 2026-12-10).
 */
export const MADE_BY_CODE_ES: Readonly<Record<string, string>> = {
  "not on file": "no registrado",
  "no address yet": "aún sin dirección",
  "no job yet": "aún sin trabajo",
  "Customers can't be shown right now.": "Los clientes no se pueden mostrar ahora.",
  "Reading the customers…": "Leyendo los clientes…",
  "Try again": "Intentar de nuevo",
};
const MADE_BY_CODE: readonly string[] = [...MADE_BY_CODE_EN, ...MADE_BY_CODE_EN.map((w) => MADE_BY_CODE_ES[w]).filter((w): w is string => !!w)];
/**
 * True when a node's text is (or, between " · ", holds) a word this code made up, not a record's own text. The page marks a node data-sh-nw
 * (the Spanish walk leaves it as typed) only when this is false, so "not on file" and "no address yet" read in the person's language and a
 * name or an address does not.
 */
export const madeByCode = (text: string | null | undefined): boolean => String(text ?? "").split(" · ").some((seg) => MADE_BY_CODE.includes(seg.trim()));

/**
 * Parts the Team Hub board draws unconditionally that have no live meaning, found by their place in the pinned markup and never by their label:
 * in Español the word walk (app/shell/words.ts) rewrites every label. "Message everyone" and "New chat" are the two buttons of the header's
 * actions, the hint is the paragraph after the tab strip, and the panel's two (the read-only line that names the design's sample people, and
 * "Team on this customer", which has no source). These hold in every state; CUSTOMERS_UNDRAWN_TALK holds for a viewer with talk on.
 * tests/unit/customers-values.test.ts checks each against the pinned markup.
 */
export const CUSTOMERS_UNDRAWN = [
  ".th-head > .th-acts > .th-bi:nth-child(1)",
  ".th-head > .th-acts > .th-bi:nth-child(2)",
  ".th-tabsw > .th-hint",
  ...CUSTOMERS_UNDRAWN_PANEL,
] as const;

/** Every selector to hide for this viewer: the always-on ones, and the talk-on ones unless he is the General contractor. */
export function customersUndrawn(viewer: Pick<Viewer, "seat">): readonly string[] {
  return viewer.seat === "gc" ? CUSTOMERS_UNDRAWN : [...CUSTOMERS_UNDRAWN, ...CUSTOMERS_UNDRAWN_TALK];
}

/** What the person has typed or picked, kept by the page between renders. */
export interface CustomersUi extends PanelUi {
  /** The list's search text. */
  q?: string;
  /** The switcher's search text. */
  swQ?: string;
}

export interface CustomersActions extends PanelActions {
  /** A row picked: open this customer. */
  pick?(id: string): void;
  search?(q: string): void;
  swOpen?(e?: unknown): void;
  swSearch?(q: string): void;
  /** Close the panel (the drawer's X, its scrim and Esc). */
  close?(e?: unknown): void;
}

export interface CustomersInput {
  viewer: Viewer;
  board: Board;
  /** GET /customers: its state and rows. */
  list: { state: LoadState; customers: readonly CustomerRow[] };
  /** The customer the panel opens: the address names it on the drawer; on the list, the row open (absent: the first row). */
  selectedId?: string | null;
  /** GET /customers/:id for the selected customer. */
  panel: { state: LoadState; detail: CustomerDetail | null };
  ui?: CustomersUi;
  actions?: CustomersActions;
  /** The shell's own values (sh* keys, kitAnch, $link). Anything missing takes a safe default. */
  office?: Bag;
  timeZone?: string;
}

/** The row the list marks open: the one named, else the first. */
export function selectedOf(customers: readonly CustomerRow[], id: string | null | undefined): CustomerRow | null {
  return customers.find((c) => c.id === id) ?? customers[0] ?? null;
}

/** The shell's own keys with safe defaults, then whatever the office layout passes. */
function shellKeys(office: Bag | undefined, pop: string | null | undefined): Bag {
  return {
    shPageOk: true, shPageDenied: false, shPermTitle: "", shPermText: "", shPermLink: "", shPermHref: "",
    shx: {}, shOpen: {}, shp: { PGSWITCH: pop === "PG-SWITCH", CPPICK: pop === "CP-PICK" }, kitAnch: "", shMenuKey: noop,
    ...Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k))),
  };
}

const countWord = (n: number) => (n === 1 ? "1 customer" : n + " customers");

export function customersValues(input: CustomersInput): Bag {
  const { viewer, list } = input;
  const ui = input.ui ?? {};
  const act = input.actions ?? {};
  const gc = viewer.seat === "gc";
  const loaded = list.state === "ready";
  const rows = list.customers;
  const cur = selectedOf(rows, input.selectedId);
  const q = (ui.q ?? "").trim().toLowerCase();
  const firstJob = (c: CustomerRow) => c.jobs[0];
  const line = (c: CustomerRow) => addressLine(firstJob(c));

  // The Team Hub board's pgPn: ready with no rows draws "No customers yet." (pgList.none), never the design's "No conversations yet." + New chat.
  // The design's own loading and failed lines say "conversations", so pgPn.loading and pgPn.unavailable stay false (nothing is drawn while a read is
  // out). A failed read draws in the list's none slot with its own words and a button that stays (the toast's Retry goes after 15 seconds): `ready`
  // opens the pane, and pgList says "can't be shown", never "none".
  const down = list.state === "unavailable";
  const pn = { ready: loaded || down, first: false, loading: false, unavailable: false, offline: false, retry: act.retry ?? noop };

  // ---- the list's rows: the second line is the first job's address, never a phone number (no role gets a phone here)
  const stoppedAll = (c: CustomerRow) => c.doNotContact.call && c.doNotContact.text && c.doNotContact.email;
  const rowOf = (c: CustomerRow) => {
    const j = firstJob(c);
    const chip = c.doNotContact.optedOut ? "Opted out" : stoppedAll(c) ? "Do not contact" : "";
    return {
      id: c.id, ini: initials(c.name), avc: "th-avC", avs: "", name: c.name, chip, hasChip: !!chip, when: "", msg: line(c),
      hasJob: !!j, job: j ? jobLabel(j) : "", sw: "background:" + NEUTRAL, draft: false, unread: "0", hasN: false, n: 0,
      cur: c.id === cur?.id ? "true" : "false", pick: () => act.pick?.(c.id),
    };
  };
  const shown = q ? rows.filter((c) => (c.name + " " + line(c)).toLowerCase().includes(q)) : rows;
  const sub = !loaded ? "" : gc ? "Contact details, read only" : countWord(rows.length);
  const pgList = {
    title: "Customers", sub, search: "Search customers and addresses", fLabel: "Show",
    // Only All has a source: the server already limits Sales to their own jobs' customers, and no job here names who is accountable.
    filters: loaded ? [{ label: "All", n: String(rows.length), on: "true", pick: noop }] : [],
    hasAdd: false, addText: "", add: null,
    rows: shown.map(rowOf),
    none: down ? LIST_DOWN_LINE : q ? "No customer matches." : "No customers yet.",
    noneAct: down, noneLabel: down ? TRY_AGAIN : "", noneGo: down ? (act.retry ?? noop) : null,
    isNone: down || (loaded && !shown.length), q: ui.q ?? "", onQ: (e: { target?: { value?: string } }) => act.search?.(e.target?.value ?? ""),
  };

  const { cp, ...popups } = panelValues({ viewer, state: input.panel.state, detail: input.panel.detail, customers: rows, customersState: list.state, ui, actions: act, timeZone: input.timeZone }) as Bag & { cp: Bag };
  const out: Bag = {
    ...shellKeys(input.office, ui.pop),
    // The tab strip is Customers only (single user). The People link keeps its old address.
    pgTabs: [{ id: "customers", label: "Customers", icon: "cpi-cust", n: "0", hasN: false, nWord: "", on: "true", pick: noop }],
    pgCo: viewer.companyName, pgList, pgPn: pn, pgAsOf: false,
    pgTeamOn: false, pgCustOn: true, pgDetails: false, pgDetailsOn: "false", pgDetailsToggle: noop,
    cp, ...popups,
  };
  if (input.board === "list") return out;

  // ---- the drawer board: the switcher, the still behind, the note and the links
  const d = input.panel.detail;
  const swQ = (ui.swQ ?? "").trim().toLowerCase();
  const swRows = rows
    .filter((c) => !swQ || (c.name + " " + c.jobs.map((j) => j.jobNumber).join(" ") + " " + line(c)).toLowerCase().includes(swQ))
    .map((c) => ({
      name: c.name, sub: (c.jobs.map((j) => j.jobNumber).join(", ") || "no job yet") + (firstJob(c) ? " · " + statusWord(firstJob(c)!.status) : ""),
      sw: "background:" + NEUTRAL, cur: c.id === (d?.id ?? cur?.id) ? "true" : "false", pick: () => act.pick?.(c.id),
    }));
  // The switcher's only slot besides its rows is the fixed "No customer matches.", which is a ready list's answer. A list that is loading or
  // failed is one row that says so; the failed one is a button that reads the list again.
  const swItems = loaded ? swRows
    : [{ name: down ? LIST_DOWN_LINE : LIST_LOADING_LINE, sub: down ? TRY_AGAIN : "", sw: "background:" + NEUTRAL, cur: "false", pick: down ? (act.retry ?? noop) : noop }];
  const seen = new Set<string>();
  const still = rows.flatMap((c) => c.jobs.map((j) => ({ id: j.jobNumber, key: j.projectId, step: statusWord(j.status), sw: "background:" + NEUTRAL, cust: c.name })))
    .filter((j) => (seen.has(j.key) ? false : (seen.add(j.key), true))).slice(0, STILL_MAX).map(({ key: _k, ...j }) => j);
  const merged = d?.mergedContactIds.length ?? 0;
  return {
    ...out,
    pgSub: sub, pgFullHref: "/team/customers", pgCloseGo: (e: unknown) => act.close?.(e),
    pgNote: d && merged ? d.name + ": " + (merged === 1 ? "1 other contact record is merged into this customer." : merged + " other contact records are merged into this customer.") : "",
    pgHasNote: !!d && merged > 0,
    pgSwAria: "Switch customer." + (d ? " Open now: " + d.name : ""), pgSwX: ui.pop === "PG-SWITCH" ? "true" : "false",
    pgSwOpen: (e: unknown) => act.swOpen?.(e), pgSwQ: ui.swQ ?? "", pgSwIn: (e: { target?: { value?: string } }) => act.swSearch?.(e.target?.value ?? ""),
    pgSwItems: swItems, pgSwNone: loaded && !swItems.length, pgStill: still, pgStillOn: still.length > 0,
  };
}

/** The most jobs the still behind the drawer lists. */
const STILL_MAX = 12;
