// Maps (A41b): the typed contract between the page, its values builder (values.ts), its client (client.ts) and its map host
// (MapHost.tsx). Shapes are copied from the server's answers (server/map/*.ts, server/storm/routes.ts, server/properties.ts,
// packages/domain/src/map-drawer.ts), not imported, so the browser bundle holds no server code. Contract only: A41b builds the rest.
// The key table is docs/tasks/A41-maps-keys.md.
//
import type { MapPoint } from "../../components/MapView";
import type { RadarGrid } from "../../map/layers";

// ---- MapHostMount (T0, 2026-12-10): how the production map sits in the board ----
// The board draws `{KitMap(v)}` (app/ui/generated/_pages/Maps.tsx:376) when `kitMapShow` is true: div#kit-map.kit-mbox, which holds the design's
// hand-drawn sample SVG, its labels, dots and pins. In production the page sets kitMapShow = (the engine has not failed) and passes NO other
// kitMap* key, except `kitMap` = { hasTitle: false, title: "", summary, aria, cardCls: "", dragCls: "" } (the words for the box's label); the
// pointer handlers (kitMapDown/Move/Up, kitMapKey) stay unset, so the design's drag/pan code never runs. The sample art is never seen: the host
// below covers it and is opaque.
// MapHost is a React component the page renders beside the board, not inside it. After mount it finds the box with
// document.getElementById("kit-map") (a state set in useEffect, re-run when kitMapShow flips, so the server and first client render match) and
// draws into it with createPortal(<div class="pg-maphost" style="position:absolute;inset:0;z-index:1;background:var(--well)">, box): one child
// that is app/components/MapView.tsx itself (MapHost wraps it and does not copy it: MapLibre with withAerial(rooftecStreetStyle()), the building
// and storm layers on "load", a tap through nearestFeature -> onBuilding(id), and its own Street/Aerial, Layers and Full screen buttons), then the
// credit lines (a link to /maps/credits). The host marks the design's sample svg and its own Street/Aerial and zoom buttons `inert` (under the
// cover they would take focus with nothing to show).
// All inline styles: the page sheet is frozen. The portal is the draft's own pattern (draft/live-maps-view.ts withLiveMap puts its pieces into
// #kit-map the same way); the design's rail, zoom cluster and pins are not drawn (A41c). When the engine fails the host calls onFail(reason), the
// page sets mapFailure, kitMapShow turns false, the board's own "map could not start" panel (pgMapDown) replaces the box, and MapHost unmounts
// (its effect cleanup calls map.remove()). pin mode: `picking` is true, a tap calls onPick (point plus the nearest building, if any, within a
// finger's width) and the cursor is crosshair; the board's pin overlay (pgPin) is the instruction text only.
//
// ---- Building and property (drawer keying, T0) ----
// The board's drawer (pgP) is keyed by property; the server's (GET /api/maps/buildings/:id/drawer) by building (building_index uuid).
//   - A tap on a building opens the drawer for that building (selectedBuildingId). drawer.properties lists the company's properties at it
//     (linked, inside the footprint, or within 15 m; up to 10, nearest first).
//   - With one or more: pgP is the FIRST property's card (id, address, step, who, source, jobs) plus the building's sections (history,
//     owner, storm, watched). With several, the card shows the first and the rest are not hidden: pgP.jobs lists every job across them.
//     Open property / Open job link to that property's page and job.
//   - With none: pgP has no property card (no id, no address from a property); its title is the building's own address when the City parcel
//     gives one (drawer.parcel.address), else "Address unknown". The building sections still draw. "New lead here" is offered when the viewer
//     holds lead.create (the page's pgCanLead; the drawer's `actions` carries no lead action), through POST /api/projects (lead.create) with
//     the building id, and the General contractor is offered no write.
//   - A tap on a Properties card or a search result selects the PROPERTY (selectedPropertyId) and reads GET /api/properties/:id; the page then
//     opens the building drawer only when the property has a building_id the page can read; else the property card draws alone, no building
//     sections, no history (unknown, never "none").

/** One server answer: not asked for yet ("idle": no storm day or building chosen), still loading, read, refused (403), or not readable (error, offline). Never "empty": unknown is not none (invariant 6). */
export type MapsLoad<T> = { status: "idle" } | { status: "loading" } | { status: "ok"; data: T } | { status: "denied" } | { status: "unavailable" };

// ---- GET /api/properties (server/properties.ts PROPERTY_COLUMNS; the list is capped at 500, newest first)
export interface MapsProperty {
  id: string;
  address_line: string | null;
  unit: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  lat: number | null;
  lng: number | null;
  /** How the point was set, e.g. a manual pin or a Census match; null when unknown. */
  location_source: string | null;
  location_label: string | null;
  city_source_id: string | null;
  city_source_at: string | null;
  revision: number;
  open_projects: number;
}

// ---- GET /api/storms/days (server/storm/routes.ts)
export interface StormDayRow {
  /** YYYY-MM-DD, the storm day (12:00 UTC to 12:00 UTC, named by the day it starts). */
  day: string;
  hail: number;
  wind: number;
  tornado: number;
  /** Largest hail in inches; null when no hail report gave a size (unknown, not zero). */
  largestHail: number | null;
  radarValidAt: string | null;
  radarMaxMm: number | null;
}
export interface StormDaysBody { from: string; to: string; days: StormDayRow[] }

// ---- GET /api/storms/reports
export type StormKind = "hail" | "wind" | "tornado";
export interface StormReportRow {
  id: string;
  source: string;
  kind: StormKind;
  occurredAt: string;
  magnitude: number | null;
  unit: string | null;
  fScale: string | null;
  lat: number;
  lon: number;
  endLat: number | null;
  endLon: number | null;
  place: string | null;
  county: string | null;
  state: string | null;
  office: string | null;
  preliminary: boolean;
  stormDay: string;
}
export interface StormReportsBody { evidence: "reported"; from: string; to: string; reports: StormReportRow[]; truncated: boolean; credit: string }

// ---- GET /api/storms/sources
export interface StormSourceCheck { source: string; checkedAt: string | null; ok: boolean; reason: string | null; holdsFrom: string | null; holdsTo: string | null }
export interface StormSourcesBody { sources: StormSourceCheck[]; serviceArea: unknown; credit: string }

// ---- GET /api/maps/credits and /api/maps/layers (server/map/layers.ts)
export interface CreditLine { id: string; title: string; credit: string }
export interface LayerListing { id: string; title: string; kind: string; fields: readonly string[]; credit: string; status: string }

// ---- GET /api/maps/watched?day= (server/map/watched.ts Ring)
export interface RingAddress {
  watchedId: string;
  propertyId: string;
  addressLine: string;
  city: string | null;
  reports: number;
  unknownSizeReports: number;
  largestInches: number | null;
  nearestKm: number;
}
export interface WatchedRing { day: string; km: number; minHailInches: number | null; addresses: RingAddress[]; unknownSize: RingAddress[] }

// ---- GET /api/maps/buildings/:id/drawer (server/map/drawer.ts; keys owner/parcel/history are absent for the General contractor)
export interface DrawerBuilding {
  id: string; source: string; sourceId: string; buildId: string | null; occupancy: string | null; primaryUse: string | null; secondaryUse: string | null;
  residential: boolean; sqFeet: number | null; validation: string | null; imageDate: string | null; productionDate: string | null; release: string | null;
  goneAt: string | null; lat: number; lng: number;
  words: { use: string; classCheck: string; size: string; [k: string]: string };
  credit: string;
}
export interface DrawerProperty { id: string; addressLine: string | null; match: string; matchWords: string; openProjects: number; pinDistanceM: number | null; pinDistanceWords: string }
export interface DrawerJob { id: string; jobNumber: string; status: string; workType: string; address: string | null; amountsWithheld?: boolean; [k: string]: unknown }
export interface DrawerPermit {
  record: string;
  descriptionQuoted: string | null;
  description?: string | null;
  flags: readonly string[];
  datesRoof: boolean;
  tag?: string;
  [k: string]: unknown;
}
export interface DrawerHistory {
  state: "unverified" | "no_record" | "permits";
  message: string | null;
  address: string | null;
  permits: DrawerPermit[];
  flaggedOutsideExtent: number;
  label: "inferred";
  words: string;
  roofAge: { roofYear: number; ageYears: number; basis: string; label: "inferred" } | null;
  roofAgeLine: string;
  [k: string]: unknown;
}
export interface DrawerStorm {
  evidence: "reported";
  withinKm: number;
  from: string | null;
  to: string | null;
  coverage: { start: string | null; end: string | null };
  coverageLine: string;
  count: number;
  days: Array<{ day: string; hail: number; wind: number; tornado: number; largestHailIn: number | null; hailSizeUnknown: number; preliminary: boolean; words: string }>;
  emptyText: string | null;
  credit: string;
}
export interface DrawerBody {
  building: DrawerBuilding;
  properties: DrawerProperty[];
  pinDistance: string;
  /** `id` is the watch's id (what POST /api/maps/watched/:id/stop takes). */
  watched: { id: string; since: string; by: string | null } | null;
  jobs: DrawerJob[];
  parcel?: { count: number; parcelId: string | null; address: string | null; [k: string]: unknown };
  /** Owner/Admin, Project manager, Sales only; the General contractor gets no key. */
  owner?: { line: string; occupiedLine: string | null; mailingLine?: string };
  history?: DrawerHistory;
  /** Null when the role lacks storm.read. */
  storm: DrawerStorm | null;
  /** Owner/Admin only: "change_tag", "open_city_site". */
  actions: Array<{ id: string; label: string }>;
}

// ---- GET /api/pipeline (server/pipeline.ts PipelineRow, A27a). Per OPEN JOB, not per property: it carries the job's step and the accountable
// user's ID. It has no property id (join by project id with drawer.jobs[].id, or by address line, unit and city for a card), and no person
// name: /api/members gives no names either, so the accountable person reads "unknown" in A41b (never invented). Needs project.read.
export interface PipelineRowLite {
  /** The project id: equals DrawerJob.id. */
  id: string;
  jobNumber: string;
  address: string | null;
  unit: string | null;
  city: string | null;
  /** A key of STEP_LABELS in @rooftec/domain (e.g. "leads"); the page shows STEP_LABELS[step]. */
  step: string;
  accountableUserId: string | null;
}
export interface PipelineBody { rows: PipelineRowLite[]; today: string }

/** What the page reads from the server, each answer on its own load state so one failure draws only its own part. */
export interface MapsData {
  properties: MapsLoad<MapsProperty[]>;
  stormDays: MapsLoad<StormDaysBody>;
  /** Reports for the chosen storm day; "idle" until a day is chosen. */
  stormReports: MapsLoad<StormReportsBody>;
  stormSources: MapsLoad<StormSourcesBody>;
  credits: MapsLoad<CreditLine[]>;
  layers: MapsLoad<LayerListing[]>;
  /** The watched ring for the chosen storm day; "idle" until a day is chosen. */
  watched: MapsLoad<WatchedRing>;
  /** The drawer of the selected building; "idle" until one is selected. */
  drawer: MapsLoad<DrawerBody>;
  /** The open jobs' steps (see PipelineBody). "denied" or "unavailable": the step reads "unknown", and is never filled from a sample. */
  pipeline: MapsLoad<PipelineBody>;
}

export type MapsTab = "props" | "storms";
export type StormPeriod = "30 days" | "12 months" | "5 years";
export type StormSize = "Any size" | "1 in or more" | "1.75 in or more";
export type MapsLayerKey = "dots" | "props" | "colour" | "reports" | "radar";
/** The map engine failed to start (app/map/live-map.ts LiveMapFailure); null while it runs or has not started. */
export type MapFailure = "device" | "style" | "timeout" | "context" | null;

/** The page's own UI state (the design's pgQ, pgSel, pgTab, pgDay, ...). Held by MapsPage with useState; addressed by the hash (#property=<id>, #storms=<day>). */
export interface MapsState {
  tab: MapsTab;
  /** The search box text. */
  query: string;
  /** The selected property id (uuid), or null. */
  selectedPropertyId: string | null;
  /** The selected building (building_index uuid) whose drawer is open, or null. */
  selectedBuildingId: string | null;
  /** The chosen storm day (YYYY-MM-DD), or null for none on the map. */
  stormDay: string | null;
  kinds: Readonly<Record<"Hail" | "Wind" | "Tornado", boolean>>;
  period: StormPeriod;
  size: StormSize;
  layers: Readonly<Record<MapsLayerKey, boolean>>;
  /** The report point whose popover is open. */
  reportId: string | null;
  /** "New lead" is waiting for a tap on the map (the design's pgPin). */
  pinMode: boolean;
  fullScreen: boolean;
  /** Locate me: asked, shown, or refused (the position is shown, never stored or sent). */
  me: "unasked" | "shown" | "refused";
  /** Which of the page's popups is open (PG-LAYERS, PG-LOCATE, PG-REPORT, PG-DAYDEF, PG-CREDITS), or null. */
  popup: string | null;
  tagOpen: boolean;
  /** The notice line under the tiles. */
  message: string;
  /** The Properties list is the open tab on a narrow screen / the "Use the property list" fallback was chosen. */
  listOpen: boolean;
  mapFailure: MapFailure;
  /** The aerial photo is on; its flight date is read from the credits when it is. */
  aerial: boolean;
  /** The moment to read the clock at; null before mount (server and first client render must match). */
  now: Date | null;
}

/** What the page gives MapHost (see the MapHostMount section at the top). The host reads nothing from the server; the page does. */
export interface MapHostProps {
  /** A tap on a building: its building_index uuid and point. */
  onBuilding(b: { id: string; lat: number; lng: number }): void;
  /** The selected building, drawn selected; null for none. */
  selectedBuildingId: string | null;
  /** Pin mode: a tap places a pin (the nearest building within a finger's width, else null) instead of opening a drawer. */
  picking: boolean;
  onPick(at: { lat: number; lng: number; buildingId: string | null }): void;
  /** Layers on or off (dots = building dots; props = company property points; colour has no source in A41b). */
  layers: Readonly<Record<MapsLayerKey, boolean>>;
  /** Street or aerial; the flight date is read by the page from the credits. */
  aerial: boolean;
  /** The chosen storm day's reports (reports layer) and what a tap on one does; the radar grid is read by the host's own caller when "radar" is on. */
  reports: readonly StormReportRow[];
  onReport(id: string): void;
  /** Bring this place into view at roof zoom (a card, a result, a drawer). */
  focus: { lat: number; lng: number } | null;
  /** The credit lines drawn inside the map area, word for word from /api/maps/credits, with the link to /maps/credits. */
  credits: readonly CreditLine[];
  /** The engine could not start: the page shows the design's "unavailable" state and stops mounting the host. */
  onFail(reason: Exclude<MapFailure, null>): void;
}

/** What MapHost takes beside MapHostProps. Both are optional: a page that passes none draws no watched points and no radar grid. */
export interface MapHostExtras {
  /** The watched addresses (and, with layers.props, the company's property points), drawn as MapView's markers. */
  points?: readonly MapPoint[];
  radar?: RadarGrid | null;
  /** A tap on one of `points`: the property's id. */
  onPoint?(id: string): void;
}

/** The callbacks the values builder wires into the board. Each is a plain function: the page decides what it does (state, fetch, navigate). */
export interface MapsActions {
  selectTab(tab: MapsTab): void;
  search(text: string): void;
  /** A tap on a building (from the map host) or on a search result: opens the drawer. */
  openBuilding(buildingId: string): void;
  /** A card in the Properties list: select it, fly to it, open its panel. */
  openProperty(propertyId: string): void;
  closeDrawer(): void;
  watch(propertyId: string): Promise<void>;
  unwatch(watchedId: string): Promise<void>;
  chooseDay(day: string | null): void;
  toggleKind(kind: "Hail" | "Wind" | "Tornado"): void;
  setPeriod(p: StormPeriod): void;
  setSize(s: StormSize): void;
  toggleLayer(k: MapsLayerKey): void;
  openReport(id: string): void;
  /** The New lead button (pin mode on/off) and "Place a pin". */
  newLead(): void;
  /** A tap in pin mode: the sheet opens with the point, the nearest building when one is within a finger's width, and the storm day on the map. */
  placePin(at: { lat: number; lng: number; buildingId: string | null }): void;
  cancelPin(): void;
  toggleFullScreen(): void;
  locate(): void;
  open(popup: string | null): void;
  toggleTagMenu(): void;
  /** Owner/Admin: change the shown permit tag (drawer action "change_tag"). */
  changeTag(tag: string): void;
  /** The shell's "retry" for any failed read, and the map's own retry after a failure. */
  retry(): void;
  /** "Directions": open a maps link at this point (no name or address is sent). Optional: a page that does not offer it leaves the button inert. */
  directions?(at: { lat: number; lng: number }): void;
  /** The map host's report that the engine failed. */
  mapFailed(reason: Exclude<MapFailure, null>): void;
}
