// Canvass (A42b): the typed contract between the page (CanvassPage.tsx), its values builder (values.ts), its client (client.ts) and the map host.
// Shapes are copied from the server's answers (server/canvass/routes.ts, server/canvass/walk-list.ts, server/buildings/routes.ts,
// packages/domain/src/canvass.ts and storm-lead-score.ts), not imported, so the browser bundle holds no server code. Contract only: A42b builds the rest.
// The key table is docs/tasks/A42-canvass-keys.md. The pattern is app/pages/maps (A41b).
import type { StormDaysBody } from "../maps/types";

/** One server answer: not asked for yet, still loading, read, refused (403), or not readable (error, offline). Never "empty": unknown is not none (invariant 6). */
export type CanvassLoad<T> = { status: "idle" } | { status: "loading" } | { status: "ok"; data: T } | { status: "denied" } | { status: "unavailable" };

// ---- the door results (packages/domain/src/canvass.ts CANVASS_RESULTS; the board's BUILDING_STATUSES has the same seven, in this order: kit-s0 .. kit-s6)
export type CanvassStatus = "not_visited" | "no_answer" | "not_interested" | "interested" | "inspection_booked" | "do_not_knock" | "come_back";
/** The order of the board's tiles and of its `kit-s<i>` dot classes and `pg-f<i>` filter classes. */
export const CANVASS_ORDER: readonly CanvassStatus[] = ["not_visited", "no_answer", "not_interested", "interested", "inspection_booked", "do_not_knock", "come_back"];
/** Why a building is Do not knock (W20). A new Do not knock needs one; an earlier row has none and reads "reason not recorded". */
export type DnkReason = "sign_posted" | "asked_not_to_return";

// ---- GET /api/canvass/selection?(west&south&east&north | territory | stormDay&km&kinds)[&status=a,b] (canvass.read; 500 rows at most, ordered by id)
export interface SelectionBuilding {
  id: string;
  lat: number;
  lng: number;
  primaryUse: string | null;
  sqFeet: number | null;
  /** The latest door result; null when none (reads "Not visited"). */
  status: CanvassStatus | null;
  statusWords: string;
  statusAt: string | null;
  /** A membership id, not a name. Names come only from `territories[].assignedName` or the manage-only licences list. */
  assignedTo: string | null;
  notes: number;
}
export interface SelectionBody {
  /** The server's words for the source ("Territory X", "The map's view", "Within 1 km of the hail reports of storm day 2026-11-13"). */
  label: string;
  buildings: SelectionBuilding[];
  /** How many rows came back (at most `limit`). */
  shown: number;
  /** The selection's whole count, less the status filter when one is set. */
  total: number;
  /** The whole selection's count per status (not reduced by the status filter): the tiles. */
  byStatus: Partial<Record<CanvassStatus, number>>; // no do_not_knock key for a viewer who may not see it (D113.2)
  limit: number;
  words: { selection: string; notALead: string };
  credit: string;
}
/** The three ways to choose doors (the board's "This map view", "A territory", "Near a storm day"). A box is at most 0.2 degrees each way. */
export type SelectionSource =
  | { kind: "view"; west: number; south: number; east: number; north: number; zoom: number }
  | { kind: "territory"; id: string }
  | { kind: "storm"; day: string; km: 0.5 | 1 | 3 };

// ---- GET /api/territories (canvass.read): active ones only, with the storm day one was made from (null for a map view), and no member list.
export interface TerritoryRow {
  id: string;
  name: string;
  /** GeoJSON of the territory's box. */
  area: unknown;
  assignedTo: string | null;
  assignedName: string | null;
  createdAt: string;
  /** PATCH needs the revision that was read. */
  revision: number;
  /** Residential buildings inside it now. */
  buildings: number;
  /** YYYY-MM-DD when it was made from a storm day, else null. */
  stormDay: string | null;
}

// ---- GET /api/canvass/licences (canvass.manage only): Owner/Admin, Project manager and Sales members, with their latest licence
export interface Canvasser {
  /** The membership id: equals the viewer's own `id` for "my licence". */
  id: string;
  name: string;
  role: string;
  /** null: no licence on file, or the latest row withdrew it (the two read alike: "not on file"). */
  licenceNumber: string | null;
  /** YYYY-MM-DD, the last day; null with a number means no end date. */
  expiresOn: string | null;
}
export interface LicencesBody { canvassers: Canvasser[]; words: string }

// ---- GET /api/canvass/buildings/:id (canvass.read): the building's canvass record, used for the building panel and for "my licence" of a non-manager
export interface CanvassEvent {
  id: string;
  kind: "status" | "note" | "assign";
  status: CanvassStatus | null;
  statusWords: string | null;
  dnkReason: DnkReason | null;
  dnkReasonWords: string | null;
  note: string | null;
  assignedTo: string | null;
  assignedName: string | null;
  by: string;
  at: string;
}
export interface ResultBehaviours {
  id: CanvassStatus;
  words: string;
  wordsKey: string;
  countsAsKnock: boolean;
  needsLicence: boolean;
  locksBuilding: boolean;
  offersLead: boolean;
}
export interface BuildingCanvassBody {
  buildingId: string;
  gone: boolean;
  status: CanvassStatus | null;
  statusWords: string;
  statusAt: string | null;
  dnkReason: DnkReason | null;
  dnkReasonWords: string | null;
  assignedTo: string | null;
  assignedName: string | null;
  /** Newest first, 50 at most. */
  history: CanvassEvent[];
  directions: { apple: string; google: string };
  me: { licence: { onFile: boolean; number: string | null; expiresOn: string | null }; canManage: boolean };
  /** Present for canvass.manage only: who can be assigned. */
  canvassers: Array<{ id: string; name: string; role: string }>;
  statuses: ResultBehaviours[];
  dnkReasons: Array<{ id: DnkReason; words: string; wordsKey: string }>;
  words: { notALead: string; doNotKnock: string; licence: string; noContacts: string; selection: string };
}

// ---- GET /api/buildings-source (property.read): the index's release and count, for the board's footer line
export interface BuildingSourceBody {
  sources: Array<{ source: string; release: string | null; checkedAt: string | null; ok: boolean; reason: string | null; stored: number | null; refused: number | null; credit: string; shown: number; residential: number }>;
  words: Record<string, string>;
}

// ---- GET /api/canvass/storm-walk-list?day=&limit= (canvass.manage only). The board has no control for it yet (see the key table, "Walk list").
export interface StormWalkPart { id: string; label: string; /** null: unknown, never 0. */ points: number | null }
export interface StormWalkRow {
  rank: number;
  buildingId: string;
  lat: number;
  lng: number;
  /** null: any unknown part makes the score and the tier unknown. */
  score: number | null;
  tier: "A" | "B" | "C" | null;
  hailInches: number | null;
  parts: StormWalkPart[];
  /** The City parcel's site address: Owner/Admin only (city.private). Never an owner, mailing address, contractor, phone or email. */
  siteAddress?: string;
}
export interface StormWalkBody {
  day: string;
  limit: number;
  total: number;
  shown: number;
  counts: { opportunities: number; tiers: { A: number; B: number; C: number; unknown: number }; leftOut: { doNotKnock: number; openJob: number; inTerritory: number } };
  radarStored: boolean;
  reportsUsed: { hail: number; wind: number; unknownSize: number };
  permitsSearched: boolean;
  rows: StormWalkRow[];
  words: { caution: string; unknown: string };
  cityDataAsOf: string | null;
  cityDataAsOfText: string;
  credit: string;
}

/** What the page reads from the server, each answer on its own load state so one failure draws only its own part. */
export interface CanvassData {
  /** The chosen selection; "idle" for "This map view" before the map has a view, or when the view is too wide (> 0.2 degrees): the board says "Zoom in". */
  selection: CanvassLoad<SelectionBody>;
  territories: CanvassLoad<TerritoryRow[]>;
  /** canvass.manage only: "denied" for everyone else (not an error: those controls are not drawn). */
  licences: CanvassLoad<LicencesBody>;
  /** The storm-day list for the day picker: the same read the Maps page makes. */
  stormDays: CanvassLoad<StormDaysBody>;
  source: CanvassLoad<BuildingSourceBody>;
  /** The selected building's canvass record; "idle" until a building is opened. */
  building: CanvassLoad<BuildingCanvassBody>;
  /** The storm walk list for the chosen storm day (Owner/Admin); "idle" until asked for. */
  walkList: CanvassLoad<StormWalkBody>;
}

export type CanvassMode = "view" | "territory" | "storm";
/** Which of the page's own popups is open (the board's PG-ASSIGN, PG-TERR, PG-RETIRE, PG-WD, PG-CSV), or null. */
export type CanvassPopup = "PG-ASSIGN" | "PG-TERR" | "PG-RETIRE" | "PG-WD" | "PG-CSV" | null;
export type CanvassMapFailure = "device" | "style" | "timeout" | "context" | null;

/** The page's own UI state (the design's pgMode, pgTer, pgDay, pgKm, pgF, pgAsg, ...). Held by CanvassPage with useState; addressed by the hash (#territory=<id>, #storm=<day>&km=<km>). */
export interface CanvassState {
  mode: CanvassMode;
  territoryId: string | null;
  stormDay: string | null;
  km: 0.5 | 1 | 3;
  /** The door-result tiles that are on (an empty set filters nothing). Goes to the server as `status=`. */
  filters: ReadonlySet<CanvassStatus>;
  /** The map's current view and zoom, from the host's onView; null before the first move. */
  view: { west: number; south: number; east: number; north: number; zoom: number } | null;
  /** The membership id chosen in the Assign box; "" is Nobody (clears). */
  assignee: string;
  /** The building whose canvass record is open, or null. */
  selectedBuildingId: string | null;
  popup: CanvassPopup;
  licOpen: boolean;
  /** Licence form text by membership id: what was typed, before it is parsed. */
  licForm: Readonly<Record<string, { number?: string; lastDay?: string }>>;
  licError: Readonly<Record<string, string>>;
  /** The membership whose licence the Withdraw popup is about. */
  withdrawId: string | null;
  terForm: { name: string; who: string };
  terError: string;
  /** The notice line (a saved or refused write). */
  message: string;
  /** A write is in flight: every write runs once however often it is pressed. */
  busy: boolean;
  mapFailure: CanvassMapFailure;
  /** The moment to read the clock at; null before mount (server and first client render must match). */
  now: Date | null;
}

/** What the page gives the map host beside MapHostProps (A42b extends app/pages/maps/MapHost.tsx, or copies it: see the key table, "Map"). */
export interface CanvassHostExtras {
  /** The map's box and zoom after each move (MapView's onView). */
  onView(v: { west: number; south: number; east: number; north: number; zoom: number }): void;
  /** The company's canvass status per building id for the dots (GET /api/canvass?west&south&east&north); MapView's `canvass` prop. */
  canvass: Readonly<Record<string, string>>;
  /** The status filter: dots of other statuses are hidden (the board's pg-f<i> classes only hide the design's sample dots). */
  statusFilter: ReadonlySet<CanvassStatus>;
}

/** The callbacks the values builder wires into the board. Each is a plain function: the page decides what it does (state, fetch, navigate). Every write refuses without its right, and nothing here calls, texts or mails anyone. */
export interface CanvassActions {
  // choose doors
  setMode(mode: CanvassMode): void;
  chooseTerritory(id: string): void;
  chooseStormDay(day: string): void;
  setKm(km: 0.5 | 1 | 3): void;
  toggleFilter(s: CanvassStatus): void;
  clearFilters(): void;
  /** A row or a map dot: open that building's canvass record. */
  openBuilding(id: string): void;
  closeBuilding(): void;
  // record (canvass.record: Owner/Admin, Project manager, Sales). Each is one POST /api/canvass/buildings/:id/events with a new idempotency key.
  /** A door result; `dnkReason` is required for Do not knock and refused for any other result. */
  recordResult(buildingId: string, status: CanvassStatus, dnkReason?: DnkReason, acknowledge?: readonly string[]): Promise<void>;
  addNote(buildingId: string, note: string): Promise<void>;
  // manage (canvass.manage: Owner/Admin)
  /** One building's assignee ("" clears), kind "assign". */
  assignOne(buildingId: string, assignedTo: string | null): Promise<void>;
  /** POST /api/canvass/assign: the selected buildings (500 at most per request), `assignedTo` null clears. */
  assignSelection(buildingIds: readonly string[], assignedTo: string | null): Promise<void>;
  setAssignee(membershipId: string): void;
  /** POST /api/territories: a name of 1 to 80 characters, the map view's box (at most 0.2 degrees), an assignee, and the storm day when made from one. */
  createTerritory(input: { name: string; box: { west: number; south: number; east: number; north: number }; assignedTo: string | null; stormDay?: string }): Promise<void>;
  /** PATCH /api/territories/:id with the revision read. The board has no control for a rename or a re-assignment (the old tab had none either). */
  renameTerritory(id: string, revision: number, name: string): Promise<void>;
  retireTerritory(id: string, revision: number): Promise<void>;
  /** POST /api/canvass/licences: `licenceNumber` null withdraws; `expiresOn` YYYY-MM-DD or null. */
  saveLicence(membershipId: string, licenceNumber: string | null, expiresOn: string | null): Promise<void>;
  /** GET /api/canvass/storm-walk-list?day= (no board control yet). */
  loadWalkList(day: string): void;
  /** GET /api/canvass/export.csv: the company's whole canvass file, not the selection. Saves the file only once the server has sent it; a refusal or a failure rejects and saves nothing. */
  exportCsv(): Promise<void>;
  // the page's own state
  open(popup: CanvassPopup): void;
  toggleLicences(): void;
  setLicField(membershipId: string, field: "number" | "lastDay", text: string): void;
  setTerritoryField(field: "name" | "who", text: string): void;
  retry(): void;
  mapFailed(reason: Exclude<CanvassMapFailure, null>): void;
  /** "Directions": open the person's maps app at the building's point; the coordinates only. */
  directions?(at: { lat: number; lng: number }): void;
  /** Opens the Withdraw popup for this member (`open("PG-WD")` cannot say whose licence). */
  openWithdraw?(membershipId: string): void;
  /** Shows a licence form's refusal under its row. */
  setLicError?(membershipId: string, text: string): void;
}
