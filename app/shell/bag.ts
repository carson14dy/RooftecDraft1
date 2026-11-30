// The values the office frame's markup reads (A4): the header bar, the view-as bar, the left nav card with its eight
// tabs, the bottom-left card and the right rail, each a block generated from the pinned shell template
// (app/ui/generated/_shell/). The design's own logic builds these values from its sample registry; this builds the
// same values, worded the same way, from the real viewer and the real counts. Since A5 the popup manager's values join
// it (./popups/values.ts): which popup is open, every popup's open and close, the rail mini popup's frame and the toast.
// Without a manager every popup is drawn closed.
//
// No storage. tests/unit/shell-bag.test.ts renders the five blocks from this bag and from the design's logic, for every
// role and both sidebar states, and requires the same markup; tests/unit/popups.test.ts does the same with each popup open.
import type { Bag } from "../ui/runtime";
import { initials, type Viewer } from "../lib/viewer";
import { NAV, type NavKey } from "./links";
import type { PopupManager } from "./popups/manager";
import { popupValues } from "./popups/values";

/** Counts the shell shows as badges. Unknown or not yet built is 0: no badge (the design's own quiet state). */
export interface ShellCounts {
  /** Notifications that need the viewer and are unread, and whether one of them is overdue. */
  unread: number;
  unreadOverdue: boolean;
  /** Booking requests waiting on the calendar. */
  bookings: number;
  /** Customer reply drafts waiting in Activity, and how many of them are overdue. */
  drafts: number;
  draftsOverdue: number;
  /** Website requests not filed as leads, and whether they are overdue. */
  siteRequests: number;
  siteOverdue: boolean;
}

export const NO_COUNTS: ShellCounts = { unread: 0, unreadOverdue: false, bookings: 0, drafts: 0, draftsOverdue: 0, siteRequests: 0, siteOverdue: false };

export interface ShellInput {
  viewer: Viewer;
  /** The design file of the page on screen, if it is one (the logo and the current tab scroll to the top on their own page). */
  nav: NavKey | null;
  /** Companies the viewer belongs to (A13: the viewer's own list; the sample build passes the design registry's count). */
  companies: number;
  /** Teams in the current company (A13). */
  teams: number;
  counts: ShellCounts;
  /** The sidebar: open or collapsed, and whether the viewer has toggled it on this page (the design animates only then). */
  side: { open: boolean; touched: boolean; toggle: () => void };
  /** The window is a phone's width (600 px or less, the shell template's own test). */
  narrow: boolean;
  offline: boolean;
  /** Keyboard shortcuts on (the design's switch; on until A5 builds the switch). */
  keys: boolean;
  /** The search field's text and its change handler. */
  query: string;
  onQuery: (e: { target: { value: string } }) => void;
  /** The app address for a design file and fragment the shell links to (links.ts, shellHref). */
  link: (file: string, hash: string) => string;
  /** The current tab or the logo pressed on its own page: back to the top. */
  toTop: (e: { preventDefault(): void }) => void;
  /** View as: back to the Owner's own view (A16b). */
  backToOwner: () => void;
  /** The popup open now, if any (the design's ids: P-10 to P-14 are the rail tools), when no manager is given. */
  open?: string | null;
  /**
   * The popup manager (A5) and what its values need beyond the frame's: the subtitle a rail mini popup shows offline,
   * and the page's own opening of a rail tool (the Tools page). With it, `open` is the manager's.
   */
  pop?: { m: PopupManager; asOf: string; toolFull?: ((tool: string) => void) | null };
}

/** The design's closed-popup answer for every popup id: "false" (and nothing for a name that is not an id). */
const CLOSED = new Proxy({} as Record<string, string | undefined>, {
  get: (_o, k) => (typeof k === "string" && /^[A-Z][A-Z0-9]*$/.test(k) ? "false" : undefined),
});

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Builds the bag for the five office frame blocks. */
export function shellBag(i: ShellInput): Bag {
  const me = i.viewer;
  const seat = me.seat;
  const owner = seat === "owner";
  const gc = seat === "gc";
  const canEdit = owner;
  const c = i.counts;

  // Company and team switchers (S4, S5): the buttons only; their menus and sheets are app/shell/popups/people.ts (A13).
  const org = me.companyName;
  const team = me.teamName;
  const cut = team.indexOf(" · ");

  // Notifications (S7): the bell's count.
  const bellAria = "Notifications" + (c.unread ? ", " + c.unread + " unread" + (c.unreadOverdue ? ", some overdue" : "") : "");

  // The rail's five tools (S20): badges as the design words them.
  const book = !gc && c.bookings > 0;
  const bookText = c.bookings + " booking " + plural(c.bookings, "request", "requests");
  const drafts = owner && c.drafts > 0;
  const draftText = c.drafts + plural(c.drafts, " draft", " drafts") + " waiting";
  const site = c.siteRequests > 0;
  const siteText = c.siteRequests + " " + plural(c.siteRequests, "request", "requests") + " not filed" + (c.siteOverdue ? ", overdue" : "");

  const side = i.side.open;
  const open = i.pop ? i.pop.m.state.open : (i.open ?? null);
  const on = (id: string) => (open === id ? " is-on" : "");
  const onDash = i.nav === "dashboard";
  const crewLogo = gc && i.narrow;

  const shNav: Record<string, { cur: "page" | null; label: string; go: (e: { preventDefault(): void }) => void }> = {};
  for (const t of NAV) {
    const cur = i.nav === t.key;
    shNav[t.key] = { cur: cur ? "page" : null, label: t.label, go: (e) => (cur ? i.toTop(e) : undefined) };
  }

  return {
    $link: i.link,
    shp: {},
    shx: CLOSED,
    shOpen: {},
    shOffline: i.offline,

    // Logo (S1): the Dashboard; on a phone, the General contractor's logo leads to the crew phone.
    shLogoHref: i.link(crewLogo ? "Survey2-Crew" : "Artboard-brj7", ""),
    shLogoGo: (e: { preventDefault(): void }) => (onDash && !crewLogo ? i.toTop(e) : undefined),

    // Search (S2, S3): the field; its results come with A5.
    shQ: i.query,
    shQInput: i.onQuery,
    shQKey: undefined,
    shQFocus: undefined,
    shKsSearch: i.keys ? "/" : null,
    shKsHelp: i.keys ? "?" : null,
    shSrActive: null,
    shFiltSome: false,
    shFiltMsg: "",
    shFiltAria: "Search in: everything",

    shOrgName: org,
    shOrgShort: org.split(/\s+/)[0] ?? org,
    shOrgInit: initials(org),
    shCoCls: i.companies === 1 ? " is-one" : "",
    shCoAria: "Company: " + org + (canEdit ? ". Switch, add or rename company" : ". Companies"),
    shTeamName: team,
    shTeamShort: cut > 0 ? team.slice(0, cut) : team,
    shTeamRest: cut > 0 ? team.slice(cut) : "",
    shTmCls: i.teams === 1 && cut > 0 ? " is-one" : "",
    shTmAria: "Team: " + team + (canEdit ? ". Switch, add or rename team" : ". Teams"),

    shBellN: c.unread ? String(c.unread) : "",
    shBellCls: c.unread && c.unreadOverdue ? " is-ov" : "",
    shBellAria: bellAria,

    // Profile (S8) and the view-as bar (2.6).
    shPfAria: me.name + ", " + me.roleName + ": profile menu",
    shViewing: !!me.viewingAs,
    shVaName: me.viewingAs?.name ?? me.name,
    shVaRole: me.viewingAs?.roleName ?? me.roleName,
    shBackToOwner: i.backToOwner,

    // Nav (S10 to S17) and the sidebar (S18, S19).
    shNav,
    shNavFull: true,
    shSideCls: side ? (i.side.touched ? " is-exp" : "") : " is-col",
    shSideOpen: side,
    shSideShut: !side,
    shSideExpanded: side ? "true" : "false",
    shHideLabel: side ? "Hide sidebar" : "Show sidebar",
    shSideToggle: i.side.toggle,

    shRail: {
      cal: { cls: on("P-10"), badge: book ? String(c.bookings) : "", aria: book ? "Calendar: " + bookText : "Calendar", tip: book ? "Calendar · " + bookText : "Calendar" },
      notes: { cls: on("P-11") },
      tasks: { cls: on("P-12") },
      inbox: {
        cls: on("P-13"),
        badge: drafts ? String(c.drafts) : "",
        aria: drafts ? "Activity, " + draftText + (c.draftsOverdue ? ", " + c.draftsOverdue + " overdue" : "") : "Activity",
        tip: drafts ? "Activity · " + draftText : "Activity",
      },
      stats: { show: true, cls: on("P-14"), badge: site ? String(c.siteRequests) : "", aria: site ? "Website: " + siteText : "Website", tip: site ? "Website · " + siteText : "Website" },
    },

    // The popups (A5): open and close, the rail mini popup's frame and the toast.
    ...(i.pop ? popupValues(i.pop.m, { link: i.link, offline: i.offline, asOf: i.pop.asOf, toolFull: i.pop.toolFull }) : {}),
  };
}
