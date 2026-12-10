// What the office layout's popups show before their data exists (A5). The popups open, close and move as designed
// (./manager.ts, ./values.ts); their lists come from the tasks that build each record: notices with A20a (./notices.ts), search with
// A20b (./search.ts), Help's support message and the New menu with A20c (./help.ts, ./new-menu.ts), companies and teams with A13 (./people.ts), the rail tools with
// A21 to A23, the settings held at unknown with A18, View as with A16b, languages with A39a.
// Until then each list is empty and the popup shows the design's own empty state. Nothing here is sample data, and no
// person is named but the one signed in.
//
// Every control a popup draws does something true now (tests/unit/live-popups.test.ts walks each popup for each role):
// the search filter keeps the places to search in, Notes and Tasks save the person's own notes and tasks (A21, ./rail.ts; with no
// records read, Save note and Add stay off), the calendar shows the feed's week (A22, ./rail-cal.ts), Activity's filter and Tasks' "My tasks /
// Team" switch, the language list has English, the one language there is. Two parts of the pinned markup cannot be
// switched off by a value: Settings' "Alerts on this device" switch (A20a), and, offline,
// the design's fixed sample time "As of 10:12 am" in the connection popup and the Notifications header (until the app
// keeps a real last-read time). The office layout's own sheet (./live.css) leaves them undrawn.
//
// Role rules (permissions.md; the shell template's own gates): only the Owner/Admin sees the revenue-total switches and
// the settings held at unknown in Settings; everyone else sees their own access there instead. View as is the Owner's
// and is off until A16b. Renaming or adding a company or a team is the Owner's (A13). The notices each
// person can choose are their role's own.
import { ROLE_LABEL } from "../../lib/people";
import type { Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";
import { initials } from "../../lib/viewer";
import { shellBag } from "../bag";
import { toTop } from "../hooks";
import { navFor, shellHref } from "../links";
import { NO_NOTICE_ACTIONS, NO_NOTICES, noticeCounts, type NoticeActions, type NoticeState } from "../notices";
import type { PeopleActions } from "../people";
import { NO_SEARCH, type SearchState } from "../search";
import type { Help } from "../help";
import type { PopupManager } from "./manager";
import { helpValues } from "./help";
import { newMenuValues } from "./new-menu";
import { noticeValues } from "./notices";
import { NO_SHEET, peopleValues, type SheetState } from "./people";
import { railValues, type RailActions, type RailState } from "./rail";
import { NO_RAIL_CAL, railCalValues, type RailCalState } from "./rail-cal";
import { mergeBadges, NO_RAIL_READ, railActivityValues, railWebsiteValues, type RailActivityState, type RailBadges, type RailWebsiteState } from "./rail-activity";
import { searchKey, searchTotal, searchValues } from "./search";
import { NO_REVENUE, revenueValues, type RevenueState } from "./revenue";

/** The notices a person can choose in Settings, by seat: the shell template's own words. */
export const NOTICES_FOR: Readonly<Record<Viewer["seat"], readonly string[]>> = {
  gc: ["Deliveries and delivery check-ins", "Site reviews before an install", "Open punch items on your jobs", "Change orders you sent for pricing"],
  pm: ["Quote versions waiting for approval", "Jobs to assign", "Readiness sign-offs", "Leads waiting on a first call"],
  owner: ["Leads waiting on a first call", "Visits and inspections to confirm", "The Owner’s approvals and returns on your quotes", "Change orders waiting on the Owner"],
  sales: ["Leads waiting on a first call", "Visits and inspections to confirm", "The Owner’s approvals and returns on your quotes", "Change orders waiting on the Owner"],
};

/** The places search looks in (the shell template's own list for every office role; the crew phone has no search). */
export const SEARCH_IN = ["Jobs", "Customers", "Addresses", "Messages", "Notes", "Documents"] as const;

/** Activity's filter (the shell template's own, for every office role). */
const ACT_FILTERS = [
  ["all", "All"],
  ["cust", "Customers"],
  ["team", "Team"],
  ["ment", "Mentions"],
] as const;

/** The company's clock: the calendar's week is Sioux Falls's (constants.md, the rules pack's time zone). */
const ZONE = "America/Chicago";

/** Retained for tests/unit/live-popups.test.ts; the popup's week is the feed's now. This week, Sunday to Saturday, in Central time: each day's weekday, date and whether it is today. */
export function thisWeek(now: Date): { day: string; date: string; n: string; today: boolean }[] {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, year: "numeric", month: "numeric", day: "numeric", weekday: "short" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  const y = Number(get("year"));
  const mo = Number(get("month")) - 1;
  const d = Number(get("day"));
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" });
  const date = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  return [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const at = new Date(Date.UTC(y, mo, d - dow + i, 12));
    return { day: day.format(at), date: date.format(at), n: String(at.getUTCDate()), today: i === dow };
  });
}

/** What the office layout keeps for its popups between renders (React state in app/routes/_office.tsx). */
export interface LiveLocal {
  /** The notifications tab: needs you, or all. */
  ntTab: "needs" | "all";
  /** What is typed in Notes and Tasks: kept while the person works, saved by nothing until A21 to A23. */
  note: string;
  task: string;
  /** Tasks: the person's own, or the team's. */
  taskView: "mine" | "team";
  /** The search filter: the places searched (a place set to false is left out), and its message. */
  searchIn: Readonly<Record<string, boolean>>;
  filtMsg: string;
  /** The calendar's day, Sunday 0 to Saturday 6 of the feed's week; null is today and the days after it. */
  calDay: number | null;
  /** Activity's filter. */
  actFilter: string;
  /** The company and team sheets' typing and message (A13). */
  sheet: SheetState;
  /** The Show revenue totals confirm (P-118): the role it asks about (A16a). */
  revenue: RevenueState;
}

export const LIVE_LOCAL: LiveLocal = { ntTab: "needs", note: "", task: "", taskView: "mine", searchIn: {}, filtMsg: "", calDay: null, actFilter: "all", sheet: NO_SHEET, revenue: NO_REVENUE };

export interface LiveInput {
  viewer: Viewer;
  query: string;
  offline: boolean;
  keys: boolean;
  onKeys: () => void;
  local: LiveLocal;
  /** A patch, or a function of the latest state (a handler that outlives its render reads the newest value). */
  onLocal: (patch: Partial<LiveLocal> | ((latest: LiveLocal) => Partial<LiveLocal>)) => void;
  /** The company and team calls to the API (./people.ts, ../people.ts). */
  act: PeopleActions;
  /** The person's notices and the calls that mark them read (../notices.ts); none until read (the popup then shows its empty state). */
  notices?: { state: NoticeState; act: NoticeActions };
  /** The search results for what is typed and the row the arrow keys are on (../search.ts); none until read (the popup then shows its empty state). */
  search?: { state: SearchState; hi: number; setHi: (hi: number) => void };
  /** The person's notes and tasks for the rail's Notes and Tasks popups (../rail.ts); none until read (the popups then show their empty state). */
  rail?: { state: RailState; act: RailActions };
  /** The calendar feed for the rail's Calendar popup (../rail-cal.ts); none until read (the popup then shows nothing yet, not "Nothing scheduled"). */
  railCal?: RailCalState;
  /** The Activity and Website reads for P-13 and P-14, and the rail's badge numbers (../rail-activity.ts); none until read (tests). */
  railAct?: RailActivityState;
  railSite?: RailWebsiteState;
  badges?: RailBadges | null;
  /** Help's form, contact and calls (../help.ts); none until read (the popup then shows an empty form and "Not set"). */
  help?: Help;
  /** Whether the server says the person may add leads (../help.ts), and how the New menu opens an address. */
  mayAddLead?: boolean;
  go?: (to: string) => void;
  /** A time for the rail calendar's strip before its feed is read (tests); the app passes none, and the week is the feed's (A22). */
  now?: Date;
}

/** What the office layout adds to the live values to draw the whole frame (app/routes/_office.tsx). */
export interface OfficeInput extends LiveInput {
  pathname: string;
  side: { open: boolean; touched: boolean; toggle: () => void };
  narrow: boolean;
  onQuery: (e: { target: { value: string } }) => void;
}

/**
 * The office frame's whole bag, as the office layout draws it: the frame's values (../bag.ts, with the popup values),
 * the live values below, and the search field's keys. The layout and tests/unit/live-popups.test.ts both use it.
 */
export function officeBag(m: PopupManager, i: OfficeInput): Bag {
  const bag = shellBag({
    viewer: i.viewer,
    nav: navFor(i.pathname),
    companies: i.viewer.companies.length,
    teams: i.viewer.teams.length,
    counts: mergeBadges(noticeCounts(i.notices?.state ?? NO_NOTICES), i.badges),
    side: i.side,
    narrow: i.narrow,
    offline: i.offline,
    keys: i.keys,
    query: i.query,
    onQuery: i.onQuery,
    link: (file, hash) => shellHref(file, hash),
    toTop,
    // View as is the Owner's read-only preview held by the server (A16b): the bar's Back ends it.
    backToOwner: () => void i.act.stopViewAs(),
    pop: { m, asOf: "" },
  });
  return {
    ...bag,
    ...liveValues(m, i),
    // Esc in the search field closes its results and keeps the typing.
    shQKey: searchKey(m, {
      // Enter and the arrow keys act only on rows read for the text now typed; rows kept on screen while the next read is in flight are not theirs.
      total: i.search && i.search.state.done && i.search.state.q === i.query.trim() ? searchTotal(i.search.state.groups) : 0,
      hi: i.search?.hi ?? -1,
      setHi: i.search?.setHi ?? (() => undefined),
      query: i.query,
      offline: i.offline,
    }),
    shQFocus: (e: { target: Element }) => {
      if (i.query.trim().length >= 2 && !m.state.open) m.open("P-01", e.target);
    },
  };
}

/** The values the office layout's popups show now: the person's own name and role, their role's gates, empty lists. */
export function liveValues(m: PopupManager, i: LiveInput): Bag {
  const me = i.viewer;
  const L = i.local;
  const owner = me.seat === "owner";
  const q = i.query.trim();
  const searchIn = SEARCH_IN.filter((k) => L.searchIn[k] !== false);
  // A format button puts its mark into the note at the cursor, as the shell template does, and keeps the cursor after it.
  const insert = (before: string, after = "") => () => {
    const el = typeof document === "undefined" ? null : (document.getElementById("sh-note-in") as HTMLTextAreaElement | null);
    const v = L.note;
    let a = v.length;
    let b = v.length;
    if (el && typeof el.selectionStart === "number") {
      a = el.selectionStart;
      b = el.selectionEnd;
    }
    i.onLocal({ note: v.slice(0, a) + before + v.slice(a, b) + after + v.slice(b) });
    const pos = a + before.length + (b - a);
    setTimeout(() => {
      try {
        el?.focus();
        el?.setSelectionRange(pos, pos);
      } catch {
        // gone
      }
    }, 0);
  };
  return {
    // Search (P-01, P-02): the groups the API answered for what is typed (A20b, ../search.ts); a group with no row is not drawn.
    ...searchValues(m, { groups: i.search?.state.groups ?? [], hi: i.search?.hi ?? -1 }),
    shSrOff: i.offline,
    // "Nothing matches" waits for the read of this very text to come back.
    shSrNone: !i.offline && q.length >= 2 && (!i.search || (i.search.state.done && i.search.state.q === q && i.search.state.groups.length === 0)),
    shSrNoneText: "Nothing matches " + q + ". Check the P-number or try the street name.",
    // The places to search in go to the API as `in=` (../search.ts); one place at least stays on (the template's rule).
    shFilts: SEARCH_IN.map((k) => ({
      label: k,
      on: L.searchIn[k] !== false,
      checked: L.searchIn[k] !== false ? "true" : "false",
      pick: () => {
        const was = L.searchIn[k] !== false;
        if (was && searchIn.length === 1) return i.onLocal({ filtMsg: "Search needs at least one place" });
        i.onLocal({ searchIn: { ...L.searchIn, [k]: !was }, filtMsg: "" });
      },
    })),
    shFiltSome: searchIn.length < SEARCH_IN.length,
    shFiltMsg: L.filtMsg,
    shFiltAria: searchIn.length < SEARCH_IN.length ? "Search in: " + searchIn.join(", ").toLowerCase() + " only" : "Search in: everything",

    // Company and team (P-03, P-04) and their four sheets: the person's own companies and the company's teams (A13).
    ...peopleValues(m, {
      viewer: me,
      offline: i.offline,
      sheet: L.sheet,
      // The newest sheet state, not this render's: typing during a failing save is kept.
      onSheet: (patch) => i.onLocal((latest) => ({ sheet: { ...latest.sheet, ...patch } })),
      act: i.act,
    }),

    // Help (P-05): the support message, its contact and the shortcuts' switch (A20c, ./help.ts, ../help.ts).
    ...helpValues(m, { help: i.help, offline: i.offline, keys: i.keys, onKeys: i.onKeys }),

    // Notifications (P-06): the person's own, read from the API (A20a, ../notices.ts).
    ...noticeValues(m, {
      state: i.notices?.state ?? NO_NOTICES,
      act: i.notices?.act ?? NO_NOTICE_ACTIONS,
      tab: L.ntTab,
      onTab: (ntTab) => i.onLocal({ ntTab }),
      link: (file, hash) => shellHref(file, hash),
    }),

    // Profile (P-07): the person's own name and role. View as is the Owner's, from A16b; languages from A39a (below).
    shPfLabel: me.name + ", " + me.roleName,
    shPfName: me.name,
    shPfRole: me.roleName,
    shPfInit: me.initials,
    // View as (A16b): the Owner's and an Admin's people to preview, sent by the server to them only (not while previewing).
    shCanViewAs: (me.viewAsChoices?.length ?? 0) > 0,
    shVaRows: (me.viewAsChoices ?? []).map((p) => ({
      label: `${p.name}, ${ROLE_LABEL[p.role]}`,
      on: false,
      checked: "false",
      pick: () => {
        m.close();
        void i.act.viewAs(p.id);
      },
    })),
    // The person's own language (A39a, W57): the design's two rows, the language names in their own language. A pick saves
    // it on the person's membership and reads the viewer again; the frame's words follow (app/shell/words.ts).
    shLangRows: ([["English", "en"], ["Español", "es"]] as const).map(([label, code]) => ({
      label,
      on: me.language === code,
      checked: me.language === code ? "true" : "false",
      lang: code,
      pick: () => {
        m.close();
        if (me.language !== code) void i.act.setLanguage(code);
      },
    })),

    // Settings (P-08): the Owner's switches and held settings (A16a, A18), or the person's own access (A14).
    shSetTitle: "Settings",
    shSetOwner: owner,
    shSetRead: !owner,
    ...revenueValues(m, {
      viewer: me,
      state: L.revenue,
      onState: (patch) => i.onLocal((latest) => ({ revenue: { ...latest.revenue, ...patch } })),
      act: i.act,
    }),
    shSetRows: [],
    shSetCount: "Settings held at unknown",
    shSetWhoSets: "Each one is in All settings.",
    shAccRows: [],
    // Alerts on this device come with notices (A20a): unset, the switch's row is left undrawn (./live.css).
    shAlertsOn: undefined,
    shNfmRows: NOTICES_FOR[me.seat].map((t) => ({ t })),

    // New (P-09): the items the server says the person may use; a task and a note open their rail tool (./new-menu.ts).
    ...newMenuValues(m, { mayAddLead: i.mayAddLead ?? false, go: i.go ?? (() => undefined) }),

    // The rail tools (P-10 to P-14): Calendar, Notes and Tasks are live (A22, A21, below); Activity and Website read the engine once opened (A23).
    // The calendar's week, today and times are the feed's (the company's), never the browser's clock (../rail-cal.ts).
    ...railCalValues({ state: i.railCal ?? NO_RAIL_CAL, calDay: L.calDay, onDay: (calDay) => i.onLocal({ calDay }) }),
    // Before the feed is read the strip has no day: the app never passes `now`, so it never draws a day from the browser's clock. A caller
    // that gives a time (the popup tests) gets Central's week from it, as the popups' sheet before A22 drew.
    ...(i.railCal?.feed || !i.now ? {} : { shCalDays: thisWeek(i.now).map((w, n, all) => {
      const at = L.calDay ?? all.findIndex((d) => d.today);
      return { w: w.day[0], n: w.n, on: n === at ? "true" : "false", cls: w.today ? " is-today" : "", label: w.day + ", " + w.date + (w.today ? ", today" : ""), pick: () => i.onLocal({ calDay: n }) };
    }) }),
    // Notes and Tasks keep what is typed; saving it comes with their records (Save note and Add stay off).
    shNoteDraft: L.note,
    shNoteEmpty: true,
    shNoteInput: (e: { target: { value: string } }) => i.onLocal({ note: e.target.value }),
    shFmt: { bold: insert("**", "**"), italic: insert("_", "_"), check: insert("- [ ] "), mention: insert("@"), job: insert("#P-") },
    shNotesPinned: [],
    shNotesRecent: [],
    shTkMine: L.taskView === "mine" ? "true" : "false",
    shTkTeam: L.taskView === "mine" ? "false" : "true",
    shTkPickMine: () => i.onLocal({ taskView: "mine" }),
    shTkPickTeam: () => i.onLocal({ taskView: "team" }),
    shTaskDraft: L.task,
    shTaskNo: true,
    shTaskInput: (e: { target: { value: string } }) => i.onLocal({ task: e.target.value }),
    shTaskGroups: [],
    // Notes (P-11) and Tasks (P-12): the person's own records and the calls that save them (A21, ./rail.ts, ../rail.ts); they replace
    // the empty lists and the draft-only values above. Without them (tests, the first render) the popups keep the empty state.
    ...(i.rail
      ? railValues({
          viewer: me,
          state: i.rail.state,
          act: i.rail.act,
          offline: i.offline,
          note: L.note,
          task: L.task,
          taskView: L.taskView,
          onNote: (note) => i.onLocal({ note }),
          onTask: (task) => i.onLocal({ task }),
        })
      : {}),
    shActs: [],
    shActFilters: ACT_FILTERS.map(([k, label]) => ({ label, on: L.actFilter === k ? "true" : "false", pick: () => i.onLocal({ actFilter: k }) })),
    shActNone: true,
    shSiteNone: true,
    shSiteSome: false,
    shKpis: [],
    // Activity (P-13) and Website (P-14): the engine's answers, once read (A23). The Tools page's own word table draws the rows.
    ...(i.railAct ? railActivityValues({ state: i.railAct, filter: L.actFilter, onFilter: (actFilter) => i.onLocal({ actFilter }), fallbackZone: ZONE }) : {}),
    ...(i.railSite ? railWebsiteValues(i.railSite) : {}),
  };
}
