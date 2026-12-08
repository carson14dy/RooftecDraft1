// A7c's cases (plan 4.1: Maps, Canvass, Pricebook; the Canvass phone file and its phone frame are A8b's, plan 4.1): see
// capture.ts for what a case is. Kept in its own file so the parallel lanes' rows do not meet in one list; capture.ts adds
// them to CASES.
//
// Picture budget (plan 1.5 caps the pictures at 40 MB, and A7a and A7b came first): the plain artboards, as the Owner, are
// whole pages at both sizes; every other view (a tab, a popup or sheet, a role view, a panel state) is the first screen
// only (`firstScreen`), and a state is compared once at 1440, with the phone size kept for the ones the phone draws on
// its own (the narrow sheet).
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

/** One view of a page: its address, what must be on screen, the steps that open it. */
const view = (id: string, board: string, app: string, shows: string, steps: Step[], more: Partial<Case> = {}): Case => ({ id, board, app, ...phone, steps, shows, ...first, ...more });

const maps = (id: string, shows: string, steps: Step[], more: Partial<Case> = {}) => view(`maps-${id}`, "Maps", "/maps", shows, steps, more);
const canvass = (id: string, shows: string, steps: Step[], more: Partial<Case> = {}) => view(`canvass-${id}`, "Canvass", "/canvass", shows, steps, more);
const pricebook = (id: string, shows: string, steps: Step[], more: Partial<Case> = {}) => view(`pricebook-${id}`, "Pricebook", "/pricebook", shows, steps, more);

const tool = (label: string) => `.kit-mseg button:has-text("${label}")`;
const STORM_DAY = "#pg-day-2026-11-13";

export const A7C: Case[] = [
  // The plain artboards, as the Owner, whole pages at both sizes.
  { id: "maps-1440x900", board: "Maps", app: "/maps", ...wide },
  { id: "maps-390x844", board: "Maps", app: "/maps", ...phone },
  { id: "canvass-1440x900", board: "Canvass", app: "/canvass", ...wide },
  { id: "canvass-390x844", board: "Canvass", app: "/canvass", ...phone },
  { id: "pricebook-1440x900", board: "Pricebook", app: "/pricebook", ...wide },
  { id: "pricebook-390x844", board: "Pricebook", app: "/pricebook", ...phone },

  // Maps: the Storms tab, a storm day on the map and its report, the property panel, the map's tools and popovers,
  // the pin for a new lead, the role views and the panel states.
  maps("storm-day", `${STORM_DAY}[aria-pressed="true"]`, [{ click: "#pg-tab-storms" }, { click: STORM_DAY }]),
  maps("storm-report", sheet("PG-REPORT"), [{ click: "#pg-tab-storms" }, { click: STORM_DAY }, { click: ".pg-rep" }]),
  maps("storm-def", sheet("PG-DAYDEF"), [{ click: "#pg-tab-storms" }, { click: "#pg-daydef-b" }]),
  maps("property", sheet("PG-PROP"), [{ click: ".pg-cardb" }], wide),
  maps("layers", sheet("PG-LAYERS"), [{ click: tool("Layers") }]),
  maps("locate", sheet("PG-LOCATE"), [{ click: tool("Locate me") }]),
  maps("credits", sheet("PG-CREDITS"), [{ click: "#pg-credits-b" }]),
  maps("pin", ".pg-pinbar", [{ click: "#pg-newlead" }]),
  maps("gabe", AS, [], { storage: GABE }),
  maps("gc-property", AS, [{ click: ".pg-cardb" }], { ...wide, storage: GC }),
  maps("first-use", ".pg-empty", [{ scroll: ".pg-empty" }], { props: { panelState: "first use" } }),
  maps("loading", ".kit-skel", [{ scroll: ".kit-skel" }], { props: { panelState: "loading" } }),
  maps("unavailable", ".pg-mapfail", [], { props: { panelState: "unavailable" }  }),
  maps("offline", "#sh-pill-b", [], { props: { connection: "offline" } }),

  // Canvass: the three ways to choose doors, a status tile, the building drawer, the Owner's sheets and licences, the
  // role views and the panel states.
  canvass("storm", "#pg-day", [{ click: '.pg-segb:has-text("Near a storm day")' }]),
  canvass("tile", ".pg-tile[aria-pressed=\"true\"]", [{ click: ".pg-tile" }]),
  canvass("building", sheet("P-101"), [{ click: ".pg-row" }]),
  canvass("assign", sheet("PG-ASSIGN"), [{ click: 'button.kit-act:has-text("Assign")' }]),
  canvass("territory", sheet("PG-TERR"), [{ click: 'button:has-text("Save this view as a territory")' }]),
  canvass("retire", sheet("PG-RETIRE"), [{ click: 'button:has-text("Retire this territory")' }]),
  canvass("csv", sheet("PG-CSV"), [{ click: 'button:has-text("Download the canvass CSV")' }]),
  canvass("licenses", '.pg-disc[aria-expanded="true"]', [{ click: ".pg-disc" }]),
  canvass("gabe", AS, [], { storage: GABE }),
  canvass("gc", ".pg-mylic", [{ scroll: ".pg-mylic" }], { storage: GC }),
  canvass("pm", "#pg-dc-h", [{ scroll: "#pg-dc-h" }], { storage: PM }),
  canvass("first-use", ".pg-empty", [{ scroll: ".pg-empty" }], { props: { panelState: "first use" } }),
  canvass("loading", ".kit-skel", [{ scroll: ".kit-skel" }], { props: { panelState: "loading" } }),
  canvass("unavailable", ".pg-empty[role=\"status\"]", [{ scroll: ".pg-empty[role=\"status\"]" }], { props: { panelState: "unavailable" } }),
  canvass("offline", "#sh-pill-b", [], { props: { connection: "offline" } }),

  // Pricebook: the filters, each sheet the Owner opens, the role views and the panel states.
  pricebook("stale", '.sh-tab[aria-pressed="true"]:has-text("Stale")', [{ click: '.sh-tab:has-text("Stale")' }]),
  ...["rates", "recipe", "hidden", "suppliers"].map((t) => pricebook(`tab-${t}`, `a[href$="#tab=${t}"][aria-current="page"]`, [{ click: `a[href$="#tab=${t}"]` }])),
  pricebook("import", sheet("PG-IMP"), [{ click: 'button:has-text("Import prices…")' }]),
  pricebook("rate", sheet("PG-RATE"), [{ click: 'a[href$="#tab=rates"]' }, { click: 'button:has-text("Change…")' }]),
  pricebook("history", sheet("PG-HIST"), [{ click: ".pg-lk" }]),
  pricebook("gabe", AS, [], { storage: GABE }),
  pricebook("gc", AS, [], { storage: GC }),
  pricebook("eli", AS, [], { storage: ELI }),
  pricebook("pm", AS, [], { storage: PM }),
  pricebook("first-use", ".kit-panel", [{ scroll: ".kit-panel" }], { props: { panelState: "first use" } }),
  pricebook("loading", '.kit-panel[role="status"]', [{ scroll: '.kit-panel[role="status"]' }], { props: { panelState: "loading" } }),
  pricebook("unavailable", '.kit-panel[role="alert"]', [{ scroll: '.kit-panel[role="alert"]' }], { props: { panelState: "unavailable" } }),
  pricebook("offline", "#sh-pill-b", [], { props: { connection: "offline" } }),
];
