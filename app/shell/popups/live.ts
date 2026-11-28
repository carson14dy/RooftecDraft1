// What the office layout's popups show before their data exists (A5). The popups open, close and move as designed
// (./manager.ts, ./values.ts); their lists come from the tasks that build each record: notices with A20a, search with
// A20b, Help's support message and the New menu's sheets with A20c, companies and teams with A13, the rail tools with
// A21 to A23, the settings held at unknown with A18, revenue totals with A16a, View as with A16b, languages with A39a.
// Until then each list is empty and the popup shows the design's own empty state. Nothing here is sample data.
//
// Role rules (permissions.md; the shell template's own gates): only the Owner/Admin sees the revenue-total switches and
// the settings held at unknown in Settings; everyone else sees their own access there instead. View as is the Owner's
// and is off until A16b. Renaming or adding a company or a team is the Owner's and arrives with A13. The notices each
// person can choose are their role's own.
import type { Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";
import { initials } from "../../lib/viewer";
import type { PopupManager } from "./manager";

/** The notices a person can choose in Settings, by seat: the shell template's own words. */
export const NOTICES_FOR: Readonly<Record<Viewer["seat"], readonly string[]>> = {
  gc: ["Deliveries and delivery check-ins", "Site reviews before an install", "Open punch items on your jobs", "Change orders you sent for pricing"],
  pm: ["Quote versions waiting for approval", "Jobs to assign", "Readiness sign-offs", "Leads waiting on a first call"],
  owner: ["Leads waiting on a first call", "Visits and inspections to confirm", "Carson’s approvals and returns on your quotes", "Change orders waiting on Carson"],
  sales: ["Leads waiting on a first call", "Visits and inspections to confirm", "Carson’s approvals and returns on your quotes", "Change orders waiting on Carson"],
};

export interface LiveInput {
  viewer: Viewer;
  query: string;
  offline: boolean;
  keys: boolean;
  onKeys: () => void;
  /** The notifications tab: needs you, or all. */
  ntTab: "needs" | "all";
  onNtTab: (t: "needs" | "all") => void;
}

/** The values the office layout's popups show now: the person's own name and role, their role's gates, empty lists. */
export function liveValues(m: PopupManager, i: LiveInput): Bag {
  const me = i.viewer;
  const owner = me.seat === "owner";
  const q = i.query.trim();
  const org = me.companyName;
  const team = me.teamName;
  const keyRows = i.keys ? [{ key: "/", does: "Search" }, { key: "T", does: "Tasks for today" }, { key: "?", does: "This list" }] : [];
  return {
    // Search (P-01, P-02): no source yet, so nothing matches (A20b).
    shSrGroups: [],
    shSrTail: false,
    shSrTailRows: [],
    shSrOff: i.offline,
    shSrNone: !i.offline && q.length >= 2,
    shSrNoneText: "Nothing matches " + q + ". Check the P-number or try the street name.",
    shFilts: [],

    // Company and team (P-03, P-04): the one company and team there are; switching, adding and renaming come with A13.
    shOrgEdit: false,
    shCompanies: [{ name: org, init: initials(org), on: true, pen: false, checked: "true", popup: "false", aria: org + ", current company", tip: "Current company", pick: () => m.close() }],
    shTeams: [{ label: team, on: true, pen: false, checked: "true", popup: "false", aria: team + ", current team", tip: "Current team", pick: () => m.close() }],

    // Help (P-05): the shortcuts and their switch. The support message comes with A20c.
    shSupForm: false,
    shSupSent: false,
    shSupTopics: [],
    shKeysChecked: i.keys ? "true" : "false",
    shKeysWord: i.keys ? "On" : "Off",
    shKeysToggle: i.onKeys,
    shKeyRows: keyRows.concat({ key: "Esc", does: "Close a menu or popup" }),

    // Notifications (P-06): none until A20a.
    shNtNeeds: i.ntTab === "all" ? "false" : "true",
    shNtAll: i.ntTab === "all" ? "true" : "false",
    shNtPickNeeds: () => i.onNtTab("needs"),
    shNtPickAll: () => i.onNtTab("all"),
    shNtEmpty: true,
    shNtAny: false,
    shNtRows: [],

    // Profile (P-07): the person's own name and role. View as is the Owner's, from A16b; languages from A39a.
    shPfLabel: me.name + ", " + me.roleName,
    shPfName: me.name,
    shPfRole: me.roleName,
    shPfInit: me.initials,
    shCanViewAs: false,
    shVaRows: [],
    shLangRows: [],

    // Settings (P-08): the Owner's switches and held settings (A16a, A18), or the person's own access (A14).
    shSetTitle: "Settings",
    shSetOwner: owner,
    shSetRead: !owner,
    shRevRows: [],
    shSetRows: [],
    shSetCount: "",
    shSetWhoSets: "",
    shAccRows: [],
    shAlertsOn: "false",
    shNfmRows: NOTICES_FOR[me.seat].map((t) => ({ t })),

    // New (P-09): a task and a note open their rail tool; the sheets for leads, contacts and appointments come later.
    shNewItems: [
      { label: "New task", icon: "shg-tasks", key: "", popup: "dialog", pick: () => m.railOpen("P-12", "#sh-task-in") },
      { label: "New note", icon: "shg-note", key: "", popup: "dialog", pick: () => m.railOpen("P-11", "#sh-note-in") },
    ],

    // The rail tools (P-10 to P-14): empty until A21 to A23.
    shCalDays: [],
    shCalNone: true,
    shCalItems: [],
    shBookShow: false,
    shNotesPinned: [],
    shNotesRecent: [],
    shTaskGroups: [],
    shActs: [],
    shActFilters: [],
    shActNone: true,
    shSiteNone: true,
    shSiteSome: false,
    shKpis: [],
  };
}
