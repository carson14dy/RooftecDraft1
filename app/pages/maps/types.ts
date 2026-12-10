// Maps (A41b): the typed contract between the page, its values builder (values.ts), its client (client.ts) and its map host
// (MapHost.tsx). Shapes are copied from the server's answers (server/map/*.ts, server/storm/routes.ts, server/properties.ts,
// packages/domain/src/map-drawer.ts), not imported, so the browser bundle holds no server code. Contract only: A41b builds the rest.
// The key table is docs/tasks/A41-maps-keys.md.

/** One server answer: still loading, read, refused (403), or not readable (error, offline). Never "empty": unknown is not none (invariant 6). */
export type MapsLoad<T> = { status: "loading" } | { status: "ok"; data: T } | { status: "denied" } | { status: "unavailable" };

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
  watched: { since: string; by: string | null } | null;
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

/** What the page reads from the server, each answer on its own load state so one failure draws only its own part. */
export interface MapsData {
  properties: MapsLoad<MapsProperty[]>;
  stormDays: MapsLoad<StormDaysBody>;
  /** Reports for the chosen storm day; "loading" until a day is chosen and read. */
  stormReports: MapsLoad<StormReportsBody>;
  stormSources: MapsLoad<StormSourcesBody>;
  credits: MapsLoad<CreditLine[]>;
  layers: MapsLoad<LayerListing[]>;
  /** The watched ring for the chosen storm day; absent until a day is chosen. */
  watched: MapsLoad<WatchedRing>;
  /** The drawer of the selected building; absent until one is selected. */
  drawer: MapsLoad<DrawerBody>;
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
  /** The map host's report that the engine failed. */
  mapFailed(reason: Exclude<MapFailure, null>): void;
}
