// A7d's cases (plan 4.1: Tools, the three Team Hub pages, the Customer panel and the Index): see capture.ts for what a
// case is. Kept in its own file so the parallel lanes' rows do not meet in one list; capture.ts adds them to CASES.
//
// Picture budget (plan 1.5 caps the pictures; A7a, A7b and A7c came first): the plain artboards, as the Owner, are whole
// pages at both sizes; every other view (a tab, a popup or sheet, a role view, a panel state) is the first screen only
// (`firstScreen`), and a state is compared once at 1440, with the phone size kept for the offline pill, which the phone
// header draws on its own.
import type { Case, Step } from "./capture";

const wide = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const first = { firstScreen: true } as const;
const sheet = (id: string) => `[data-sh-pop="${id}"]`;
const GABE = { "rooftec.viewAs": "sales-gabe" };
const GC = { "rooftec.viewAs": "gc" };
const ELI = { "rooftec.viewAs": "sales-eli" };
const PM = { "rooftec.viewAs": "pm" };
/** A role view's picture shows the "Viewing as" banner, so the case fails if the role was not applied. */
const AS = ".sh-vab";

/** The design's default customer, whom the Customer panel opens on without a `#customer=` (CustomerDrawer.logic: Pat Lindgren). */
export const DRAWER_APP = "/team/customers?customer=pat-lindgren";

/** One view of a page: its address, what must be on screen, the steps that open it. */
const view = (id: string, board: string, app: string, shows: string, steps: Step[], more: Partial<Case> = {}): Case => ({ id, board, app, ...wide, steps, shows, ...first, ...more });

const TOOLS = ["cal", "notes", "tasks", "inbox", "stats"] as const;
/** A Tools tool at its own address: `/tools/<x>` here, `Tools.dc.html#tool-<x>` in the design file. */
const tools = (id: string, tool: (typeof TOOLS)[number], shows: string, more: Partial<Case> = {}): Case => ({
  id: `tools-${id}`,
  board: "Tools",
  app: `/tools/${tool}`,
  designHash: `#tool-${tool}`,
  ...wide,
  shows,
  ...first,
  ...more,
});
const toolsSteps = (id: string, tool: (typeof TOOLS)[number], shows: string, steps: Step[], more: Partial<Case> = {}) => tools(id, tool, shows, { steps, ...more });
const team = (id: string, shows: string, steps: Step[], more: Partial<Case> = {}) => view(`teamhub-${id}`, "TeamHub", "/team", shows, steps, more);
const customers = (id: string, shows: string, steps: Step[], more: Partial<Case> = {}) => view(`teamhub-customers-${id}`, "TeamHub-Customers", "/team/customers", shows, steps, more);
const people = (id: string, shows: string, steps: Step[], more: Partial<Case> = {}) => view(`teamhub-people-${id}`, "TeamHub-People", "/team/people", shows, steps, more);
const panel = (id: string, shows: string, steps: Step[], more: Partial<Case> = {}) => view(`customer-panel-${id}`, "CustomerDrawer", DRAWER_APP, shows, steps, more);
const index = (id: string, shows: string, steps: Step[], more: Partial<Case> = {}) => view(`index-${id}`, "Index", "/index", shows, steps, more);

export const A7D: Case[] = [
  // The plain artboards, as the Owner, whole pages at both sizes.
  { id: "tools-1440x900", board: "Tools", app: "/tools", ...wide },
  { id: "tools-390x844", board: "Tools", app: "/tools", ...phone },
  { id: "teamhub-1440x900", board: "TeamHub", app: "/team", ...wide },
  { id: "teamhub-390x844", board: "TeamHub", app: "/team", ...phone },
  { id: "teamhub-customers-1440x900", board: "TeamHub-Customers", app: "/team/customers", ...wide },
  { id: "teamhub-customers-390x844", board: "TeamHub-Customers", app: "/team/customers", ...phone },
  { id: "teamhub-people-1440x900", board: "TeamHub-People", app: "/team/people", ...wide },
  { id: "teamhub-people-390x844", board: "TeamHub-People", app: "/team/people", ...phone },
  { id: "customer-panel-1440x900", board: "CustomerDrawer", app: DRAWER_APP, ...wide },
  { id: "customer-panel-390x844", board: "CustomerDrawer", app: DRAWER_APP, ...phone },
  { id: "index-1440x900", board: "Index", app: "/index", ...wide },
  { id: "index-390x844", board: "Index", app: "/index", ...phone },

  // Tools: each other tool at its own address, the role views, the panel states and the popups a press opens.
  ...(["notes", "tasks", "inbox", "stats"] as const).map((t) => tools(t, t, `#pg-tab-${t}[aria-selected="true"]`)),
  tools("cal-gc", "cal", AS, { storage: GC }),
  tools("tasks-gabe", "tasks", AS, { storage: GABE }),
  tools("inbox-eli", "inbox", AS, { storage: ELI }),
  tools("inbox-gc", "inbox", AS, { storage: GC }),
  tools("stats-gabe", "stats", AS, { storage: GABE }),
  tools("cal-first-use", "cal", "#pg-panel .kit-panel:not([role])", { props: { panelState: "first use" } }),
  tools("cal-unavailable", "cal", '.kit-panel[role="alert"]', { props: { panelState: "unavailable" } }),
  tools("cal-offline-390x844", "cal", "#sh-pill-b", { props: { connection: "offline" }, ...phone }),
  toolsSteps("new-appointment", "cal", sheet("P-20"), [{ click: "#pg-newappt" }]),
  toolsSteps("lists", "tasks", sheet("PG-LISTS"), [{ click: "#pg-lists-b" }]),
  toolsSteps("file-request", "stats", sheet("P-15"), [{ click: 'button:has-text("File as a lead") >> nth=0' }]),

  // Team Hub (Conversations): another tab, the role views, the panel states and the popups.
  team("channels", 'button.sv-seg[aria-pressed="true"]:has-text("Channels")', [{ click: 'button.sv-seg:has-text("Channels")' }]),
  team("gabe", AS, [], { storage: GABE }),
  team("gc", AS, [], { storage: GC }),
  team("pm", AS, [], { storage: PM }),
  team("first-use", '.th-none:has-text("No conversations yet")', [], { props: { panelState: "first use" } }),
  team("offline-390x844", "#sh-pill-b", [], { props: { connection: "offline" }, ...phone }),
  team("new-chat", sheet("PG-NEW"), [{ click: 'button:has-text("New chat")' }]),

  // Team Hub, Customers: the role views, the empty company and the popups.
  customers("gabe", AS, [], { storage: GABE }),
  customers("gc", AS, [], { storage: GC }),
  customers("first-use", '.th-none:has-text("No conversations yet")', [], { props: { panelState: "first use" } }),
  customers("send-text", sheet("P-30"), [{ click: 'button.sv-pri:has-text("Send text")' }]),

  // Team Hub, People: the role views, the panel states and the popups.
  people("pm", AS, [], { storage: PM }),
  people("gabe", "#pg-com-h", [{ scroll: '[data-s="commission"]' }], { storage: GABE }),
  people("gc", AS, [], { storage: GC }),
  people("first-use", '.th-none:has-text("Only you so far")', [], { props: { panelState: "first use" } }),
  people("unavailable", '.th-none[role="alert"]', [], { props: { panelState: "unavailable" } }),
  people("offline-390x844", "#sh-pill-b", [], { props: { connection: "offline" }, ...phone }),
  people("invite", sheet("PG-INV"), [{ click: "#pg-inv-b" }]),
  people("more", sheet("PG-MENU"), [{ click: "#pg-more-carson" }]),

  // Customer panel: the role views, the panel states and the popups.
  panel("gabe", AS, [], { storage: GABE }),
  panel("gc", AS, [], { storage: GC }),
  panel("pm", '.cp-consent:has-text("Carson reviews every customer message")', [], { storage: PM }),
  panel("unavailable", '.th-empty[role="alert"]', [], { props: { panelState: "unavailable" } }),
  panel("switch", sheet("PG-SWITCH"), [{ click: "#pg-sw-b" }]),

  // Index: the role views, the panel states and the popups.
  index("pm", AS, [], { storage: PM }),
  index("gabe", AS, [], { storage: GABE }),
  index("eli", AS, [], { storage: ELI }),
  index("gc", AS, [], { storage: GC }),
  index("first-use", '.kit-panel:has-text("Nothing on file yet")', [], { props: { panelState: "first use" } }),
  index("loading", '.kit-panel[role="status"]', [], { props: { panelState: "loading" } }),
  index("offline-390x844", "#sh-pill-b", [], { props: { connection: "offline" }, ...phone }),
  index("export", sheet("PG-EXP"), [{ click: 'button:has-text("Export…")' }]),
  index("merge", sheet("P-126"), [{ click: "#pg-dup-cmp" }]),
];
