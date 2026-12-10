// A5: the office layout's popups before their data (app/shell/popups/live.ts). Every popup is opened in turn, for each
// office role, and its markup is walked as React elements (so the handlers are seen, not only the HTML): no control
// that can be used does nothing, every button has a name, no heading is empty, no menu or group is drawn without an
// item, no person's name from the design's sample data and no clock time (the design's fixed sample times) is shown,
// online and offline. The parts the office layout's own sheet leaves undrawn (app/shell/popups/live.css) are left out of
// the walk, and the sheet is checked to hide them.
import { readFileSync } from "node:fs";
import { Fragment, isValidElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { viewerFrom, type Viewer } from "../../app/lib/viewer";
import { PEOPLE } from "../../fixtures/canvas/registry";
import { HeaderBar } from "../../app/ui/generated/_shell/Header";
import { Popups } from "../../app/ui/generated/_shell/Popups";
import { Popups as OfficePopups } from "../../app/shell/popups/Popups";
import type { Bag } from "../../app/ui/runtime";
import { NOTICE_LABELS } from "../../app/shell/notice-labels";
import { LIVE_LOCAL, liveValues, officeBag, thisWeek, type LiveLocal } from "../../app/shell/popups/live";
import { PopupManager, POPUP_IDS } from "../../app/shell/popups/manager";
import { localStore } from "../../app/shell/popups/state";
import { SIGN_IN_PATH } from "../../app/shell/signout";
import { NO_PEOPLE, viewerRecord } from "../support/viewer-record";

/** One element of the drawn markup: its tag, its props, and what is inside it. */
type Node = string | { tag: string; props: Record<string, unknown>; kids: Node[] };

/** The element tree of `n`, with every function component called and every fragment flattened. */
function tree(n: ReactNode): Node[] {
  if (n === null || n === undefined || typeof n === "boolean") return [];
  if (typeof n === "string" || typeof n === "number") return [String(n)];
  if (Array.isArray(n)) return n.flatMap(tree);
  if (!isValidElement(n)) return [];
  const props = (n.props ?? {}) as Record<string, unknown> & { children?: ReactNode };
  if (n.type === Fragment) return tree(props.children);
  if (typeof n.type === "function") return tree((n.type as (p: unknown) => ReactNode)(props));
  if (typeof n.type !== "string") return tree(props.children);
  return [{ tag: n.type, props, kids: tree(props.children) }];
}

/**
 * Left undrawn by live.css: Help's support contact row with no contact, the alerts switch's row with no state, and,
 * offline, the design's sample time in the connection popup (`[data-sh-pop="CONN"] .sh-off`) and in the Notifications
 * header (`#sh-ntf .sh-asof`). `pop` is the popup the node is inside.
 */
function undrawn(n: Exclude<Node, string>, pop: string, parent?: Exclude<Node, string>, nth = 0): boolean {
  const cls = String(n.props.className ?? "");
  if (pop === "CONN" && cls.split(" ").includes("sh-off")) return true;
  if (pop === "P-06" && cls.split(" ").includes("sh-asof")) return true;
  // A21, single user: the rail's mention button (the 4th button of the formatting bar, P-11) and its My tasks / Team switch (the
  // first thing in the body, P-12). By place, as live.css has them: Español rewrites the labels.
  if (pop === "P-11" && n.tag === "button" && String(parent?.props.className ?? "") === "rt-edbar" && nth === 4) return true;
  if (pop === "P-12" && cls === "rt-seg" && parent?.props.id === "rt-body" && nth === 1) return true;
  if (cls === "sh-addr") {
    const first = n.kids.find((k) => typeof k !== "string");
    return !!first && typeof first !== "string" && first.tag === "span" && first.kids.length === 0;
  }
  return n.tag === "li" && n.kids.some((k) => typeof k !== "string" && k.props.id === "sh-alerts" && k.props["aria-checked"] === undefined);
}

const text = (n: Node): string => (typeof n === "string" ? n : n.tag === "svg" ? "" : n.kids.map(text).join(""));
/** Every drawn element of `ns`, depth first; `pop` is the popup they are inside. */
function* all(ns: Node[], pop = "", parent?: Exclude<Node, string>): Generator<Exclude<Node, string>> {
  const els = ns.filter((k): k is Exclude<Node, string> => typeof k !== "string");
  for (const n of els) {
    const inside = typeof n.props["data-sh-pop"] === "string" ? (n.props["data-sh-pop"] as string) : pop;
    if (undrawn(n, inside, parent, els.indexOf(n) + 1)) continue;
    yield n;
    yield* all(n.kids, inside, n);
  }
}

/** The text a person sees in `n`: only what is drawn (live.css's undrawn parts left out). */
function shownText(n: Exclude<Node, string>): string {
  const own = (k: Node, pop: string, parent?: Exclude<Node, string>, nth = 0): string => {
    if (typeof k === "string") return k;
    const inside = typeof k.props["data-sh-pop"] === "string" ? (k.props["data-sh-pop"] as string) : pop;
    if (k.tag === "svg" || undrawn(k, inside, parent, nth)) return "";
    const els = k.kids.filter((c) => typeof c !== "string");
    return k.kids.map((c) => own(c, inside, k, typeof c === "string" ? 0 : els.indexOf(c) + 1)).join("");
  };
  return own(n, "");
}

/** A clock time such as the design's "10:12 am": no popup shows one before the app keeps the real time. */
const CLOCK = /\b\d{1,2}:\d{2}\s*[ap]\.?m/i;

/** The problems in one open popup's subtree, each as a short sentence. */
function problems(root: Exclude<Node, string>): string[] {
  const out: string[] = [];
  const fn = (x: unknown) => typeof x === "function";
  const time = CLOCK.exec(shownText(root));
  if (time) out.push(`a clock time is shown: "${time[0]}"`);
  for (const n of all([root])) {
    const p = n.props;
    const off = !!p.disabled;
    const label = String(p["aria-label"] ?? "").trim() || (p["aria-labelledby"] ? "labelled" : "") || text(n).trim() || String(p.title ?? "").trim();
    const say = (what: string) => out.push(`<${n.tag}${p.id ? "#" + String(p.id) : ""}${p.className ? "." + String(p.className).split(" ")[0] : ""}> "${label.slice(0, 40)}": ${what}`);
    if (n.tag === "button") {
      if (!label) say("a button with no name");
      if (!off && !fn(p.onClick)) say("a button that does nothing");
    }
    if (n.tag === "a" && !off && (typeof p.href !== "string" || !p.href || p.href === "#")) say("a link that goes nowhere");
    if ((n.tag === "input" || n.tag === "textarea" || n.tag === "select") && !off && !p.readOnly && !fn(p.onChange)) say("a field that takes no typing");
    if (/^h[1-6]$/.test(n.tag) && !text(n).trim()) say("an empty heading");
    if (p.role === "menu" && ![...all(n.kids)].some((k) => String(k.props.role ?? "").startsWith("menuitem"))) say("a menu with no item");
    if (p.role === "group" && ![...all(n.kids)].some((k) => k.tag === "button" || k.tag === "a" || k.tag === "input")) say("a group with nothing in it");
  }
  return out;
}

const viewer = (role: "owner_admin" | "estimator"): Viewer => viewerFrom(viewerRecord({ userId: "u1", name: "Pat Example", role, companyName: "Example Roofing" }));

/** The office layout's bag with `id` open, as app/routes/_office.tsx composes it. */
function bagWith(v: Viewer, id: string | null, query = "", local: LiveLocal = LIVE_LOCAL, offline = false): Bag {
  const m = new PopupManager(localStore());
  if (id) m.open(id, null);
  return officeBag(m, {
    viewer: v,
    pathname: "/",
    side: { open: true, touched: false, toggle: () => undefined },
    narrow: false,
    act: NO_PEOPLE,
    offline,
    keys: true,
    onKeys: () => undefined,
    query,
    onQuery: () => undefined,
    local,
    onLocal: () => undefined,
    now: new Date("2026-11-25T15:00:00-06:00"),
  });
}

/** The drawn element of popup `id`: the header's popups, the rail mini popup, the sheets and Settings. */
function popupRoot(b: Bag, id: string): Exclude<Node, string> | undefined {
  for (const n of all([...tree(HeaderBar(b)), ...tree(Popups(b))])) if (n.props["data-sh-pop"] === id) return n;
  return undefined;
}

describe("the office layout's popups before their data: nothing drawn does nothing (A5)", () => {
  for (const role of ["owner_admin", "estimator"] as const) {
    for (const id of POPUP_IDS) {
      it(`${id}, as ${role}`, () => {
        // P-21 and P-22 are the Dashboard's own menus: only that page opens them, with its rows, when it moves into the
        // office layout (A7a); no office page draws their buttons before then.
        if (id === "P-21" || id === "P-22") return;
        const b = bagWith(viewer(role), id, id === "P-01" ? "ab" : "");
        const root = popupRoot(b, id);
        // CONN is drawn only offline.
        if (!root) return;
        expect(problems(root)).toEqual([]);
      });
    }
  }

  for (const role of ["owner_admin", "estimator"] as const) {
    it(`offline, as ${role}: every popup, the connection popup and the Notifications header included, shows no sample time`, () => {
      for (const id of POPUP_IDS) {
        if (id === "P-21" || id === "P-22") continue;
        const root = popupRoot(bagWith(viewer(role), id, id === "P-01" ? "ab" : "", LIVE_LOCAL, true), id);
        if (!root) continue;
        expect(problems(root), `${id} offline`).toEqual([]);
      }
      // Both are drawn offline, and the sample time is in their markup: the walk would see it if live.css did not hide it.
      for (const id of ["CONN", "P-06"]) {
        const root = popupRoot(bagWith(viewer(role), id, "", LIVE_LOCAL, true), id);
        expect(root, `${id} is drawn offline`).toBeDefined();
        expect(text(root!), `${id}'s markup holds the design's sample time`).toMatch(CLOCK);
        expect(shownText(root!), `${id} shows no clock time`).not.toMatch(CLOCK);
      }
    });
  }

  it("the popups every office role can open are drawn and checked", () => {
    for (const role of ["owner_admin", "estimator"] as const) {
      for (const id of ["P-01", "P-02", "P-05", "P-06", "P-07", "P-08", "P-09", "P-10", "P-11", "P-12", "P-13", "P-14"]) {
        expect(popupRoot(bagWith(viewer(role), id, id === "P-01" ? "ab" : ""), id), `${id} as ${role}`).toBeDefined();
      }
    }
  });

  it("typing in Notes and Tasks is kept; saving stays off until their records exist", () => {
    let got: Partial<LiveLocal> = {};
    const m = new PopupManager(localStore());
    const v = liveValues(m, { viewer: viewer("estimator"), query: "", offline: false, keys: true, onKeys: () => undefined, act: NO_PEOPLE, local: { ...LIVE_LOCAL, note: "Call back", task: "Order" }, onLocal: (p) => (got = { ...got, ...p }) });
    expect(v).toMatchObject({ shNoteDraft: "Call back", shNoteEmpty: true, shTaskDraft: "Order", shTaskNo: true });
    (v.shNoteInput as (e: { target: { value: string } }) => void)({ target: { value: "Call back today" } });
    (v.shTaskInput as (e: { target: { value: string } }) => void)({ target: { value: "Order shingles" } });
    expect(got).toMatchObject({ note: "Call back today", task: "Order shingles" });
  });

  it("the search filter keeps one place at least, as the template does", () => {
    let got: Partial<LiveLocal> = {};
    const one = { ...LIVE_LOCAL, searchIn: { Customers: false, Addresses: false, Notes: false, Documents: false } };
    const m = new PopupManager(localStore());
    const v = liveValues(m, { viewer: viewer("owner_admin"), query: "", offline: false, keys: true, onKeys: () => undefined, act: NO_PEOPLE, local: one, onLocal: (p) => (got = { ...got, ...p }) });
    expect(v).toMatchObject({ shFiltSome: true, shFiltAria: "Search in: jobs only" });
    (v.shFilts as { pick: () => void }[])[0]!.pick();
    expect(got).toEqual({ filtMsg: "Search needs at least one place" });
  });

  it("the calendar's week is this week in Central time, today marked", () => {
    expect(thisWeek(new Date("2026-11-25T15:00:00-06:00")).map((d) => d.n + (d.today ? "*" : ""))).toEqual(["22", "23", "24", "25*", "26", "27", "28"]);
    // Saturday 11:30 pm in Sioux Falls is Sunday in UTC: still Saturday's week.
    expect(thisWeek(new Date("2026-11-29T05:30:00Z")).find((d) => d.today)).toMatchObject({ day: "Saturday", date: "Nov 28" });
  });

  it("names nobody but the person signed in: no name from the design's sample people", () => {
    const names = [...new Set(Object.values(PEOPLE as Record<string, { name: string }>).flatMap((p) => p.name.split(/\s+/)).filter((w) => /^[A-Z][a-z]{2,}$/.test(w)))];
    expect(names.length).toBeGreaterThan(3);
    const words = JSON.stringify(NOTICE_LABELS);
    for (const role of ["owner_admin", "estimator"] as const) {
      for (const id of POPUP_IDS) {
        const root = popupRoot(bagWith(viewer(role), id, id === "P-01" ? "ab" : ""), id);
        const shown = root ? text(root) : "";
        for (const n of names) {
          expect(shown, `${id} as ${role}`).not.toMatch(new RegExp("\\b" + n + "\\b"));
          expect(words).not.toMatch(new RegExp("\\b" + n + "\\b"));
        }
      }
    }
  });

  it("Sign out in the profile menu is the item the office layout signs out on (app/shell/signout.ts)", () => {
    for (const role of ["owner_admin", "estimator"] as const) {
      const root = popupRoot(bagWith(viewer(role), "P-07"), "P-07")!;
      const out = [...all([root])].filter((n) => n.tag === "a" && n.props.role === "menuitem" && text(n).trim() === "Sign out");
      expect(out, `one Sign out as ${role}`).toHaveLength(1);
      expect(out[0]!.props.href, "the address the sign-out press is caught on").toBe(SIGN_IN_PATH);
    }
    expect(readFileSync(new URL("../../app/routes/_office.tsx", import.meta.url), "utf8")).toMatch(/import \{ useSignOut \} from "\.\.\/shell\/signout";[^]*\n  useSignOut\(m\);/);
  });

  it("the office layout's sheet leaves the two unset parts undrawn, and the layout loads it", () => {
    const css = readFileSync(new URL("../../app/shell/popups/live.css", import.meta.url), "utf8");
    expect(css).toContain("#sv-help > .sh-addr:has(> span:first-child:empty)");
    expect(css).toContain(".sv-setlist > li:has(> #sh-alerts:not([aria-checked]))");
    expect(css).toContain('[data-sh-pop="CONN"] .sh-off');
    expect(css).toContain("#sh-ntf .sh-asof");
    // By place, never by label: Español rewrites the labels (app/shell/words.ts).
    expect(css).toContain('[data-sh-pop="P-11"] .rt-edbar > button:nth-child(4)');
    expect(css).toContain('[data-sh-pop="P-12"] .rt-body > .rt-seg:first-child');
    expect(css).toContain('[data-sh-pop="P-13"] .rt-qa > button:last-child');
    expect(css).not.toMatch(/aria-label/);
    expect(readFileSync(new URL("../../app/routes/_office.tsx", import.meta.url), "utf8")).toMatch(/import live from "\.\.\/shell\/popups\/live\.css\?url"[^]*\[shell, kit, live\]/);
  });
});

describe("the header's switchers and sheets drawn from the real viewer (A13)", () => {
  const two = (role: "owner_admin" | "estimator") =>
    viewerFrom(
      viewerRecord({
        role,
        companyId: "c1",
        companyName: "Acme Roofing",
        companies: [
          { id: "c1", name: "Acme Roofing", current: true },
          { id: "c2", name: "Beta Roofing", current: false },
        ],
        teams: [
          { id: "t1", name: "Team 1", revision: 1, current: true },
          { id: "t2", name: "Team 2 · North", revision: 1, current: false },
        ],
      }),
    );

  it("the company menu lists the person's own companies and, for the Owner, offers to add one", () => {
    const owner = text(popupRoot(bagWith(two("owner_admin"), "P-03"), "P-03")!);
    expect(owner).toContain("Acme Roofing");
    expect(owner).toContain("Beta Roofing");
    expect(owner).toContain("Add a company");
    const est = text(popupRoot(bagWith(two("estimator"), "P-03"), "P-03")!);
    expect(est).toContain("Beta Roofing");
    expect(est).not.toContain("Add a company");
  });

  it("the team menu lists the company's teams and, for the Owner, offers to add one", () => {
    expect(text(popupRoot(bagWith(two("owner_admin"), "P-04"), "P-04")!)).toMatch(/Team 1[^]*Team 2 · North[^]*Add a team/);
    expect(text(popupRoot(bagWith(two("estimator"), "P-04"), "P-04")!)).not.toContain("Add a team");
  });

  it("the sheet's patch merges into the newest sheet state, not the one drawn", () => {
    const m = new PopupManager(localStore());
    let latest: LiveLocal = { ...LIVE_LOCAL, sheet: { ...LIVE_LOCAL.sheet, draft: "typed later", busy: true } };
    const v = liveValues(m, {
      viewer: two("owner_admin"), query: "", offline: false, keys: true, onKeys: () => undefined, act: NO_PEOPLE,
      local: LIVE_LOCAL, // the render this handler was made in: its draft is empty
      onLocal: (p) => (latest = { ...latest, ...(typeof p === "function" ? p(latest) : p) }),
    }) as Record<string, any>;
    v.shDraftInput({ target: { value: "typed later too" } });
    expect(latest.sheet.draft).toBe("typed later too");
    expect(latest.sheet.busy).toBe(true); // the render's own (not busy) sheet did not overwrite the newer one
  });

  it("the four sheets are drawn with the design's title, field and button, and a limit of 60 on the field", () => {
    const want: [string, string, string][] = [["P-03a", "Rename company", "Save"], ["P-03b", "Add a company", "Add"], ["P-04a", "Rename team", "Save"], ["P-04b", "Add a team", "Add team"]];
    for (const [id, title, ok] of want) {
      const root = popupRoot(bagWith(two("owner_admin"), id), id)!;
      expect(root, id).toBeDefined();
      const heads = [...all([root])].filter((n) => n.tag === "h2").map(text);
      expect(heads, id).toEqual([title]);
      const field = [...all([root])].find((n) => n.tag === "input")!;
      expect(field.props.maxLength, id).toBe(60);
      expect([...all([root])].some((n) => n.tag === "button" && text(n).trim() === ok), id).toBe(true);
    }
  });
});


describe("Show revenue totals in Settings and its confirm sheet, from the real switches (A16a)", () => {
  const rows = (on: string[]) =>
    (["owner_admin", "project_manager", "estimator", "general_contractor"] as const).map((role) => ({ role, on: on.includes(role), who: role === "owner_admin" ? "Pat Example" : "" }));
  const owner = (on: string[]) => viewerFrom(viewerRecord({ userId: "u1", name: "Pat Example", role: "owner_admin", revenueSwitches: rows(on) }));
  /** The office bag with `id` open, the revenue state kept as the layout keeps it, and the calls recorded. */
  function setup(on: string[], id: string, state: LiveLocal["revenue"] = LIVE_LOCAL.revenue) {
    const m = new PopupManager(localStore());
    m.open(id, null);
    const calls: string[] = [];
    let latest: LiveLocal = { ...LIVE_LOCAL, revenue: state };
    const bag = officeBag(m, {
      viewer: owner(on), pathname: "/", side: { open: true, touched: false, toggle: () => undefined }, narrow: false,
      act: { ...NO_PEOPLE, setRevenue: async (role, v) => (calls.push(role + " " + v), { ok: true }) },
      offline: false, keys: true, onKeys: () => undefined, query: "", onQuery: () => undefined, local: latest,
      onLocal: (p) => (latest = { ...latest, ...(typeof p === "function" ? p(latest) : p) }),
      now: new Date("2026-11-25T15:00:00-06:00"),
    });
    return { m, bag, calls, local: () => latest };
  }
  const switchesOf = (b: Bag) => [...all(tree(Popups(b)))].filter((n) => n.props.role === "switch");

  it("draws the four switches off for a new company, the Owner's included, with the people who hold each role", () => {
    const { bag } = setup([], "P-08");
    const sw = switchesOf(bag);
    expect(sw.map((n) => n.props["aria-label"])).toEqual(["Show revenue totals to Owner", "Show revenue totals to Project manager", "Show revenue totals to Sales", "Show revenue totals to General contractor"]);
    expect(sw.map((n) => n.props["aria-checked"])).toEqual(["false", "false", "false", "false"]);
    expect(text(popupRoot(bag, "P-08")!)).toContain("Pat Example");
    expect(problems(popupRoot(bag, "P-08")!)).toEqual([]);
  });

  it("draws the Owner's switch on once the server says so; turning a switch on asks first, turning it off does not", () => {
    const on = setup(["owner_admin"], "P-08");
    expect(switchesOf(on.bag).map((n) => n.props["aria-checked"])).toEqual(["true", "false", "false", "false"]);
    (switchesOf(on.bag)[0]!.props.onClick as () => void)();
    expect(on.calls).toEqual(["owner_admin false"]);
    const off = setup(["owner_admin"], "P-08");
    (switchesOf(off.bag)[3]!.props.onClick as () => void)();
    expect(off.calls).toEqual([]); // nothing is saved before the confirm
    expect(off.local().revenue.role).toBe("general_contractor");
    expect(off.m.state.open).toBe("P-118");
  });

  it("the confirm sheet names the role, offers Cancel and Turn on, and Turn on saves with the yes", async () => {
    const s = setup([], "P-118", { role: "general_contractor", busy: false });
    const sheet = [...all(tree(OfficePopups({ bag: s.bag })))].find((n) => n.props["data-sh-pop"] === "P-118")!;
    expect(sheet).toBeDefined();
    expect([...all([sheet])].filter((n) => n.tag === "h2").map(text)).toEqual(["Show revenue totals to the General contractor?"]);
    expect(text(sheet)).toContain("Everyone with this role will see company paid and outstanding totals on the Dashboard and in Reports.");
    expect(problems(sheet)).toEqual([]);
    const turnOn = [...all([sheet])].find((n) => n.tag === "button" && text(n).trim() === "Turn on")!;
    (turnOn.props.onClick as () => void)();
    expect(s.calls).toEqual(["general_contractor true"]);
    // No sheet is drawn for a role that was not asked about.
    expect([...all(tree(OfficePopups({ bag: setup([], "P-08").bag })))].some((n) => n.props["data-sh-pop"] === "P-118")).toBe(false);
  });
});
