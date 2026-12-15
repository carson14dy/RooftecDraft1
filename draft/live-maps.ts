// @ts-nocheck
// The live map inside the draft's Maps board (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §11.8 D-B; Carson's
// answers of 2026-11-28, decisions 1 to 12; mount design §0 to §9 with every fix of its adversarial check). Draft only:
// production never imports anything under draft/.
//
// The board's own logic (app/ui/legacy/Maps.logic.ts, generated, never edited) is subclassed: the methods below are
// the pinned ones, overridden, and one pass in renderVals() patches the bag the screen reads. The MapLibre map itself
// is the shared engine (app/map/live-map.ts) in a draft-owned element inside #kit-map; the rail and its panels are a
// React portal beside it (draft/live-maps-view.ts). Untyped, as the design logic it extends is.
//
// Session choices of 2026-11-28 (the main session's, recorded in the task record and CHANGELOG.md):
// - the 2025-07-09 sample day is exempt from the Period tile, and its row title carries " (sample day)";
// - more packed days (2026-11-29; spec §5.4 S1, S2, S4, under Carson's allowed-differences line of 2026-11-28): every
//   packed day lists under its own date with " (sample day)", exempt from the Period tile (a note says so while the
//   tile would hide one); the radar-only day lists while Hail is on, under Any size only; "Pick a date…" opens a
//   calendar of the stored days; "Storm days on the map (pick several)" is the opt-in for several days (one day stays
//   the default); "Only near the chosen storm days" keeps the building dots near the shown reports; the address
//   (#storms=) names the days on the map, and a day the draft does not hold (the drawn Nov 13) opens the default day;
// - the sample saved properties stay in the list and drawers with no pin from the pinned drawn map (its made-up
//   coordinates) on the live map; the jobs are pinned instead by the live engine at their real places (below);
// - job pins (Carson, 2026-11-29, decision register part G, "App's jobs on real houses"): each job of the Pipeline and
//   Index is pinned at its place from the pack's jobs.json (scripts/draft-pack.mjs: the Census geocoder, then Nominatim,
//   on the nearest index building), badged by the step the board holds now (kitStepNow), so a moved step recolours;
//   an address not found has a marked approximate spot ("Approximate place: address not found on the map", in its name
//   and card); a tap opens the job's card in the map box, with "Open the job"; "My properties" switches them;
// - storm opportunity leads (part G, "Automatic per storm day"): computed in the page for every packed day from the
//   index (app/map/opportunities.ts), drawn for the days on the map, listed in the Storms tab under "Opportunity leads"
//   with the day, the reason and the distance, and named on a building's card; a person files one as a full Lead
//   ("File as a lead": the pinned New lead sheet with the source Storm opportunity and the storm day). No door result
//   is recorded for real buildings in the draft, so no building is left out as Do not knock here;
// - lead sources (part G, "Straight into Leads"): the New lead sheet on this board lists Ad, Word of mouth and Storm
//   opportunity too (Canvass is pinned), and the pinned toast "Added to Opportunity Leads." for an Interested door is
//   not said: an Interested door stays a door status (the pinned files keep their rule);
// - a tap on a real building opens a small card inside the map box, never the sample P-101 drawer;
// - nothing drawn is stored: lasso selections, territories and note pins live in the page only;
// - the door-knock heatmap has no data in the draft; weather service warnings show their unavailable line (O16);
// - the Storm outlook layer shows the archived 2025-07-09 day-1 outlook, labelled a forecast with its valid time;
// - the map opens around the device's location, else the company's own building (Carson, 2026-11-30; MAP-1, zoom 15):
//   it opens at the company at once and asks the browser once, without waiting; a late answer moves it only while
//   the person has not touched it, a refusal or an error is silent, and the position is shown only, never stored or
//   sent (state holds the pgMe flags, never coordinates). Locate me still asks after the pinned dialog's Continue;
// - at 600 px and narrower, and on a phone turned sideways (MT5, 2026-11-29; P10 Proposed, variant C "one Tools
//   button"): the rail is a tool grid one Tools button opens, the options panel a chip above the credit lines, all
//   inside the map box (draft/live-maps.css); choosing a tool, a panel or a card there enters the pinned full screen,
//   left again when the last of them closes (rtRoom); one sheet shows at a time; a finger's gesture with the lasso
//   takes tapped corners only, on any device, and a mouse or a pen keeps the drag (app/map/tools.ts lassoGesture),
//   with the lasso's hint following the pointer that last pressed the map (railModel's lassoInput); the phone's stack
//   is cover for the report marks, never a fence they are moved round, and a mark shows whole or not at all, moved
//   at most a mark's width there and five radii beside the rail (rtClearRects).
import { attributionLines, DRAFT_CREDITS } from "../app/map/credits";
import { flightWords } from "../app/map/flight";
import { isEditableTarget } from "../app/map/geolibre/keys";
import { COARSE_HIT_PAD, FILL_COVER, FILL_MOVE_OUT, FILL_QUERY, fillLayout, fillPadding, fitExtra, keyFloor, listOpen, LIST_OPEN_MIN_WIDTH, paddedCentre, padRects, readLayoutPrefs, rightSide, segKinds, segOrder, TOP, writeLayoutPrefs } from "../app/map/fill-layout";
import { pointInRing } from "../app/map/geometry";
import { currentAreaZone } from "../app/shell/current-area";
import { createLiveMap, MARK_MOVE_RADII, RAIL_MOVE_RADII } from "../app/map/live-map";
import { escapeStep, isGhostOfMapTap, isMapTap, needsRoom, notePinRadius, notePinReach, panClearOfStack, railKeyEvent, railModel, ringSideLengths, toolbarArrow, toolGrid, wholeRailHeight } from "../app/map/rail";
import {
  bandWords, dayLabel, KIND_WORDS, NO_REPORT_STORED, reportPlace, reportSize, reportWhen, noRadarEstimateFor, OUTSIDE_STORED_AREA_NOTE, radarKeyLines, reportLine, reportsShown, reportTitle, shortDay, STORM_KEY, windMarked, windWords,
} from "../app/map/storm-day";
import { APPROXIMATE_PLACE, jobPinLabel, opportunityFeatures, STEP_PINS, stepName } from "../app/map/layers";
import {
  dayCountLine, distanceWords, groupOpportunities, groupTitle, inBounds, jobStormNote, leftOutLines, OPPORTUNITY_CAUTION, OPPORTUNITY_NO_ADDRESS, OPPORTUNITY_PRECISION, OPPORTUNITY_WHAT, opportunityLine, stormOpportunities, unknownLines,
} from "../app/map/opportunities";
import { INITIAL_TOOL_STATE, toolReducer } from "../app/map/tools";
import { openView } from "../app/map/open-view";
import { bandOf, liveMapLabel, NO_BUILDING_HERE, OPEN_ZOOM, PICK_A_BUILDING_FIRST, statusLine, zoomButtons } from "../app/map/zoom-bands";
import { BUILDING_STATUSES, JOBS, may, NOW, PEOPLE, person, story } from "../fixtures/canvas/registry";
import "./live-maps.css";
import { withLiveMap } from "./live-maps-view";
import { AERIAL_CITY, AERIAL_NEAR, flightAt, loadBuildings, loadPackIndex, loadPhotoIndex, loadStyle, photoIndexRead, registerPackProtocol } from "./pack-load";
import {
  allNotInFilter, askedLine, calDays, calendarHolds, CAUTION, cardStormLines, dayShows, dayTags, hashWithStorms, joinWords, kmOf, monthTitle, monthWeeks, nearKeep, nearLines, nearStatNote,
  leadDayLine, noReportLine, noReports, notInFilter, notInFilterPick, offTheMap, openMonth, packedDaysOf, PERIOD_NOTE, periodKeeps, RADAR_HIGHEST, radarForDays, radarStored,
  ROW_OFF, ROW_ON, SAMPLE_TAG, sampleLine, storedMonths, stormsInHash, unavailableLine, unknownPartLine,
} from "./storm-tools";

/** The draft map's mode, set before the board is built (the board's constructor reads it through pageState and pgHash). */
export const RT = { mode: "drawn", packs: null };

/** The city view: the last resort start, only when the company's own building is not in the pack (MAP-1; app/map/open-view.ts). */
export const HOME = { center: [-96.73, 43.545], zoom: 11.4 };
const NOTE_PINS = "rt-note-pins";
const NOTE_PIN_COLOUR = "#0E7490";

/** WebGL 2 is what MapLibre 6 asks for; the probe's context is released at once. */
export function webglWorks() {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

const mark = (m) => {
  try {
    document.documentElement.setAttribute("data-rt-map", m);
  } catch {
    // no document (unit tests): nothing to mark
  }
};
const pad = (b, d) => [b[0] - d, b[1] - d, b[2] + d, b[3] + d];
/** A media query's answer now, or false with none (unit tests). */
const media = (q) => {
  try {
    return window.matchMedia(q).matches;
  } catch {
    return false;
  }
};
/**
 * Listens to a media query's changes, with the older addListener where a browser has no addEventListener on it
 * (Safari before 14); returns the way to stop. Nothing with no media queries (unit tests).
 */
export function onMedia(q, fn) {
  try {
    const m = window.matchMedia(q);
    if (typeof m.addEventListener === "function") {
      m.addEventListener("change", fn);
      return () => m.removeEventListener("change", fn);
    }
    if (typeof m.addListener === "function") {
      m.addListener(fn);
      return () => m.removeListener(fn);
    }
  } catch {
    // no media queries
  }
  return () => {};
}
/**
 * The phone layout (MT5), as draft/live-maps.css: 600 px and narrower on any pointer, and a coarse pointer in a window
 * 500 px tall or less (a phone turned sideways), whose map box is too short for the rail.
 */
export const PHONE = "(max-width: 600px), (pointer: coarse) and (max-height: 500px)";
const meets = (a, b) => a[0] <= b.east && a[2] >= b.west && a[1] <= b.north && a[3] >= b.south;
const inBox = (r, b) => r.lon >= b.west && r.lon <= b.east && r.lat >= b.south && r.lat <= b.north;

/**
 * Before mountBoard: reads the pack index. No packs in this build: the pinned board, unchanged (the drawn map, D-A).
 * Otherwise the subclass and the wrapped screen, in live mode, or failed mode where WebGL 2 is missing (T13).
 */
export async function prepareMaps(Base, screen) {
  const idx = await loadPackIndex().catch((e) => {
    console.warn("draft map: the map packs did not load", e);
    return null;
  });
  if (!idx) return { Logic: Base, screen };
  const mapHost = document.createElement("div");
  mapHost.className = "rt-map";
  // The shell's Spanish pass never rewrites the credit lines inside the map.
  mapHost.setAttribute("data-sh-nw", "");
  // Inline, so MapLibre's own .maplibregl-map rule (position: relative) cannot move it.
  Object.assign(mapHost.style, { position: "absolute", left: "0", right: "0", bottom: "0", top: "0px", zIndex: "0" });
  const uiHost = document.createElement("div");
  uiHost.className = "rt-ui";
  // The Storms tab's storm tools (S1, S2 at the top of the day list; the Period note under the Period tiles; S4 after
  // the "On the map" box) and the calendar's dialog at the page's foot: draft-owned elements, each left whole by the shell's Spanish pass (their words have no Spanish
  // rows yet).
  const own = (cls) => {
    const e = document.createElement("div");
    e.className = cls;
    e.setAttribute("data-sh-nw", "");
    e.setAttribute("lang", "en");
    return e;
  };
  // The filled page's own controls (part G, 2026-11-29): the list's handle and the folded pill's switch in the title
  // band, the key card's Map key button before the status line (rtAttach places them; draft/live-maps-view.ts draws).
  const fillHost = (cls) => own("rt-fillhost " + cls);
  RT.packs = {
    ...idx,
    hosts: {
      mapHost, uiHost, pickHost: own("rt-s1"), perHost: own("rt-s1p"), nearHost: own("rt-s4"), oppHost: own("rt-opp"), calHost: own("rt-calhost"),
      handleHost: fillHost("rt-handlehost"), switchHost: fillHost("rt-switchhost"), keyHost: fillHost("rt-keyhost"),
    },
  };
  RT.mode = webglWorks() ? "live" : "failed";
  return { Logic: liveMapsClass(Base), screen: withLiveMap(screen, RT.packs.hosts) };
}

/** Counts the building points inside a ring (the drawing's corners), with a box test first; with `keep`, only those it keeps (S4). */
export function pointsInside(index, ring, keep = null) {
  if (!index || !ring || ring.length < 3) return 0;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of ring) {
    w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
  }
  const p = index.positions;
  let c = 0;
  for (let i = 0; i < index.count; i++) {
    const x = p[2 * i], y = p[2 * i + 1];
    if (x < w || x > e || y < s || y > n || (keep && !keep[i])) continue;
    if (pointInRing([x, y], ring)) c++;
  }
  return c;
}

/** Every packed storm day, newest first (draft/storm-tools.ts packedDaysOf). */
export const packedDays = () => packedDaysOf(RT.packs);
/** The packed day of a date, or null. */
export const packOf = (date) => (date ? packedDays().find((p) => p.day.date === date) || null : null);
/** The pack's default day (storms.json and radar.json). */
export const defaultPack = () => packedDays().find((p) => p.isDefault) || packedDays()[0] || null;
/** The days in the order they are listed and named: newest first. */
const newest = (ps) => [...ps].sort((a, b) => (a.day.date < b.day.date ? 1 : a.day.date > b.day.date ? -1 : 0));

/** The Maps board's logic with the live map: every override names a pinned method (tests/unit/live-maps-logic.test.ts). */
export function liveMapsClass(Base) {
  return class LiveMaps extends Base {
    // ---- State and the address ----
    pageState() {
      const s = super.pageState();
      const h = this.pgHash();
      const prefs = readLayoutPrefs(this.rtStore());
      return Object.assign(s, {
        pgLay: Object.assign({}, s.pgLay, { warn: false, outlook: false }),
        rtMode: RT.mode === "failed" ? "failed" : "loading",
        rtTool: INITIAL_TOOL_STATE, rtPanel: null, rtView: null, rtCard: null, rtCur: null,
        rtPins: [], rtPinNote: "", rtHide: {}, rtWho: null, rtHeat: false, rtHeatPer: "30 days",
        rtAer: 0, rtTiles: false, rtDrawFail: false,
        // MT5: the phone layout (as the stylesheet reads it), its tool grid, closed at first, and whether the full screen
        // showing was entered for a tool, a panel or a card (rtRoom), so it is left again when they close.
        rtPhone: media(PHONE), rtGrid: false, rtAutoFull: false,
        // A coarse primary pointer, as the stylesheet's P3 sizes read it (MT5's check): the engine and the words follow.
        rtCoarse: media("(pointer: coarse)"),
        // S2: several storm days at once, by opt-in (one day stays the default, decision 8 (a)); the days in the order
        // they were put on the map, pgDay (the pinned day on the map) last. An address naming several opts in.
        rtMulti: h.days.length > 1, rtDays: h.days.length > 1 ? h.days : [],
        // S1: the calendar's month while it is open, and its own message line; S4: the filter by storm and its distance.
        rtCal: null, rtCalMsg: "", rtCalAt: 0, rtNear: false, rtNearKm: "1 km",
        // The line for asked days the draft does not hold, kept for the status line while those days stay on (rtAskedOf).
        rtAsked: this.rtAskedOf(h),
        // Part G: how many rows each open group of a day's opportunity list shows (none: closed), and "Only in the map view".
        rtOppOpen: {}, rtOppInView: false,
        // The filled page (part G, 2026-11-29): the viewer's own choices, kept in this browser (rtPrefs): the list open
        // or folded (null: none made, so it follows the window, open at 1200 px and wider) and the key card open.
        rtList: prefs.list, rtKeyOpen: prefs.key, rtWide: media("(min-width: " + LIST_OPEN_MIN_WIDTH + "px)"),
        // A window wide and tall enough to fill (FILL_QUERY: the shell's header keeps one row, and the right-hand column
        // stands under the app rail).
        rtRoomy: media(FILL_QUERY),
      }, this.rtUnpackedMsg(h));
    }
    /**
     * The address: "#storms=<date>" (pinned), or several days "#storms=<d1>,<d2>" (S2), the last the pinned day on the
     * map. Only packed days that read are put on the map; an address that names none of them (the drawn Nov 13 of the
     * pinned links) opens the default packed day (`fallback`). `unpacked` lists the asked days the draft does not hold,
     * and `unavailable` the packed days whose files did not read (never "not packed": S0d's words). `raw` is the
     * address to read (a hashchange's new URL), or the page's own.
     */
    pgHash(raw) {
      const h = super.pgHash();
      if (typeof raw !== "string") {
        raw = "";
        try {
          raw = String(window.location.hash || "");
        } catch {
          // no window: no address
        }
      }
      const s = stormsInHash(raw), asked = s.days;
      const gone = (RT.packs && RT.packs.unavailableDays) || [];
      const packed = RT.packs ? asked.filter((d) => packOf(d)) : [];
      const unavailable = RT.packs ? asked.filter((d) => !packOf(d) && gone.includes(d)) : [];
      const unpacked = RT.packs ? asked.filter((d) => !packOf(d) && !gone.includes(d)) : [];
      const def = RT.packs ? defaultPack() : null;
      const fallback = !packed.length && !!(unpacked.length || unavailable.length) && !!def;
      const day = packed.length ? packed[packed.length - 1] : fallback ? def.day.date : null;
      return Object.assign({}, h, { storms: s.storms, day, days: packed.length ? packed : day ? [day] : [], unpacked, unavailable, fallback });
    }
    /** The line for the asked days not put on the map (askedLine), as a pgMsg patch, or nothing. */
    rtUnpackedMsg(h) {
      const a = this.rtAskedOf(h);
      return a ? { pgMsg: a.line } : {};
    }
    /**
     * The same line with the days it put on the map: the status line under the map repeats it while exactly those days
     * stay on (a phone shows the map first, and the line above the day list is far below it). Any change the person
     * makes to the days on the map ends it (setState). Null for none.
     */
    rtAskedOf(h) {
      const unpacked = h.unpacked || [], unavailable = h.unavailable || [];
      if ((!unpacked.length && !unavailable.length) || !defaultPack()) return null;
      return { line: askedLine(unpacked, unavailable, h.fallback ? defaultPack().day.label : null), days: h.days.join(",") };
    }
    /**
     * The pinned setState, with one rule added: a change to the days on the map (a row, the calendar, the tiles, the
     * several-days switch, Take it off the map, the pinned reset) ends a link's asked-days line, so it never comes back
     * when the person puts the same days on again. A link's own patch sets the line anew (rtHashRead).
     */
    setState(patch, cb) {
      const st = this.state || {};
      const p = typeof patch === "function" ? patch(st) : patch;
      if (p && st.rtAsked && !("rtAsked" in p)) {
        const sel = (s) => (s.rtMulti ? [...(s.rtDays || []).filter((d) => d !== s.pgDay), s.pgDay] : [s.pgDay]).join(",");
        if (sel(Object.assign({}, st, p)) !== sel(st)) return super.setState(Object.assign({}, p, { rtAsked: null }), cb);
      }
      return super.setState(p, cb);
    }
    /**
     * The pinned mount, with its hashchange listener wrapped (S2): the pinned one sets the tab and the day on the map,
     * and the draft's part (rtHashRead) sets the other chosen days and the line in the same pass, before the board
     * draws. Both read the link itself, so the address the board writes back after a draw never stands in for it.
     */
    pgMount() {
      super.pgMount();
      const pinned = this._pgHash;
      if (typeof pinned !== "function") return;
      try {
        window.removeEventListener("hashchange", pinned);
      } catch {
        // no window
      }
      this._pgHash = (e) => {
        pinned(e);
        this.rtHashRead(e);
      };
      try {
        window.addEventListener("hashchange", this._pgHash);
      } catch {
        // no window
      }
    }

    rtOk() {
      const m = (this.state || {}).rtMode;
      return m === "loading" || m === "ready";
    }
    /** Job pins show as the pinned pins do: "My properties" on, the panel ready (or unavailable), and Maps access. */
    rtPinsOn(st0) {
      const st = st0 || this.state || {}, pn = this.shPanel();
      return (st.pgLay || {}).props !== false && (pn.ready || pn.unavailable) && may(st.shWho, "maps") !== "none";
    }

    // ---- Storm days: every packed day under its own date (S1, S2) ----
    pgDayList(st) {
      // The Period tile is not applied: every packed day is more than 12 months before the sample clock (PERIOD_NOTE).
      const K = st.pgKinds || {}, size = st.pgSize || "Any size";
      return packedDays().map((p) => p.day).filter((d) => dayShows(d, K, size));
    }
    pgDayOn() {
      const st = this.state || {};
      if (!this.rtOk() || !this.shPanel().ready) return null;
      return st.pgDay && this.pgDayList(st).some((d) => d.date === st.pgDay) ? packOf(st.pgDay).day : null;
    }
    /**
     * The days on the map, as packed days, in the order they were put on (the pinned day on the map, pgDay, last): one
     * day unless several are opted in (S2). Only days whose rows show (the Kind and size tiles), as the pinned pgDayOn.
     */
    rtChosen(st0) {
      const st = st0 || this.state || {};
      if (!this.rtOk() || !this.shPanel().ready || !st.pgDay) return [];
      const list = this.pgDayList(st), shows = (d) => list.some((x) => x.date === d);
      if (!shows(st.pgDay)) return [];
      const dates = st.rtMulti ? [...(st.rtDays || []).filter((d) => d !== st.pgDay && shows(d)), st.pgDay] : [st.pgDay];
      return dates.map(packOf).filter(Boolean);
    }
    /** The pinned row press: one day replaces the day on the map, or comes off; with several opted in, it is added or taken off alone. */
    pgDaySet(date) {
      const st = this.state || {}, p = packOf(date);
      if (!p) return;
      const pop = st.shPop === "PG-REPORT" ? null : st.shPop;
      if (!st.rtMulti) {
        const on = st.pgDay !== date;
        this.setState({ pgDay: on ? date : null, rtDays: [], pgMsg: on ? "" : offTheMap([p.day.label]), shPop: pop });
        return;
      }
      const now = this.rtChosen().map((x) => x.day.date);
      if (now.includes(date)) {
        const rest = now.filter((d) => d !== date);
        this.setState({ pgDay: rest.length ? rest[rest.length - 1] : null, rtDays: rest, pgMsg: offTheMap([p.day.label]), shPop: pop });
      } else this.setState({ pgDay: date, rtDays: [...now, date], pgMsg: "", shPop: pop });
    }
    pgRepsOn(st, day) {
      if (!day || !day.sample) return super.pgRepsOn(st, day);
      const p = packOf(day.date);
      return reportsShown(p ? p.reports : [], st.pgKinds || {}, st.pgSize || "Any size", { largestHailIn: day.largestHailIn });
    }
    /** The report points of the days on the map, each day's by the tiles (pgRepsOn). */
    rtReps(st, chosen) {
      return chosen.flatMap((p) => this.pgRepsOn(st, p.day));
    }
    /** A tile change keeps each day on the map only while its row still shows (pinned); with several days, each on its own. */
    pgFilter(patch) {
      const st = this.state || {}, now = this.rtChosen(st);
      if (!st.rtMulti || now.length < 2) return super.pgFilter(patch);
      const list = this.pgDayList(Object.assign({}, st, patch));
      const keep = now.filter((p) => list.some((d) => d.date === p.day.date)), gone = now.filter((p) => !keep.includes(p));
      if (!gone.length) return this.setState(Object.assign({}, patch, { pgMsg: "" }));
      if (!keep.length) return this.setState(Object.assign({}, patch, { pgDay: null, rtDays: [], pgMsg: allNotInFilter(now.length) }));
      const dates = keep.map((p) => p.day.date);
      this.setState(Object.assign({}, patch, { rtDays: dates, pgDay: dates.includes(st.pgDay) ? st.pgDay : dates[dates.length - 1], pgMsg: notInFilter(newest(gone).map((p) => p.day.label)) }));
    }
    /** The radar of the days on the map (radarForDays), kept while the days stay the same. */
    rtRadar(chosen) {
      const key = chosen.map((p) => p.day.date).join(",");
      if (!this._rtRadarC || this._rtRadarC.key !== key) {
        let r;
        try {
          r = radarForDays(chosen);
        } catch (e) {
          // Grids that do not line up are never resampled: each chosen day is then unknown (R1).
          console.warn("draft map: the radar of the chosen days", e);
          r = { geo: null, merged: null, missingDays: chosen.map((p) => p.day.date), unknownDays: [] };
        }
        this._rtRadarC = { key, r };
      }
      return this._rtRadarC.r;
    }
    /** The day whose archived outlook shows (O17): the pinned day on the map, or the default day with none on. */
    rtOutlookDay(chosen) {
      return chosen.length ? chosen[chosen.length - 1] : defaultPack();
    }
    /**
     * S4: the building points within the chosen distance of the shown reports of the days on the map (the existing
     * selection rule), kept while the days, the reports and the distance stay the same; null while the filter is off.
     */
    rtNearOf(st, chosen) {
      if (!st.rtNear || !chosen.length || !this._rtIndex) return null;
      const reps = this.rtReps(st, chosen), km = st.rtNearKm || "1 km";
      const key = chosen.map((p) => p.day.date).join(",") + "|" + reps.map((r) => r.id).join(",") + "|" + km;
      if (!this._rtNear || this._rtNear.key !== key) {
        const r = nearKeep(this._rtIndex, reps, kmOf(km));
        this._rtNear = { key, keep: r.keep, count: r.count, reps: reps.length };
      }
      return this._rtNear;
    }
    /**
     * S2's opt-in: on, the day on the map stays and others can be added; off, the last one put on stays (one day). Its
     * message goes to the calendar's own line while the calendar is open (its switch is there too), never to the
     * pinned line behind the dialog, as a several-days pick's does (rtCalPick).
     */
    rtMultiTog() {
      const st = this.state || {}, now = this.rtChosen();
      const say = (msg) => (st.rtCal ? { rtCalMsg: msg, pgMsg: "" } : { pgMsg: msg });
      if (!st.rtMulti) {
        this.setState(Object.assign({ rtMulti: true, rtDays: now.map((p) => p.day.date) }, say("")));
        return;
      }
      const gone = now.slice(0, -1);
      this.setState(Object.assign({ rtMulti: false, rtDays: [] }, say(gone.length ? offTheMap(newest(gone).map((p) => p.day.label)) : "")));
    }

    // ---- S1: the calendar ----
    rtCalOpen() {
      const now = this.rtChosen(), m = openMonth(packedDays().filter((p) => calendarHolds(p.day)).map((p) => p.day.date), now.length ? now[now.length - 1].day.date : null);
      if (!m) return;
      this.setState({ rtCal: m, rtCalMsg: "", pgMsg: "" }, () => this.rtCalFocus());
    }
    rtCalClose(back = true) {
      if (!(this.state || {}).rtCal) return;
      this.setState({ rtCal: null, rtCalMsg: "" }, () => {
        if (back) this.rtFocusEl("#rt-cal-b");
      });
    }
    /**
     * A stored day pressed in the calendar: the pinned row press (pgDaySet). One day: the calendar closes, and the focus
     * goes back to "Pick a date…". Several: it stays open for the next day. A day the tiles hide is not put on the map,
     * and the tiles are not changed: the calendar says so.
     */
    rtCalPick(date) {
      const st = this.state || {}, p = packOf(date);
      if (!p) return;
      if (!this.pgDayList(st).some((d) => d.date === date)) {
        this.setState({ rtCalMsg: notInFilterPick(p.day.label) });
        return;
      }
      // One day: picking the day already on the map keeps it there (a date picker's Enter keeps its date); the rows
      // stay the way to take a day off (UX check, 2026-11-29; Proposed).
      if (!st.rtMulti && this.rtChosen(st).some((x) => x.day.date === date)) {
        this.rtCalClose();
        return;
      }
      this.pgDaySet(date);
      if (!st.rtMulti) this.rtCalClose();
      // Several: the message shows in the calendar only, so it is said once (the pinned line is behind the dialog).
      else this.setState({ rtCalMsg: (this.state || {}).pgMsg || "", pgMsg: "" });
    }
    rtCalMonth(m) {
      this.setState({ rtCal: m, rtCalMsg: "" }, () => this.rtCalFocus(true));
    }
    /** The focus in the calendar: the day on the map, or its first stored day, or (after a month step) the step pressed. */
    rtCalFocus(step = false) {
      const host = RT.packs && RT.packs.hosts && RT.packs.hosts.calHost;
      if (!host || typeof host.querySelector !== "function") return;
      const pick = step ? [".rt-calnav .kit-act:focus", ".rt-cald[aria-pressed=\"true\"]", ".rt-cald", ".sh-x"] : [".rt-cald[aria-pressed=\"true\"]", ".rt-cald", ".sh-x"];
      for (const sel of pick) {
        const el = host.querySelector(sel);
        if (el) {
          if (el !== document.activeElement) el.focus?.({ preventScroll: true });
          return;
        }
      }
    }
    /** The calendar's Tab stays inside it (Esc is rtKey's, on the document, so it works wherever the focus sits). */
    rtCalKey(e) {
      if (e.key !== "Tab") return;
      const box = e.currentTarget, f = [...box.querySelectorAll("button:not([disabled])")].filter((b) => b.getClientRects().length > 0);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (i < 0) {
        // The focus is on the dialog itself (a press on no control): Tab goes to its first control, Shift+Tab its last.
        e.preventDefault();
        f[e.shiftKey ? f.length - 1 : 0].focus();
      } else if (e.shiftKey && i === 0) {
        e.preventDefault();
        f[f.length - 1].focus();
      } else if (!e.shiftKey && i === f.length - 1) {
        e.preventDefault();
        f[0].focus();
      }
    }
    /** "Show on the map" (the phone): the map box comes into view, and takes the focus (its live keyboard, T7). */
    rtShowMap() {
      try {
        const box = this.kitMapEl(), wrap = box && box.closest ? box.closest(".pg-mapwrap") || box : box;
        wrap?.scrollIntoView?.({ block: "start", behavior: media("(prefers-reduced-motion: reduce)") ? "auto" : "smooth" });
        box?.focus?.({ preventScroll: true });
      } catch {
        // no layout
      }
    }
    /** Focuses an element by selector in the page, without a scroll. */
    rtFocusEl(sel) {
      try {
        document.querySelector(sel)?.focus?.({ preventScroll: true });
      } catch {
        // no document
      }
    }

    // ---- The address follows the days on the map (S2: #storms= round-trips them) ----
    /**
     * After each change: the address names the days on the map, in the order they were put on, so a reload or a shared
     * link opens them again. Written with replaceState (no new history entry, no hashchange). An address with no storms=
     * part is left alone while no day is on.
     */
    rtHashWrite() {
      if (!RT.packs || !this.rtOk() || !this.shPanel().ready) return;
      let raw = "";
      try {
        raw = String(window.location.hash || "");
      } catch {
        return;
      }
      const now = this.rtChosen().map((p) => p.day.date), key = now.join(",");
      if (this._rtHashKey === key) return;
      this._rtHashKey = key;
      const cur = stormsInHash(raw);
      if (!cur.storms && !now.length) return;
      if (cur.storms && cur.days.join(",") === key) return;
      try {
        window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search + hashWithStorms(raw, now));
      } catch {
        // no history: the address stays
      }
    }
    /**
     * A new address while the page is open, just after the pinned listener put its day on the map (pgMount): the
     * link's days replace the chosen set (several opt in), and the asked days the draft does not hold are named. The
     * link is read from the event, never from an address the board has since written. With no storms= part the days
     * stay, and the next write names them again.
     */
    rtHashRead(e) {
      this._rtHashKey = undefined;
      let raw;
      try {
        const u = e && typeof e.newURL === "string" ? e.newURL : null;
        if (u !== null) raw = u.indexOf("#") >= 0 ? u.slice(u.indexOf("#")) : "";
      } catch {
        // no event: the page's address
      }
      const h = this.pgHash(raw);
      // No storms= part: the days stay on, and the address names them again now (nothing else changes to draw).
      if (!h.storms) return this.rtHashWrite();
      const st = this.state || {};
      const patch = Object.assign({ pgDay: h.day, pgTab: "storms", pgMsg: "", rtAsked: this.rtAskedOf(h) }, this.rtUnpackedMsg(h));
      if (h.days.length > 1) Object.assign(patch, { rtMulti: true, rtDays: h.days });
      else if (st.rtMulti) patch.rtDays = h.days;
      this.setState(patch);
    }

    // ---- The map: no sample pin, office or drawn mark on a real place ----
    pgMapCfg() {
      const c = super.pgMapCfg();
      return Object.assign({}, c, { pins: [], leads: false, buildings: false, index: false, hail: false, wind: false, office: false, marks: [], pinSel: "" });
    }
    kitMapZoom(z, x, y) {
      if (this._rt && (this.state || {}).rtMode === "ready") {
        this._rt.easeToBand(Math.max(0, Math.min(2, z || 0)));
        return;
      }
      return super.kitMapZoom(z, x, y);
    }
    kitMapPick(cx, cy) {
      if (!this._rt || (this.state || {}).rtMode !== "ready") return;
      const r = RT.packs.hosts.mapHost.getBoundingClientRect(), px = { x: cx - r.left, y: cy - r.top };
      const zoom = this._rt.zoom(), at = this._rt.unproject(px);
      this.rtTap({ at, px, band: bandOf(zoom), hit: this._rt.pickAt(px) });
    }

    // ---- Page actions ----
    pgSelect(id, e, fly) {
      const r = super.pgSelect(id, e, false);
      // A property picked from the list flies the live map to its pin (part G), with no zoom out.
      const pin = fly ? this.rtPinJobs().find((p) => p.id === id) : null;
      if (pin && this._rt && (this.state || {}).rtMode === "ready") this._rt.easeTo(pin.at, Math.max(15, this._rt.zoom()));
      return r;
    }
    /** Part G: an Interested door stays a door status, never an Opportunity Lead (the pinned toast's last words go). */
    shToast(msg, ...rest) {
      return super.shToast(typeof msg === "string" ? msg.replace(/ recorded\. Added to Opportunity Leads\.$/, " recorded.") : msg, ...rest);
    }
    /**
     * A lead filed from an opportunity (rtOppFile): the pinned sheet keeps the building as `prefill.building || null`,
     * which drops building 0 (code review 9), so the draft writes the opportunity's building onto the record when the
     * sheet lost it; then the pinned hook, after the draft forgets which opportunity it was.
     */
    pgLeadFiled(id, rec) {
      const o = this._rtFiling;
      this._rtFiling = null;
      if (o && rec && typeof rec === "object" && !Number.isInteger(rec.building)) {
        story("lead." + id, Object.assign({}, rec, { building: o.building }));
        this.setState({ shStory: story() });
      }
      return super.pgLeadFiled(id, rec);
    }
    /**
     * The saved properties of the pinned list and panel, with "Location is a draft" where the pack's pin is at an
     * approximate place (UX review 3: one word for one fact across the list, the card, the panel and the key), and
     * never for an exact pin from the geocoder's address match.
     */
    pgProps() {
      const list = super.pgProps(), P = RT.packs && RT.packs.jobs;
      if (!P) return list;
      const by = new Map(P.jobs.map((j) => [j.id, j]));
      return list.map((x) => (by.has(x.id) ? Object.assign({}, x, { draft: !!by.get(x.id).approximate }) : x));
    }

    // ---- Job pins and storm opportunity leads (Carson, 2026-11-29, decision register part G) ----
    /**
     * The jobs on the map: each packed job at its place, with the step the board holds now (kitStepNow: a moved step,
     * Lost & Dead once retired), and each lead filed in this walk from an opportunity, on its building. Approximate
     * spots keep their flag.
     */
    rtPinJobs() {
      const P = RT.packs, I = this._rtIndex, out = [], seen = new Set();
      const st = this.state || {};
      for (const j of (P && P.jobs && P.jobs.jobs) || []) {
        seen.add(j.id);
        // The step the board holds (kitStepNow, adversarial check M1); the retire reason only says what the house is.
        const at = pinStepOf({ moved: (st.kitStepOf || {})[j.id], retired: (st.kitRetired || {})[j.id], now: this.kitStepNow(j.id), base: j.step });
        out.push({ id: j.id, at: j.at, step: at.step, role: at.role, approximate: j.approximate, building: j.building, how: j.how, note: j.note, snapM: j.snapM, filed: false });
      }
      const f = story() || {};
      for (const k of Object.keys(f)) {
        const m = /^lead\.(P-\d+)$/.exec(k), r = f[k];
        if (!m || seen.has(m[1]) || !r || typeof r !== "object" || !I || !Number.isInteger(r.building) || r.building < 0 || r.building >= I.count) continue;
        out.push({ id: m[1], at: [I.positions[2 * r.building], I.positions[2 * r.building + 1]], step: this.kitStepNow(m[1]) || "leads", role: stepRole(this.kitStepNow(m[1]) || "leads"), approximate: false, building: r.building, how: "opportunity", note: null, snapM: null, filed: true });
      }
      return out;
    }
    /** A job's address in words: its street line, or the pinned place words when it has none. */
    rtJobAddr(id) {
      const j = this.kitJobOf(id) || {};
      return j.addr || (j.where ? String(j.where).charAt(0).toUpperCase() + String(j.where).slice(1) : "No address yet");
    }
    /**
     * The jobs on each building, open and closed (a past customer), from exact pins only: an approximate spot is not the
     * job's house, so it never leaves a building out or marks it a past customer.
     */
    rtJobsAt() {
      const m = new Map();
      for (const p of this.rtPinJobs()) {
        if (p.approximate || p.building === null || p.building === undefined) continue;
        // A past customer's house (paid, followed up, or retired as Completed) is marked; a lost lead's house is neither
        // an open job nor a past customer's (code review 4): it makes an ordinary row.
        const role = placeRole(p);
        if (role === "none") continue;
        const e = m.get(p.building) || { open: [], past: [] };
        (role === "past" ? e.past : e.open).push(p.id);
        m.set(p.building, e);
      }
      return m;
    }
    /**
     * One packed day's storm opportunity leads (app/map/opportunities.ts, Carson's rule of 2026-11-29), kept while the
     * jobs on the buildings stay the same: computing again gives the same rows. Null before the index has loaded.
     */
    rtOpps(p) {
      if (!p || !this._rtIndex) return null;
      const at = this.rtJobsAt();
      const key = [...at].map(([b, e]) => b + ":" + e.open.join("+") + "/" + e.past.join("+")).join(",");
      const C = this._rtOppC || (this._rtOppC = new Map());
      let r = C.get(p.day.date);
      if (!r || r.key !== key) {
        // No door result is recorded for real buildings in this draft, so none is Do not knock here.
        r = { key, d: stormOpportunities({ day: p.day.date, index: this._rtIndex, reports: p.reports, radar: p.radar, openJobs: (b) => at.get(b)?.open, pastJobs: (b) => at.get(b)?.past, doNotKnock: () => false }) };
        C.set(p.day.date, r);
      }
      return r.d;
    }
    /** The job pins for the engine: the step badge, the P-number digits, the spoken name, the approximate ring. */
    rtPinsView(st) {
      const card = st.rtCard && st.rtCard.kind === "job" ? st.rtCard.id : null, me = person(st.shWho);
      // The General contractor sees the pins of the jobs he works on only (UX review 15; until A14 says otherwise).
      const mine = me && me.role === "gc" ? (id) => { const j = this.kitJobOf(id) || {}; return j.crew === me.id || j.accountable === me.id; } : () => true;
      return this.rtPinJobs()
        .filter((p) => mine(p.id))
        .map((p) => ({ id: p.id, at: p.at, step: p.step || null, digits: p.id.slice(2), approximate: !!p.approximate, selected: card === p.id || st.pgSel === p.id, title: p.id + " · " + stepName(p.step) + (p.approximate ? " · approximate place" : ""), label: jobPinLabel({ id: p.id, step: p.step, address: this.rtJobAddr(p.id), approximate: !!p.approximate, action: card === p.id ? "Its card is open" : undefined }) }));
    }
    /** Whether storm opportunity leads are drawn and listed for this viewer: on in Layers, never for the General contractor. */
    rtOppOn(st0) {
      const st = st0 || this.state || {}, me = person(st.shWho);
      return (st.pgLay || {}).opp !== false && !(me && me.role === "gc");
    }
    /** A pin pressed: the job's card in the map box (one sheet at a time on the phone). */
    rtOpenPin(id) {
      const pin = this.rtPinJobs().find((p) => p.id === id);
      if (!pin) return;
      // The person picked a place: a late location answer leaves the map here (code audit, 2026-12-07).
      this._rtMoved = true;
      this.setState(Object.assign({ rtCard: { kind: "job", id }, rtCur: null }, (this.state || {}).rtPhone ? { rtPanel: null } : {}));
      this.rtRoom(true);
      this.kitMapSet({ msg: "" });
      this.rtPanLater(pin.at);
      // Focus moves into the card it opened (code review 8), so a keyboard or screen-reader user lands on it.
      this.pgFocusLater(".rt-jcard .rt-cardh h3");
    }
    /** "Show on the map" in the opportunity list: the map goes to the building and opens its card. */
    rtOppShow(b, at) {
      if (!this._rt || (this.state || {}).rtMode !== "ready") return;
      // The map in view first (the phone), then the building, and only once the map has arrived is it moved clear of
      // the card (UX review 12: the card covered it); its badge is ringed (the engine's open building).
      if ((this.state || {}).rtPhone) this.rtShowMap();
      this._rt.easeTo(at, Math.max(16, this._rt.zoom()));
      this.rtOpenCard(b, at, { from: "opp", panAfterMs: 360 });
    }
    /** "Show on the map" for a group or a day's leads: the map fits their bounds, clear of the rail (UX review 5, 8). */
    rtOppFit(box) {
      if (!this._rt || (this.state || {}).rtMode !== "ready" || !box) return;
      if ((this.state || {}).rtPhone) this.rtShowMap();
      // On the filled page the map's own padding already keeps the fit right of the rail and above the bottom row; the
      // fit's own padding adds Layers' foot at the top and the open key card at the right (fitExtra; UX review 3).
      if (this.rtFillOn()) {
        const m = this._rt.map?.(), pad = (m && typeof m.getPadding === "function" && m.getPadding()) || { top: 0, right: 0, bottom: 0, left: 0 };
        const hr = RT.packs.hosts.mapHost.getBoundingClientRect();
        const q = (sel) => {
          const e = typeof document !== "undefined" && document.querySelector ? document.querySelector(sel) : null;
          return e && e.getBoundingClientRect ? e.getBoundingClientRect() : null;
        };
        const layers = q('#kit-map > .kit-mtools > .kit-mseg[data-rt="layers"]'), keyb = (this.state || {}).rtKeyOpen ? q(".rt-keyb") : null;
        const padding = fitExtra({ pad, mapW: hr.width, layersBottom: layers ? layers.bottom - hr.top : TOP + 44, keyLeft: keyb && keyb.width > 0 ? keyb.left - hr.left : null });
        return this._rt.fitTo(box, { padding, maxZoom: 16 });
      }
      const left = (this.state || {}).rtPhone ? 24 : 72;
      this._rt.fitTo(box, { padding: { top: 56, right: 32, bottom: 40, left }, maxZoom: 16 });
    }
    /**
     * "File as a lead" (part G): the pinned New lead sheet, with the source Storm opportunity, the storm day (W10) and the
     * building; a person types the rest. Filed, the house carries a Leads pin and leaves the opportunity list.
     */
    rtOppFile(o, e) {
      const st = this.state || {};
      if (may(st.shWho, "leads") !== "do") return;
      this._rtFiling = { key: o.key, building: o.building };
      const t = (e && e.currentTarget) || this.kitMapEl();
      this.kitOpen("P-15", t, {}, { kitLeadPrefill: { pin: true, pinText: "Storm opportunity, " + coordWords(o.at).replace(/^Building/, "building") + ". Address not known yet: add it to the lead once you know it", building: o.building, source: STORM_SOURCE, stormDay: dayLabel(o.day), pinFt: 0, opp: o.key } });
    }
    pgShowMe() {
      const st = this.state || {};
      if (st.rtMode === "failed") return;
      if (st.rtMode !== "ready" || !this._rt) {
        this._rtMeWanted = true;
        return;
      }
      const geo = typeof navigator !== "undefined" ? navigator.geolocation : null;
      if (!geo) {
        this.setState({ pgMe: false, pgMeAsked: false, pgMeOff: true });
        return;
      }
      geo.getCurrentPosition(
        (p) => {
          // Kept in the mark only: never in state, the walk's story or storage, and never sent.
          const at = [p.coords.longitude, p.coords.latitude];
          this._rt?.showMe(at);
          this._rt?.easeTo(at, Math.max(OPEN_ZOOM, this._rt.zoom()));
          this.setState({ pgMe: true, pgMeAsked: true, pgMeOff: false });
        },
        () => this.setState({ pgMe: false, pgMeAsked: false, pgMeOff: true }),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
      );
    }
    pgStartPin(e) {
      const st = this.state || {};
      if (st.rtMode !== "failed") return super.pgStartPin(e);
      // The map could not start: the New lead sheet opens without a pin (T13), as the pinned unavailable branch does.
      if (may(st.shWho, "leads") !== "do") return;
      if (st.shPop) this.shClose(true);
      this.kitOpen("P-15", (e && e.currentTarget) || this.shEl("pg-newlead"), {}, { kitLeadPrefill: { stormDay: "" } });
    }
    pgPinTap(e) {
      const st = this.state || {};
      if (st.rtMode === "failed") return;
      // The index holds points, not outlines, so the distance to the building is unknown (R1); no position is kept.
      const day = this.pgDayOn(), t = this.shEl("pg-newlead") || this.kitMapEl();
      this.setState({ pgPin: false }, () => this.kitOpen("P-15", t, {}, { kitLeadPrefill: { pin: true, pinText: "Pin you placed", pinFt: null, stormDay: day ? day.label : "" } }));
    }
    pgReset() {
      super.pgReset();
      // One storm day again, the default (decision 8 (a)); the calendar closed and the filter by storm off.
      this.setState({ rtCard: null, rtCur: null, rtMulti: false, rtDays: [], rtCal: null, rtCalMsg: "", rtNear: false });
      if (this._rtOpen) this._rt?.easeTo(this._rtOpen.center, this._rtOpen.zoom);
    }

    // ---- Lifecycle ----
    renderVals() {
      return patchBag(this, super.renderVals());
    }
    componentDidMount() {
      super.componentDidMount();
      this.rtAttach();
      this.rtLayout();
      // The filled page: crossing 1200 px opens or folds the list while the viewer has made no choice of their own.
      this._rtWideOff = onMedia("(min-width: " + LIST_OPEN_MIN_WIDTH + "px)", (e) => {
        const wide = !!(e && e.matches);
        if (wide !== !!(this.state || {}).rtWide) this.setState({ rtWide: wide });
      });
      this._rtRoomyOff = onMedia(FILL_QUERY, (e) => {
        const roomy = !!(e && e.matches);
        if (roomy !== !!(this.state || {}).rtRoomy) this.setState({ rtRoomy: roomy });
      });
      this._rtKey = (e) => this.rtKey(e);
      try {
        document.addEventListener("keydown", this._rtKey, true);
      } catch {
        // no document
      }
      // The controls' rectangles move with the window (the cluster wraps): the engine keeps the map clear of them; an
      // open calendar is placed again under "Pick a date…".
      this._rtResize = () => {
        this.rtLayout();
        this.rtSync();
        if ((this.state || {}).rtCal) this.setState({ rtCalAt: Date.now() });
      };
      // A new address while the page is open is read by the pinned listener, wrapped in pgMount (S2).
      try {
        window.addEventListener("resize", this._rtResize);
      } catch {
        // no window
      }
      // MT5: crossing 600 px closes the tool grid; a press on the map closes it too, and still reaches the map.
      this._rtPhoneCh = (e) => {
        const phone = !!(e && e.matches);
        if (phone !== !!(this.state || {}).rtPhone || (this.state || {}).rtGrid) this.setState({ rtPhone: phone, rtGrid: toolGrid(!!(this.state || {}).rtGrid, "phone") });
      };
      this._rtPhoneOff = onMedia(PHONE, this._rtPhoneCh);
      // The primary pointer can change (a 2-in-1 folded, DevTools' touch emulation): the engine's sizes, its finger's
      // reach and the words follow the same query as the stylesheet's (rtCoarseSet).
      this._rtCoarseCh = (e) => this.rtCoarseSet(!!(e && e.matches));
      this._rtCoarseOff = onMedia("(pointer: coarse)", this._rtCoarseCh);
      // A finger's tap on the map can grow the chip under it before the phone sends the tap's own mouse events; those
      // never press the chip (isGhostOfMapTap). Only a tap counts (isMapTap): a pan that lifts over the chip makes no
      // mouse events, so a real tap there just after it is kept; and a finger that presses the chip itself is real.
      const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
      const touch = (e) => !!e.pointerType && e.pointerType !== "mouse";
      this._rtUp = null;
      this._rtPress = null;
      this._rtDown = (e) => {
        this.rtGridClose("map");
        this._rtPress = touch(e) ? { at: clock(), x: e.clientX, y: e.clientY } : null;
      };
      this._rtLift = (e) => {
        const up = { at: clock(), x: e.clientX, y: e.clientY };
        this._rtUp = touch(e) && isMapTap(this._rtPress, up) ? up : null;
        this._rtPress = null;
      };
      this._rtUiPress = (e) => {
        if (touch(e)) this._rtUp = null;
      };
      this._rtGhost = (e) => {
        if (!isGhostOfMapTap(this._rtUp, { at: clock(), x: e.clientX, y: e.clientY })) return;
        e.preventDefault();
        e.stopPropagation();
      };
      RT.packs?.hosts?.mapHost?.addEventListener?.("pointerdown", this._rtDown, true);
      RT.packs?.hosts?.mapHost?.addEventListener?.("pointerup", this._rtLift, true);
      RT.packs?.hosts?.uiHost?.addEventListener?.("pointerdown", this._rtUiPress, true);
      for (const t of ["mousedown", "mouseup", "click"]) RT.packs?.hosts?.uiHost?.addEventListener?.(t, this._rtGhost, true);
      // The phone's stack changes size as the chip, sheet and card change: the chip's height and the keep-clear
      // rectangles follow (rtUiMeasure).
      if (typeof ResizeObserver !== "undefined") {
        this._rtUiSeen = new Set();
        this._rtUiRO = new ResizeObserver(() => {
          this.rtUiMeasure();
          this.rtSync();
        });
      }
      this.rtStart();
      this.rtHashWrite();
    }
    componentDidUpdate(...args) {
      super.componentDidUpdate(...args);
      this.rtAttach();
      this.rtLayout();
      this.rtHashWrite();
      this.rtUiMeasure();
      this.rtSync();
      // Pin mode hides the phone's tools (draft/live-maps.css), and closes the grid; the focus is not left on them.
      const st = this.state || {};
      if (st.pgPin && !this._rtWasPin) this.rtPinFocus();
      this._rtWasPin = !!st.pgPin;
      if (st.pgPin && st.rtGrid) this.setState({ rtGrid: toolGrid(true, "pin") });
      this.rtRoom();
    }
    componentWillUnmount() {
      this._rtGone = true;
      try {
        document.removeEventListener("keydown", this._rtKey, true);
        window.removeEventListener("resize", this._rtResize);
        RT.packs?.hosts?.calHost?.remove?.();
      } catch {
        // no document
      }
      this._rtPhoneOff?.();
      this._rtCoarseOff?.();
      this._rtWideOff?.();
      this._rtRoomyOff?.();
      this.rtLayoutOff();
      RT.packs?.hosts?.mapHost?.removeEventListener?.("pointerdown", this._rtDown, true);
      RT.packs?.hosts?.mapHost?.removeEventListener?.("pointerup", this._rtLift, true);
      RT.packs?.hosts?.uiHost?.removeEventListener?.("pointerdown", this._rtUiPress, true);
      for (const t of ["mousedown", "mouseup", "click"]) RT.packs?.hosts?.uiHost?.removeEventListener?.(t, this._rtGhost, true);
      this._rtBox?.removeEventListener?.("scroll", this._rtBoxScroll);
      this._rtRailEl?.removeEventListener?.("scroll", this._rtRailScroll);
      this._rtUiRO?.disconnect();
      this._rtAhRO?.disconnect();
      this._rt?.destroy();
      this._rt = null;
      super.componentWillUnmount();
    }

    // ---- The map element inside #kit-map (mount design §1) ----
    // DOM order is the focus order: the pinned cluster first, then the rail and its panels (uiHost), then the map's
    // report marks and its Full credits link (mapHost). Painting follows the z-index, not this order.
    rtAttach() {
      const box = this.kitMapEl(), hosts = RT.packs && RT.packs.hosts;
      if (!box || !hosts) return;
      const { mapHost, uiHost } = hosts;
      // The box clips its content and is never scrolled: a focus or a scroll-into-view on a control near its edge would
      // otherwise slide the whole map, its cluster included, sideways (MT5's check, a phone turned sideways).
      if (this._rtBox !== box) {
        this._rtBox?.removeEventListener?.("scroll", this._rtBoxScroll);
        this._rtBoxScroll = () => {
          if (box.scrollTop || box.scrollLeft) {
            box.scrollTop = 0;
            box.scrollLeft = 0;
          }
        };
        box.addEventListener?.("scroll", this._rtBoxScroll);
        this._rtBox = box;
      }
      const tools = [...box.children].find((c) => c.classList && c.classList.contains("kit-mtools")) || null;
      if (tools && this.rtFillOn()) {
        // The filled page (part G): the rail and its panels first, then the cluster's groups, then the pins and Full
        // credits, so the focus runs rail, Layers, Street, Aerial photo, Locate me, zoom, pins (judge.md).
        if (uiHost.parentNode !== box || uiHost.nextSibling !== tools) box.insertBefore(uiHost, tools);
        if (mapHost.parentNode !== box || mapHost.previousSibling !== tools) {
          box.insertBefore(mapHost, tools.nextSibling);
          this._rt?.resize();
        }
      } else {
        if (uiHost.parentNode !== box || (tools ? uiHost.previousSibling !== tools : uiHost !== box.firstChild)) box.insertBefore(uiHost, tools ? tools.nextSibling : box.firstChild);
        if (mapHost.parentNode !== box || mapHost.previousSibling !== uiHost) {
          box.insertBefore(mapHost, uiHost.nextSibling);
          this._rt?.resize();
        }
      }
      this.rtAttachFill(box, tools);
      // K8's summary is built in English parts that have no Spanish rows yet: the shell's Spanish pass leaves it whole,
      // in English, rather than half translated.
      const sum = box.previousElementSibling;
      if (sum && sum.classList && sum.classList.contains("sv-vh") && !sum.hasAttribute("data-sh-nw")) {
        sum.setAttribute("data-sh-nw", "");
        sum.setAttribute("lang", "en");
      }
      this.rtAttachStorms();
      this.rtKeyBadges();
      const g = this.kitMapGeo(this.state || {}), top = (g.T || 0) + "px";
      if (mapHost.style.top !== top) mapHost.style.top = top;
      uiHost.style.setProperty("--rt-top", top);
      uiHost.style.setProperty("--rt-rail-top", ((g.tools && g.tools[3]) || 40) + 8 + "px");
    }

    // ---- The filled page (Carson, 2026-11-29, decision register part G; the judged layout A of 2026-11-30, Proposed) ----
    // Above the phone layout the live map covers everything right of the navigation column, top to bottom of the window,
    // and every Maps control floats over it (app/map/fill-layout.ts holds the rules, draft/live-maps.css the looks).

    /** The viewer's browser store, or null where it cannot be read (a private window, blocked site data, unit tests). */
    rtStore() {
      try {
        return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
      } catch {
        return null;
      }
    }
    /**
     * Whether the page is filled: the live map on (or loading), in a window FILL_QUERY takes (900 px wide, 560 tall; so above the
     * phone layout, MT5, too), out of the pinned full screen.
     */
    rtFillOn(st = this.state || {}) {
      return !!(RT.packs && RT.packs.hosts) && st.rtMode !== "failed" && !!st.rtRoomy && !st.rtPhone && !st.pgFull;
    }
    /** The list open: the viewer's choice, else open at 1200 px and wider (judge's graft from layout B). */
    rtListOpen(st = this.state || {}) {
      return listOpen(st.rtList, st.rtWide ? LIST_OPEN_MIN_WIDTH : 0);
    }
    /** Keeps the viewer's choices in this browser only; the page renders the same without them. */
    rtPrefsKeep(patch) {
      const st = Object.assign({}, this.state || {}, patch);
      writeLayoutPrefs(this.rtStore(), { list: typeof st.rtList === "boolean" ? st.rtList : null, key: !!st.rtKeyOpen });
    }
    /** The handle: folds the list to the pill, or opens it again. The focus stays on the handle. */
    rtListTog() {
      const open = !this.rtListOpen();
      this.setState({ rtList: open });
      this.rtPrefsKeep({ rtList: open });
    }
    /** The pill's Properties | Storms: opens the list on that tab, with the focus on the tab (the switch goes). */
    rtListShow(tab) {
      const t = tab === "storms" ? "storms" : "props";
      this.setState({ rtList: true, pgTab: t, pgMsg: "" });
      this.rtPrefsKeep({ rtList: true });
      this.pgFocusLater("#pg-tab-" + t);
    }
    /** Map key: opens or folds the key card (the status lines always show). */
    rtKeyTog(open = !(this.state || {}).rtKeyOpen) {
      this.setState({ rtKeyOpen: !!open });
      this.rtPrefsKeep({ rtKeyOpen: !!open });
    }
    /** After the next frame (at once with no frames: unit tests). */
    rtLater(fn) {
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => !this._rtGone && fn());
      else fn();
    }
    /**
     * The filled page's own parts in the board's DOM, after each render: the cluster's groups named by what they hold
     * (data-rt) and put in the page's focus order (Layers, Street | Aerial photo, Locate me, zoom; the pinned order again
     * on the phone, whose band reads left to right in it); the pill's switch after the title and the handle last in the
     * title band; the Map key button just before the status line; and the ids the handle and Map key control.
     */
    rtAttachFill(box, tools) {
      const hosts = RT.packs && RT.packs.hosts;
      if (!hosts || !hosts.handleHost || typeof document === "undefined" || !document.querySelector) return;
      const fill = this.rtFillOn();
      if (tools && tools.children) {
        const segs = [...tools.children];
        // By structure and pinned place, never by words: the shell's Spanish pass rewrites them (code review 1). A group
        // keeps the name it was given (segKinds), as the reorder below moves it from its pinned place.
        const shapes = segs.map((g) => {
          const b = g.querySelector ? g.querySelector("button") : null;
          return { group: g.getAttribute("role") === "group", labelled: !!b && b.getAttribute("aria-label") !== null, popup: b ? b.getAttribute("aria-haspopup") : null, button: !!b };
        });
        const kinds = segKinds(shapes, segs.map((g) => g.getAttribute("data-rt")));
        segs.forEach((g, i) => {
          if (g.getAttribute("data-rt") !== kinds[i]) g.setAttribute("data-rt", kinds[i]);
        });
        const want = segOrder(segs, (g) => g.getAttribute("data-rt"), fill);
        if (want.some((g, i) => g !== segs[i])) for (const g of want) tools.appendChild(g);
      }
      const head = document.querySelector(".sv-main > .pg-head") || document.querySelector(".pg-head");
      if (head) {
        const title = head.querySelector(":scope > .pg-title");
        if (title && (hosts.switchHost.parentNode !== head || hosts.switchHost.previousSibling !== title)) head.insertBefore(hosts.switchHost, title.nextSibling);
        if (head.lastChild !== hosts.handleHost) head.appendChild(hosts.handleHost);
        const date = head.querySelector(".pg-date");
        if (date && date.getAttribute("title") !== (date.textContent || "")) date.setAttribute("title", date.textContent || "");
      }
      const left = document.querySelector(".pg-maps > .pg-left");
      if (left && left.id !== "rt-list") left.id = "rt-list";
      const stat = box.parentNode && box.parentNode.querySelector ? box.parentNode.querySelector(":scope > .kit-mstat") : null;
      if (stat && (hosts.keyHost.parentNode !== stat.parentNode || hosts.keyHost.nextSibling !== stat)) stat.parentNode.insertBefore(hosts.keyHost, stat);
      for (const [q, id] of KEY_IDS) {
        const e = document.querySelector(q);
        if (e && e.id !== id) e.id = id;
      }
    }
    /**
     * The filled page's layout pass (after each render, on a resize and as a watched part changes size): sets html.pg-fill
     * (with pg-fold while the list is folded, pg-drawer while a property drawer stands in its place, and pg-keyon while
     * the key card is open) only while the page is filled, and
     * the variables draft/live-maps.css reads, from fillLayout and rightSide with the measured parts; then the map's
     * padding. Off (the phone, the pinned full screen, the map failed, unmounted), the classes and variables go. Returns
     * whether anything changed, so the keep-clear rectangles can follow (rtSync).
     */
    rtLayout() {
      if (typeof document === "undefined" || !document.documentElement || typeof window === "undefined") return false;
      const H = document.documentElement, st = this.state || {}, fill = this.rtFillOn(st) && !this._rtGone;
      const shownEl = (q) => {
        const e = document.querySelector(q);
        return e && e.getClientRects().length ? e : null;
      };
      // A property drawer stands in the list's place (adversarial A2: at the right it left the right-hand controls no
      // room below about 1300 px): the layout is the open list's while it shows, the band and the list hidden under it.
      const drawerOn = fill && !!shownEl(".kit-drawer");
      const was = H.classList.contains("pg-fill"), open = this.rtListOpen(st) || drawerOn;
      // The list folding itself (the window narrowing under 1200 px) with the focus inside it: the focus goes to the
      // handle, not to nowhere (adversarial A3).
      const list = fill && !open ? document.querySelector(".pg-maps > .pg-left") : null;
      const focusOut = !!list && typeof list.contains === "function" && !!document.activeElement && list.contains(document.activeElement);
      let changed = false;
      const cls = (c, on) => {
        if (H.classList.contains(c) === on) return;
        H.classList.toggle(c, on);
        changed = true;
      };
      cls("pg-fill", fill);
      cls("pg-fold", fill && !open);
      cls("pg-drawer", drawerOn);
      cls("pg-keyon", fill && !!st.rtKeyOpen);
      if (focusOut) document.getElementById?.("rt-lhandle-b")?.focus?.({ preventScroll: true });
      // The navigation column scrolls on its own where its cards are taller than the window (the page does not scroll;
      // code review 7). Its children's own heights, so the class does not change what it measures.
      const sideEl = fill ? document.querySelector(".sv-sidecol") : null;
      let sideTall = false;
      if (sideEl && sideEl.children) {
        const kids = [...sideEl.children].filter((c) => (c.offsetHeight || 0) > 0);
        const need = kids.reduce((t, c) => t + c.offsetHeight, 0) + 10 * Math.max(0, kids.length - 1);
        sideTall = need > window.innerHeight - sideEl.getBoundingClientRect().top - 12;
      }
      cls("pg-sidescroll", sideTall);
      if (!fill) {
        if (was) {
          for (const k of FILL_VARS) H.style.removeProperty(k);
          this.rtPad(null);
          this.rtLater(() => this._rt?.resize?.());
        }
        return changed;
      }
      if (!was) this.rtLater(() => this._rt?.resize?.());
      const set = (k, v) => {
        if (H.style.getPropertyValue(k) === v) return;
        H.style.setProperty(k, v);
        changed = true;
      };
      const box = (q) => {
        const e = document.querySelector(q);
        return e && e.getClientRects().length ? e.getBoundingClientRect() : null;
      };
      const vw = H.clientWidth || window.innerWidth, vh = window.innerHeight;
      const side = box(".sv-sidecol");
      const ctl = RT.packs.hosts.mapHost.querySelector?.(".maplibregl-ctrl-bottom-right");
      const cr = ctl && ctl.getClientRects().length ? ctl.getBoundingClientRect() : null;
      const head = document.querySelector(".sv-main > .pg-head");
      const zoom = box('#kit-map > .kit-mtools > .kit-mseg[data-rt="zoom"]'), layers = box('#kit-map > .kit-mtools > .kit-mseg[data-rt="layers"]');
      // The view-as bar floats at the top while an Owner views as someone else: every floating part starts under it.
      const vab = box(".sh-vab");
      const railT = box(".rt-ui > .rt-rail .rt-tools"), cap = box(".rt-ui > .rt-cap");
      const g = fillLayout({
        vw, vh, navRight: side && side.width > 0 ? side.right : 0, open, creditsH: cr ? Math.ceil(cr.height) : 36, bandH: head && head.offsetHeight ? head.offsetHeight : undefined,
        zoomH: zoom ? Math.ceil(zoom.height) : undefined, drawerW: 0, railW: railT && railT.width > 0 ? Math.ceil(railT.width) : undefined, capH: cap ? Math.ceil(cap.height) : 0,
        top: vab && vab.height > 0 ? Math.ceil(vab.bottom) + 8 : TOP,
      });
      set("--rt-top", g.band.top + "px");
      set("--rt-sidet", Math.round(side ? side.top : 73) + "px");
      set("--rt-L", g.left + "px");
      set("--rt-pw", g.pw + "px");
      set("--rt-off", g.off + "px");
      set("--rt-railtop", g.railTop + "px");
      set("--rt-fah", g.creditsH + "px");
      set("--rt-kw", g.keyW + "px");
      // The key card's right edge and foot (the bottom row, or stacked above Locate me), and the aerial caption's right.
      set("--rt-keyr", vw - g.key.right + "px");
      set("--rt-keypb", vh - g.key.bottom + "px");
      set("--rt-capr", g.capRight + "px");
      set("--rt-rx", g.rightX + "px");
      set("--rt-zh", (zoom ? Math.ceil(zoom.height) : 86) + "px");
      set("--rt-bandh", (head && head.offsetHeight ? head.offsetHeight : 52) + "px");
      const layb = layers ? Math.ceil(layers.bottom) : g.layers.bottom;
      set("--rt-layb", layb + "px");
      // The credit lines keep the window's right edge (a property drawer stands at the left now), and the pin bar (New
      // lead) is centred between the rail, or the folded pill, and Layers.
      set("--rt-crx", "0px");
      const hr = head ? head.getBoundingClientRect() : null;
      set("--rt-pinl", Math.round(open || !hr ? g.off + 52 : Math.max(g.off + 52, hr.right - g.left + 12)) + "px");
      // The key card's highest top: Layers' foot, or the folded pill's where the pill reaches over it (code review 4).
      const floor = keyFloor({ layersBottom: layb, keyLeft: g.key.left, pill: !open && hr && hr.width > 0 ? hr : null });
      // The right-hand side: the card stops above the key card but keeps 45% of the map's height; the open key card then
      // starts under it and its key scrolls (rightSide). The key card's whole height counts its parts unscrolled.
      let keyNatural = 0;
      for (const e of document.querySelectorAll(KEY_PARTS)) {
        if (!e.getClientRects().length) continue;
        const cs = getComputedStyle(e);
        if (cs.display === "none") continue;
        keyNatural += /auto|scroll/.test(cs.overflowY) ? e.scrollHeight + (e.offsetHeight - e.clientHeight) : e.offsetHeight;
      }
      const right = RT.packs.hosts.uiHost.querySelector?.(":scope > .rt-right");
      const cardH = right && right.getClientRects().length ? right.scrollHeight : 0;
      const rs = rightSide({ mapH: vh, creditsH: g.creditsH, keyNatural, cardH, floor, keyBottom: g.key.bottom });
      set("--rt-cardmax", rs.cardMax + "px");
      set("--rt-keytop", rs.keyTop + "px");
      this.rtPad(g);
      this.rtLayoutWatch(ctl);
      return changed;
    }
    /**
     * The map's padding on the filled page (fillPadding): its centre and its fits land in the open part, right of the
     * rail and above the bottom row. The first time, the view's centre moves into the open part (the start view); after
     * that the map stays where it is on the screen as the padding changes (the list folded or opened, a resize), and
     * off the filled page the padding goes the same way.
     */
    rtPad(g) {
      const m = this._rt && (this.state || {}).rtMode === "ready" ? this._rt.map?.() : null;
      if (!m || typeof m.getPadding !== "function") return;
      const host = RT.packs.hosts.mapHost, hr = host.getBoundingClientRect();
      // The map element has just changed size (the page filled or unfilled, the list folded at 1200 px): MapLibre's
      // transform still has the old size until it resizes, and a place read from it lands far off (code review 2).
      const cv = typeof m.getCanvas === "function" ? m.getCanvas() : null;
      if (cv && typeof m.resize === "function" && (Math.abs((cv.clientWidth || 0) - hr.width) > 1 || Math.abs((cv.clientHeight || 0) - hr.height) > 1)) m.resize();
      let pad = { top: 0, right: 0, bottom: 0, left: 0 };
      if (g) {
        const rail = RT.packs.hosts.uiHost.querySelector?.(":scope > .rt-rail .rt-tools");
        const rr = rail && rail.getClientRects().length ? rail.getBoundingClientRect() : null;
        pad = fillPadding({ railRight: rr ? rr.right - hr.left : g.off + 36, creditsH: g.creditsH, rightX: g.rightX });
      }
      const cur = m.getPadding();
      if (cur && cur.top === pad.top && cur.right === pad.right && cur.bottom === pad.bottom && cur.left === pad.left) return;
      if (!this._rtPadded && g) {
        this._rtPadded = true;
        m.setPadding(pad);
        return;
      }
      const c = paddedCentre(hr.width, hr.height, pad);
      const at = m.unproject([c.x, c.y]);
      this.rtOwn(() => m.jumpTo({ center: at, padding: pad }));
    }
    /** Watches the parts the layout reads (rtLayout): each change of size runs the pass again, a frame later. */
    rtLayoutWatch(ctl) {
      if (typeof ResizeObserver === "undefined" || typeof document === "undefined") return;
      if (!this._rtFillRO) {
        this._rtFillSeen = new Set();
        this._rtFillRO = new ResizeObserver(() => {
          if (this._rtFillRaf) return;
          this._rtFillRaf = true;
          this.rtLater(() => {
            this._rtFillRaf = false;
            if (this.rtLayout()) this.rtSync();
          });
        });
      }
      const now = new Set([ctl, ...document.querySelectorAll(WATCHED)].filter(Boolean));
      const ui = RT.packs.hosts.uiHost.querySelector?.(":scope > .rt-right");
      if (ui) now.add(ui);
      for (const e of this._rtFillSeen) if (!now.has(e)) {
        this._rtFillRO.unobserve(e);
        this._rtFillSeen.delete(e);
      }
      for (const e of now) if (!this._rtFillSeen.has(e)) {
        this._rtFillRO.observe(e);
        this._rtFillSeen.add(e);
      }
    }
    /** The board goes: its classes and variables go with it, so no other page is filled. */
    rtLayoutOff() {
      this._rtFillRO?.disconnect();
      this._rtFillRO = null;
      if (typeof document === "undefined" || !document.documentElement) return;
      const H = document.documentElement;
      H.classList.remove("pg-fill", "pg-fold", "pg-drawer", "pg-keyon", "pg-sidescroll");
      for (const k of FILL_VARS) H.style.removeProperty(k);
    }

    /**
     * The Map key's pin and opportunity swatches (part G): each swatch gets the pinned badge it names, an <svg><use> of
     * the shell's rts-<step> symbol (the Opportunity Leads one with its S), and keeps it in step as the key changes.
     */
    rtKeyBadges() {
      if (typeof document === "undefined") return;
      for (const el of document.querySelectorAll(".pg-maps .kit-mleg .rt-stepk, .pg-maps .kit-mleg .rt-oppk")) {
        const m = /\brt-stepk-([a-z-]+)\b/.exec(el.className), opp = el.classList.contains("rt-oppk");
        const ring = el.classList.contains("rt-oppk-ring"), num = el.classList.contains("rt-oppk-num"), approx = m && m[1] === "approx";
        const want = ring ? "ring" : num ? "num" : approx ? "approx" : opp ? "rts-opportunity-leads" : m ? "rts-" + m[1] : "";
        if (el.getAttribute("data-badge") === want) continue;
        el.setAttribute("data-badge", want);
        // Each swatch draws what the map draws (UX review 16, 17): the opportunity badge with its S on a blue disc, the
        // zoomed-out ring dot, the blue number, and an approximate pin's dashed ring with its ≈ tag. Letters are hidden.
        el.innerHTML = ring
          ? ""
          : num
            ? '<b aria-hidden="true">12</b>'
            : approx
              ? '<b aria-hidden="true">≈</b>'
              : want
                ? `<svg aria-hidden="true" focusable="false"><use href="#${want}"></use></svg>${opp ? '<b aria-hidden="true">S</b>' : ""}`
                : "";
      }
    }
    /**
     * The Storms tab's own elements (S1, S2, S4), placed after each render: "Pick a date…" and the several-days switch
     * right after the tiles, at the top of the day list, so they are in view when the tab opens (UX check of
     * 2026-11-29); the Period note right under the Period tiles; the filter by storm after the "On the map" box, just
     * before the pinned Sources. React keeps rendering the tab's own children round them (the pinned message line and
     * the list go after the picker). The calendar's dialog sits at the page's foot.
     */
    rtAttachStorms() {
      const hosts = RT.packs && RT.packs.hosts;
      if (!hosts || !hosts.pickHost || typeof document === "undefined") return;
      const tab = document.getElementById("pg-storms");
      if (tab) {
        const after = (host, el) => {
          if (host && el && (host.parentNode !== tab || host.previousSibling !== el)) tab.insertBefore(host, el.nextSibling);
        };
        const sets = tab.querySelectorAll(":scope > .pg-tset");
        after(hosts.perHost, tab.querySelector(':scope > .pg-tset[aria-labelledby="pg-per-h"]'));
        after(hosts.pickHost, sets.length ? sets[sets.length - 1] : null);
        const fresh = tab.querySelector(":scope > .pg-fresh");
        if (fresh && (hosts.nearHost.parentNode !== tab || hosts.nearHost.nextSibling !== (hosts.oppHost || fresh))) tab.insertBefore(hosts.nearHost, hosts.oppHost && hosts.oppHost.parentNode === tab ? hosts.oppHost : fresh);
        // The opportunity leads (part G) after the filter by storm, just before the pinned Sources.
        if (fresh && hosts.oppHost && (hosts.oppHost.parentNode !== tab || hosts.oppHost.nextSibling !== fresh)) tab.insertBefore(hosts.oppHost, fresh);
      }
      if (hosts.calHost.parentNode !== document.body) document.body.appendChild(hosts.calHost);
    }

    async rtStart() {
      const st = this.state || {};
      if (st.rtMode === "failed") {
        mark("failed");
        return;
      }
      const P = RT.packs, run = (this._rtRun = (this._rtRun || 0) + 1);
      try {
        const [mod] = await Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]);
        const m = mod.addProtocol ? mod : mod.default;
        registerPackProtocol(m);
        const [style, index] = await Promise.all([loadStyle(P.aerial), loadBuildings()]);
        if (this._rtGone || run !== this._rtRun) return;
        this._rtIndex = index;
        this._rtMoved = false;
        this.rtOpenResolve();
        // A coarse pointer: 44 px bubbles and marks, a 30 px finger, and the lasso by tapped corners only (MT5, P10).
        // The rail's words follow the same answer (railView), so the hint always says what the engine does.
        const coarse = media("(pointer: coarse)");
        this._rtCoarse = coarse;
        if (coarse !== !!(this.state || {}).rtCoarse) this.setState({ rtCoarse: coarse });
        this._rt = createLiveMap({
          maplibre: m,
          container: P.hosts.mapHost,
          style,
          aerialLayerId: AERIAL_CITY,
          home: this._rtOpen,
          maxBounds: pad(P.stored, 0.3),
          index,
          storedArea: P.stored,
          attribution: { lines: attributionLines(DRAFT_CREDITS), creditsHref: "./map-credits.html" },
          coarse,
          onReady: () => this.rtReady(run),
          onFail: (reason, detail) => this.rtFail(reason, detail),
          onView: (view) => this.rtOnView(view),
          onTap: (tap) => this.rtTap(tap),
          onReport: (id, el) => {
            this.setState({ pgRep: id });
            this.shOpen("PG-REPORT", el);
          },
          onPin: (id) => this.rtOpenPin(id),
          onMe: () => this.shToast("Your position is shown on this map only. It is never stored or sent."),
          onDraw: (ev) => this.rtSend(ev),
          onDrawFail: (err) => {
            console.warn("draft map: the drawing tools did not start", err);
            this.setState({ rtDrawFail: true });
          },
          // The lasso's hint follows the pointer that last pressed the map with it (railModel's lassoInput).
          onLassoInput: (input) => {
            if (input !== (this.state || {}).rtLassoIn) this.setState({ rtLassoIn: input });
          },
          onTileTrouble: () => {
            if (!(this.state || {}).rtTiles) this.setState({ rtTiles: true });
          },
        });
        this._rtApplied = {};
        this.rtSync();
      } catch (e) {
        this.rtFail("style", String((e && e.message) || e));
      }
    }
    rtReady(run) {
      if (run !== this._rtRun || !this._rt) return;
      this.setState({ rtMode: "ready" });
      this.rtOwnLayers();
      this._rtApplied = {};
      this.rtSync();
      this.rtWatchCredits();
      // For draft:smoke and the screenshots: the engine on its element (never a global), with a rendered-feature count.
      RT.packs.hosts.mapHost.rtEngine = this._rt;
      RT.packs.hosts.mapHost.rtFeatures = () => this._rt?.map()?.queryRenderedFeatures()?.length ?? 0;
      mark("ready");
      this.rtWatchMoves();
      if (this._rtMeWanted) {
        this._rtMeWanted = false;
        this.pgShowMe();
      } else this.rtOpenLocate(run);
    }
    /**
     * The opening view (MAP-1): the pin a link names, else the company's own building (the packed job the registry marks
     * ownBuilding; no coordinates in code), else the city. The device's position joins it in rtOpenLocate.
     */
    rtOpenResolve() {
      const id = this.pgHash().id, link = id ? this.rtPinJobs().find((p) => p.id === id) || null : null;
      this._rtOpen = openView({ link: link ? { at: link.at } : null, device: null, company: this.rtCompany(), area: RT.packs.stored, city: HOME });
      return this._rtOpen;
    }
    /** The company's own building: the packed job the registry marks ownBuilding, or null when it is not packed. */
    rtCompany() {
      const own = ((RT.packs && RT.packs.jobs && RT.packs.jobs.jobs) || []).find((j) => JOBS[j.id] && JOBS[j.id].ownBuilding);
      return own ? own.at : null;
    }
    /**
     * Asks the browser for the device's position once, as the map opens (Carson, 2026-11-30). Nothing waits for it: the map
     * is already open at the company and fully usable while a prompt is up. A refusal, an error, a timeout, no
     * geolocation, an iframe the policy bars and a position outside the stored area all leave it where it is, with no
     * message and no log. A link to a pin keeps its pin. The position is shown, never stored or sent.
     */
    rtOpenLocate(run) {
      const nav = typeof navigator !== "undefined" ? navigator : null, geo = nav && nav.geolocation;
      if (!geo || !this._rtOpen || this._rtOpen.from === "link") return;
      // A frame the page's policy bars from geolocation (the artifact's iframe): no call, so no console violation either.
      try {
        const pp = typeof document !== "undefined" ? document.permissionsPolicy || document.featurePolicy : null;
        if (pp && typeof pp.allowsFeature === "function" && !pp.allowsFeature("geolocation")) return;
      } catch {
        // no policy object: go on
      }
      const stale = () => this._rtGone || run !== this._rtRun || !this._rt;
      const ask = () => {
        if (stale()) return;
        try {
          geo.getCurrentPosition(
            (p) => {
              if (stale()) return;
              const at = [p.coords.longitude, p.coords.latitude];
              const v = openView({ link: null, device: at, company: this.rtCompany(), area: RT.packs.stored, city: HOME });
              if (v.from !== "device") return;
              this._rt.showMe(at);
              this.setState({ pgMe: true, pgMeAsked: true, pgMeOff: false });
              this._rtOpen = v;
              // A person who has moved the map, or picked a place (a card open now or opened before), is not pulled away.
              if (!this._rtMoved && !(this.state || {}).rtCard) {
                this._rtBase = [v.center[0], v.center[1], v.zoom];
                this.rtOwn(() => this._rt.easeTo(v.center, v.zoom));
              }
            },
            () => {},
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
          );
        } catch {
          // a policy that bars geolocation: the map stays at the company
        }
      };
      let q = null;
      try {
        q = nav.permissions && nav.permissions.query ? nav.permissions.query({ name: "geolocation" }) : null;
      } catch {
        // no permission query: ask
      }
      if (q && typeof q.then === "function") q.then((s) => (s && s.state === "denied" ? undefined : ask()), ask);
      else ask();
    }
    /** Runs a move of the board's own: it does not count as the person moving the map. */
    rtOwn(fn) {
      this._rtOwnMove = true;
      try {
        fn();
      } finally {
        this._rtOwnMove = false;
      }
    }
    /**
     * Ends the late move to the device once the person moves the map: a move that ends somewhere other than the last
     * place the board put it (a resize keeps the centre, so it is no move; the board's own moves reset the place).
     */
    rtWatchMoves() {
      const m = this._rt?.map?.();
      if (!m || typeof m.on !== "function") return;
      const here = () => {
        const c = m.getCenter();
        return [c.lng, c.lat, m.getZoom()];
      };
      this._rtBase = here();
      m.on("moveend", () => {
        const h = here(), b = this._rtBase || h;
        if (this._rtOwnMove || (Math.abs(h[0] - b[0]) < 1e-6 && Math.abs(h[1] - b[1]) < 1e-6 && Math.abs(h[2] - b[2]) < 1e-3)) this._rtBase = h;
        else this._rtMoved = true;
      });
    }
    rtFail(reason, detail) {
      console.warn("draft map: the map did not start (" + reason + ")", detail || "");
      this._rtRun = (this._rtRun || 0) + 1;
      this._rt?.destroy();
      this._rt = null;
      mark("failed");
      this.setState({ rtMode: "failed", rtTool: INITIAL_TOOL_STATE, rtCard: null, rtPanel: null });
    }
    rtRetry() {
      if (!webglWorks()) return;
      this.setState({ rtMode: "loading" }, () => this.rtStart());
    }
    /**
     * The credit lines' height and width: the aerial caption and, in pin mode, the pin bar sit above them, and the pin
     * overlay leaves their corner free, so every line stays readable and Full credits stays a link (R4, §8.1).
     */
    rtWatchCredits() {
      const ctl = RT.packs.hosts.mapHost.querySelector(".maplibregl-ctrl-bottom-right");
      const wrap = this.kitMapEl()?.closest(".pg-mapwrap");
      if (!ctl || !wrap || typeof ResizeObserver === "undefined") return;
      const set = () => {
        const w = this.kitMapEl()?.closest(".pg-mapwrap");
        const r = ctl.getBoundingClientRect();
        if (w) {
          w.style.setProperty("--rt-ah", r.height + "px");
          w.style.setProperty("--rt-aw", r.width + "px");
        }
        this.rtSync();
      };
      this._rtAhRO?.disconnect();
      this._rtAhRO = new ResizeObserver(set);
      this._rtAhRO.observe(ctl);
      set();
    }
    /**
     * The primary pointer changed (MT5's check): the engine's bubbles, marks, finger and lasso start (setCoarse), the
     * note pins' size and reach, and the words (railView) follow, as the stylesheet's P3 sizes do.
     */
    rtCoarseSet(coarse) {
      if (coarse === !!this._rtCoarse && coarse === !!(this.state || {}).rtCoarse) return;
      this._rtCoarse = coarse;
      this._rt?.setCoarse?.(coarse);
      try {
        const map = this._rt?.map();
        if (map?.getLayer?.(NOTE_PINS)) map.setPaintProperty(NOTE_PINS, "circle-radius", notePinRadius(coarse));
      } catch {
        // no map yet: rtOwnLayers draws them at this size
      }
      this.setState({ rtCoarse: coarse });
    }
    /** Note pins: the page's own, drawn in teal (O20), larger for a finger (notePinRadius); nothing stored. */
    rtOwnLayers() {
      const map = this._rt?.map();
      if (!map || map.getSource(NOTE_PINS)) return;
      map.addSource(NOTE_PINS, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: NOTE_PINS, type: "circle", source: NOTE_PINS, paint: { "circle-color": NOTE_PIN_COLOUR, "circle-radius": notePinRadius(!!this._rtCoarse), "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 2 } });
    }

    // ---- State to the engine (the check: compare with what was last applied, and apply it all once loaded) ----
    rtSync() {
      const L = this._rt;
      if (!L) return;
      const st = this.state || {}, A = this._rtApplied || (this._rtApplied = {}), ready = st.rtMode === "ready";
      const put = (k, val, fn) => {
        const key = typeof val === "string" ? val : JSON.stringify(val);
        if (A[k] === key) return;
        A[k] = key;
        try {
          fn(val);
        } catch (e) {
          console.warn("draft map: " + k, e);
        }
      };
      const lay = st.pgLay || {}, pn = this.shPanel(), aerial = !!(st.kitMapV || {}).aerial;
      put("aerial", aerial, (on) => {
        L.setAerial(on);
        if (on && !photoIndexRead()) loadPhotoIndex().then(() => this.setState({ rtAer: Date.now() }), () => this.setState({ rtAer: -1 }));
      });
      if (ready) put("near", aerial, (on) => L.map()?.setLayoutProperty(AERIAL_NEAR, "visibility", on ? "visible" : "none"));
      const pinsOn = this.rtPinsOn(st), oppOn = this.rtOppOn(st);
      put("layers", { dots: lay.dots !== false && !pn.offline, colour: lay.colour !== false, reports: lay.reports !== false, radar: lay.radar !== false, outlook: lay.outlook === true, warnings: lay.warn === true, heatmap: !!st.rtHeat, pins: pinsOn, opportunities: oppOn }, (p) => L.setLayers(p));
      // The storm days on the map (S2: several by opt-in), each day's reports by the tiles, and the radar of every chosen
      // day (each cell its highest estimate and its day, unknown days kept unknown: radarForDays). The archived outlook
      // follows the day last put on the map, or the default day with none on (Proposed); it keeps its valid time (R2).
      const chosen = this.rtChosen(st), reps = this.rtReps(st, chosen), rad = this.rtRadar(chosen), out = this.rtOutlookDay(chosen);
      put("outlook", out ? out.day.date : "", () => L.setOutlook(out ? out.outlook : null));
      const dates = chosen.map((p) => p.day.date);
      put("day", dates.join(",") + "@" + (currentAreaZone() ?? "") + ":" + reps.map((r) => r.id).join(","), () =>
        L.setStormDay(chosen.length ? Object.assign({ day: dates[dates.length - 1], reports: reps, radarGeo: rad.geo }, chosen.length > 1 ? { tags: dayTags(dates) } : {}, currentAreaZone() ? { timeZone: currentAreaZone() } : {}) : null),
      );
      // Part G: the job pins (each by the step the board holds now) and the storm opportunity leads of the days on the map.
      put("jpins", pinsOn ? this.rtPinsView(st) : [], (list) => L.setPins?.(list));
      const opps = oppOn ? chosen.map((p) => this.rtOpps(p)).filter(Boolean) : [];
      put("opps", opps.map((d) => d.day + ":" + d.rows.length + ":" + d.leftOut.openJob.length).join(","), () => {
        const rows = opps.flatMap((d) => d.rows);
        L.setOpportunities?.(rows.length ? opportunityFeatures(rows) : null);
      });
      // S4: only the building points near the shown reports, while the filter is on.
      const near = this.rtNearOf(st, chosen);
      put("mask", near ? near.key : "", () => L.setIndexMask?.(near ? near.keep : null));
      const ts = st.rtTool || INITIAL_TOOL_STATE;
      put("tool", ts.tool, (t) => L.setTool(t));
      const sides = (ts.tool === "measure-area" || ts.tool === "territory") && !ts.problem ? ringSideLengths(ts.points) : null;
      put("sides", sides, (fc) => L.setSideLengths(fc));
      put("cur", st.rtCur ?? -1, (id) => L.setCurrent(id < 0 ? null : id));
      put("open", st.rtCard && st.rtCard.kind === "building" ? st.rtCard.id : -1, (id) => L.setOpen(id < 0 ? null : id));
      put("full", !!st.pgFull, () => requestAnimationFrame(() => this._rt?.resize()));
      if (ready) put("pins", st.rtPins || [], (pins) => L.map()?.getSource(NOTE_PINS)?.setData({ type: "FeatureCollection", features: pins.map((p, i) => ({ type: "Feature", id: i, properties: {}, geometry: { type: "Point", coordinates: p.at } })) }));
      // K11: no count bubble under the cluster, the rail or the credit lines, and the report marks spread clear of them;
      // on the phone the stack is cover (MT5's check): marks under it stay at their points, hidden.
      put("clear", this.rtClearRects(), (r) => L.setKeepClear(r.rects, { cover: r.cover, moveRadii: r.moveRadii, wholeOnly: r.wholeOnly }));
      // R4: a lasso's or territory's count comes from the building index, so its credit stays while the count shows.
      const counted = ts.done && !ts.problem && (ts.tool === "lasso" || ts.tool === "territory");
      put("inuse", counted ? ["buildings"] : [], (src) => L.setCreditsInUse(src));
    }
    /**
     * The rectangles the engine keeps marks and bubbles clear of, in the map element's pixels (`rects`): the pinned
     * cluster's, the rail's and the credit lines'. On the phone (MT5, with its check of 2026-11-29) the rail is the
     * Tools button, and the rest of the stack that shows (the open grid, the chip and panels, the card and the notes,
     * the aerial caption) is `cover`: a report mark under it stays at its point, hidden behind it, never moved round
     * the stack to another place, and one just beside it moves out from under its edge; no count bubble shows under
     * either. `moveRadii` is the furthest a mark is moved, in its radius (MT5's second check, 2026-11-29): a mark's
     * width on the phone (MARK_MOVE_RADII), and beside the rail RAIL_MOVE_RADII, which keeps every mark K11 moved clear
     * of one control where it was (until Carson decides the desktop's cap). `wholeOnly` on the phone and on a coarse
     * pointer (P3): a mark that would still lie partly under a control, near the box's edge under the credit lines, is
     * hidden at its point; with a mouse above 600 px that stays as K11 had it.
     */
    rtClearRects() {
      const hosts = RT.packs && RT.packs.hosts, box = this.kitMapEl();
      if (!hosts || !box || !hosts.mapHost.getBoundingClientRect) return { rects: [], cover: [], moveRadii: RAIL_MOVE_RADII, wholeOnly: false };
      const h = hosts.mapHost.getBoundingClientRect();
      const rect = (e) => {
        const r = e && e.getBoundingClientRect ? e.getBoundingClientRect() : null;
        return r && r.width > 0 && r.height > 0 ? { left: Math.round(r.left - h.left), top: Math.round(r.top - h.top), right: Math.round(r.right - h.left), bottom: Math.round(r.bottom - h.top) } : null;
      };
      const cluster = box.querySelector(".kit-mtools"), credits = hosts.mapHost.querySelector?.(".maplibregl-ctrl-bottom-right");
      // Desktop: an open card (a job's, a building's or an opportunity's) is cover too (adversarial check L3, 2026-11-29):
      // a pin or report mark under it stays at its point, hidden, and no count bubble shows under it.
      if (!(this.state || {}).rtPhone) {
        // The filled page (part G; judge.md): the small floating controls are moved out from (Layers, the picture tile,
        // Locate me, zoom, the rail, the credit lines, Map key); the bars and panels are cover (the header's bars and
        // logo, the app rail, the title band or pill, the list, the key card's body, the tool panels, the card and
        // notes, the aerial caption, the Layers menu, the pin bar, a property drawer). Hidden parts (the folded list)
        // and parts outside the map count for nothing. A mark shows only whole (wholeOnly): with the credit lines across
        // the window's foot and the zoom column at its edge, a mark the box's edge keeps partly under one is hidden at its
        // point rather than drawn under it (K11: marks and pins never under controls).
        if (this.rtFillOn() && typeof document !== "undefined" && typeof document.querySelectorAll === "function") {
          const shown = (e) => !!e && typeof e.getClientRects === "function" && e.getClientRects().length > 0 && (typeof getComputedStyle !== "function" || getComputedStyle(e).visibility !== "hidden");
          const inMap = (o) => !!o && o.right > 0 && o.bottom > 0 && o.left < h.width && o.top < h.height;
          // A finger's 44 px target is larger than the drawn pin or mark: the rectangles grow by COARSE_HIT_PAD (UX review 8).
          const pad = this._rtCoarse ? COARSE_HIT_PAD : 0;
          const all = (qs) => padRects(qs.flatMap((q) => [...document.querySelectorAll(q)]).filter(shown).map(rect).filter(inMap), pad);
          return { rects: all(FILL_MOVE_OUT), cover: all(FILL_COVER), moveRadii: RAIL_MOVE_RADII, wholeOnly: true };
        }
        const right = hosts.uiHost.querySelector?.(":scope > .rt-right");
        const card = right && typeof right.querySelector === "function" && right.querySelector(":scope > .rt-card") ? right : null;
        return { rects: [cluster, hosts.uiHost.querySelector?.(".rt-tools"), credits].map(rect).filter(Boolean), cover: [card].map(rect).filter(Boolean), moveRadii: RAIL_MOVE_RADII, wholeOnly: !!this._rtCoarse };
      }
      const parts = hosts.uiHost.children ? [...hosts.uiHost.children] : [];
      const tools = parts.find((e) => e.classList && e.classList.contains("rt-toolsbtn")) || null;
      return { rects: [cluster, credits, tools].map(rect).filter(Boolean), cover: parts.filter((e) => e !== tools).map(rect).filter(Boolean), moveRadii: MARK_MOVE_RADII, wholeOnly: true };
    }

    /**
     * The phone's stack (MT5), after each render and whenever a part of it changes size: the chip's head and buttons
     * set the least it shrinks to (--rt-chipmin), and the space the notes strip takes under the band (--rt-noteh) is kept
     * free of the stack (none while the tool grid is open, which hides the notes). Every part is watched by the
     * ResizeObserver, so the keep-clear rectangles follow too.
     */
    rtUiMeasure() {
      const ui = RT.packs && RT.packs.hosts && RT.packs.hosts.uiHost;
      if (!ui || typeof ui.querySelector !== "function") return;
      const set = (k, v) => {
        if (ui.style.getPropertyValue(k) === v) return;
        if (v) ui.style.setProperty(k, v);
        else ui.style.removeProperty(k);
      };
      // The chip's head and buttons: the least it may shrink to (--rt-chipmin), so Cancel never leaves the box.
      const chip = ui.querySelector(":scope > .rt-side > .rt-panel:not([id])");
      const head = chip && chip.querySelector(":scope > .rt-chead"), row = chip && chip.querySelector(":scope > .kit-row");
      const min = head && row && chip.getClientRects().length ? Math.ceil(head.offsetHeight + row.offsetHeight) : 0;
      if (min > 0 || !chip) set("--rt-chipmin", min > 0 ? min + "px" : "");
      // The notes strip (no card) sits under the band; the stack starts 6 px below it.
      const right = ui.querySelector(":scope > .rt-right");
      const nh = right && !right.querySelector(":scope > .rt-card") ? right.getBoundingClientRect().height : 0;
      set("--rt-noteh", nh > 0 ? Math.ceil(nh) + 6 + "px" : "");
      // The tool grid always shows whole: in a box too short for it (a phone turned sideways beside the list column,
      // the storm day's taller credit lines) it opens the pinned full screen, left again as the grid closes (rtRoom).
      const st = this.state || {}, grid = ui.querySelector(":scope > .rt-rail.rt-open");
      if (grid && st.rtPhone && st.rtGrid && !st.pgFull && !st.pgPin && grid.scrollHeight > grid.clientHeight + 1) this.setState({ pgFull: true, rtAutoFull: true });
      const rail = ui.querySelector(":scope > .rt-rail");
      if (rail) this.rtRailFit(rail, !st.rtPhone && !!this._rtCoarse);
      if (this._rtUiRO) {
        const now = new Set(ui.children);
        for (const e of this._rtUiSeen) if (!now.has(e)) {
          this._rtUiRO.unobserve(e);
          this._rtUiSeen.delete(e);
        }
        for (const e of now) if (!this._rtUiSeen.has(e)) {
          this._rtUiRO.observe(e);
          this._rtUiSeen.add(e);
        }
        const c = ui.querySelector(":scope > .rt-side > .rt-panel:not([id])");
        if (c && !this._rtUiSeen.has(c)) {
          this._rtUiRO.observe(c);
          this._rtUiSeen.add(c);
        }
      }
    }
    /**
     * A tablet's rail that scrolls (a coarse pointer above 600 px in a short window, such as 1024 x 600; MT5's check):
     * it stops at its last whole button (wholeRailHeight, --rt-railfit in draft/live-maps.css), so no button shows cut
     * at rest, and while more lies below, a shadow at its foot says so (data-more, rtRailMore). Measured with the stop
     * taken off and put back in one go, so the rail's size, and its scroll, only change when the room does.
     */
    rtRailFit(rail, on) {
      if (this._rtRailEl !== rail) {
        this._rtRailEl?.removeEventListener?.("scroll", this._rtRailScroll);
        this._rtRailScroll = () => this.rtRailMore();
        rail.addEventListener?.("scroll", this._rtRailScroll, { passive: true });
        this._rtRailEl = rail;
      }
      if (!rail.style || typeof rail.getBoundingClientRect !== "function") return;
      const top = rail.scrollTop;
      rail.style.removeProperty("--rt-railfit");
      let fit = "";
      if (on && rail.scrollHeight > rail.clientHeight + 1) {
        const y0 = rail.getBoundingClientRect().top - rail.scrollTop;
        const btns = [...rail.querySelectorAll(".rt-btn")]
          .filter((b) => b.getClientRects().length > 0)
          .map((b) => {
            const q = b.getBoundingClientRect();
            return { top: q.top - y0, bottom: q.bottom - y0 };
          });
        const h = wholeRailHeight(btns, rail.clientHeight, 6);
        // max-height is the content box: the padding box less its 6 px above and below.
        if (h !== null) fit = Math.max(0, h - 12) + "px";
      }
      if (fit) rail.style.setProperty("--rt-railfit", fit);
      if (rail.scrollTop !== top) rail.scrollTop = top;
      this.rtRailMore();
    }
    rtRailMore() {
      const r = this._rtRailEl, st = this.state || {};
      if (!r || typeof r.setAttribute !== "function") return;
      const more = !!this._rtCoarse && !st.rtPhone && r.scrollTop + r.clientHeight < r.scrollHeight - 1;
      if (more) r.setAttribute("data-more", "");
      else r.removeAttribute("data-more");
    }
    /** The Tools button (MT5): one tap opens the grid, with the focus on the pressed tool; the next closes it. */
    rtGridTog() {
      const open = toolGrid(!!(this.state || {}).rtGrid, "toggle");
      this.setState({ rtGrid: open }, () => (open ? this.rtFocus("#rt-toolgrid .rt-btn[aria-pressed=\"true\"]", "#rt-toolgrid .rt-btn") : null));
    }
    /**
     * Closes the grid (a tool or panel chosen, the map pressed, Esc); with `focus`, the focus goes back to Tools. Closed
     * any other way with the focus in it (a finger's pan on the map makes no mouse event, so nothing else takes it), the
     * focus goes to the Tools button too, never to the page (MT5's check).
     */
    rtGridClose(why, focus = false) {
      if (!(this.state || {}).rtGrid) return false;
      const ui = RT.packs && RT.packs.hosts && RT.packs.hosts.uiHost;
      const grid = ui && ui.querySelector ? ui.querySelector("#rt-toolgrid") : null;
      let inGrid = false;
      try {
        inGrid = !!(grid && document.activeElement && grid.contains(document.activeElement));
      } catch {
        // no document
      }
      this.setState({ rtGrid: toolGrid(true, why) }, () => {
        if (focus) return this.rtFocus(".rt-toolsbtn");
        if (!inGrid) return;
        const a = document.activeElement;
        if (!a || a === document.body || grid.contains(a)) this.rtFocus(".rt-toolsbtn");
      });
      return true;
    }
    /**
     * Pin mode starts (MT5's check): on the phone it hides the Tools button, the chip and the card (draft/live-maps.css).
     * The pinned start moves the focus to the pin overlay; if the focus was in the rail's layer and is still on a hidden
     * control, or on the page, once that has run, #kit-map takes it. Where nothing hides (a mouse above 600 px), nothing
     * moves.
     */
    rtPinFocus() {
      const ui = RT.packs && RT.packs.hosts && RT.packs.hosts.uiHost;
      let was = null;
      try {
        was = document.activeElement;
      } catch {
        return;
      }
      if (!ui || typeof ui.contains !== "function" || !was || !ui.contains(was) || typeof setTimeout === "undefined") return;
      setTimeout(() => {
        const a = document.activeElement;
        if (a && a !== document.body && a.isConnected && a.getClientRects().length > 0) return;
        this.kitMapEl()?.focus?.({ preventScroll: true });
      }, 0);
    }
    /** Focuses the first of `sels` in the rail's layer that shows (a closed grid's cells and a hidden chip are skipped). */
    rtFocus(...sels) {
      const ui = RT.packs && RT.packs.hosts && RT.packs.hosts.uiHost;
      for (const sel of sels) {
        const el = ui && ui.querySelector ? [...ui.querySelectorAll(sel)].find((x) => !x.disabled && (!x.getClientRects || x.getClientRects().length > 0)) : null;
        if (el) {
          el.focus?.({ preventScroll: true });
          return;
        }
      }
    }
    /**
     * Keeps the keyboard's place when an action takes away the focused control (MT5's check): Finish and Undo corner
     * turn themselves off, Save pin and a closing panel or chip leave the page. Called before the action; once it has
     * drawn, if the focus was in the rail's layer and has fallen to the page (or onto a control that is off or hidden),
     * it goes to the first of `sels` that shows. Focus that moved on (the map box) is left where it is.
     */
    rtRefocus(...sels) {
      const ui = RT.packs && RT.packs.hosts && RT.packs.hosts.uiHost;
      let was = null;
      try {
        was = document.activeElement;
      } catch {
        return;
      }
      if (!ui || typeof ui.contains !== "function" || !was || !ui.contains(was) || typeof requestAnimationFrame === "undefined") return;
      requestAnimationFrame(() => {
        const a = document.activeElement;
        if (a && a !== document.body && a.isConnected && !a.disabled && a.getClientRects().length > 0) return;
        this.rtFocus(...sels);
      });
    }
    /**
     * The phone's room (MT5, 2026-11-29; Proposed). In the pinned 320 px box (P2) a tool's chip, a panel or a card
     * leaves the map a strip too thin to draw on or see the tapped place, so choosing one (`open`) enters the pinned
     * full screen, as does a tool grid the box cannot hold whole (rtUiMeasure); it is left again when the last of them
     * closes, unless it was already on, was left by hand (then the tool stays, in the box), or pin mode is showing.
     * Called after each change (componentDidUpdate) and after each choice that opens one.
     */
    rtRoom(open = false) {
      const st = this.state || {}, ts = st.rtTool || INITIAL_TOOL_STATE;
      const need = !!st.rtPhone && st.rtMode === "ready" && (needsRoom({ tool: ts.tool, panel: st.rtPanel || null, card: !!st.rtCard }) || !!st.rtGrid);
      if (open && need && !st.pgFull && !st.pgPin) this.setState({ pgFull: true, rtAutoFull: true });
      else if (st.rtAutoFull && !st.pgFull) this.setState({ rtAutoFull: false });
      else if (st.rtAutoFull && !need && !st.pgPin) this.setState({ pgFull: false, rtAutoFull: false });
    }
    /**
     * The tapped point stays in view on the phone (MT5 §3): after a card opens or a pin drops, a point under a part of
     * the stack (or within 8 px of its top) is panned to 22 px above it, with no zoom change, when the map above that
     * part is at least 44 px tall (panClearOfStack). Over 250 ms, or at once under reduced motion. Never for corner taps.
     */
    rtPanLater(at) {
      if (!at || !(this.state || {}).rtPhone || typeof requestAnimationFrame === "undefined") return;
      this._rtPanAt = at;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const a = this._rtPanAt;
          this._rtPanAt = null;
          if (a) this.rtPanClear(a);
        }),
      );
    }
    rtPanClear(at) {
      const L = this._rt, hosts = RT.packs && RT.packs.hosts;
      if (!L || !hosts || !(this.state || {}).rtPhone) return;
      // The map may just have grown into full screen (rtRoom): it takes its new size before the point is placed.
      L.resize?.();
      const p = L.project(at), h = hosts.mapHost.getBoundingClientRect();
      if (!p) return;
      // Each part of the stack on its own (MT5's check): the map beside the chip and above the Tools button is free.
      const parts = [];
      for (const e of hosts.uiHost.children) {
        const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
        if (!(r.width > 0 && r.height > 0) || cs.display === "none") continue;
        // The notes strip under the band is not part of the stack at the foot.
        if (cs.position === "absolute" && !e.classList.contains("rt-toolsbtn")) continue;
        parts.push({ left: r.left - h.left, top: r.top - h.top, right: r.right - h.left });
      }
      const dy = panClearOfStack(p, parts);
      if (dy > 0) L.panBy(0, dy, media("(prefers-reduced-motion: reduce)") ? 0 : 250);
    }

    rtOnView(view) {
      const st = this.state || {}, V = st.kitMapV || {}, patch = { rtView: view };
      // The band is the board's own kitMapV.z (0 Town, 1 District, 2 Roof); a move clears the map's message.
      if (V.z !== view.band || V.msg) patch.kitMapV = Object.assign({}, V, { z: view.band, msg: "", cur: null });
      this.setState(patch);
    }
    rtSend(ev) {
      const st = this.state || {}, cur = st.rtTool || INITIAL_TOOL_STATE, next = toolReducer(cur, ev);
      if (next === cur) return;
      this.setState({ rtTool: next });
      // A pin dropped: its note form opens in the chip, and the pin stays in view above it (MT5).
      if (ev.type === "tap" && next.tool === "pin" && next.done && next.points[0]) this.rtPanLater(next.points[0]);
    }
    rtChoose(tool) {
      const phone = !!(this.state || {}).rtPhone;
      this.rtSend({ type: "choose", tool });
      // One sheet at a time on the phone: the tool's chip takes the place of an open panel.
      this.setState(Object.assign({ rtCard: null, rtPinNote: "" }, phone ? { rtPanel: null } : {}));
      this.rtRoom(true);
      // Chosen in the phone's grid: the grid closes to the chip, and the focus goes back to the Tools button.
      this.rtGridClose("choose", true);
    }
    rtPanelSet(id) {
      const st = this.state || {}, open = st.rtPanel === id ? null : id;
      // One sheet at a time on the phone: a panel takes the place of a card, and stands over a tool's chip (kept).
      this.setState(Object.assign({ rtPanel: open }, open && st.rtPhone ? { rtCard: null } : {}));
      this.rtRoom(!!open);
      this.rtGridClose("panel", true);
    }

    // ---- Taps and keys ----
    rtPinAt(px) {
      const pins = (this.state || {}).rtPins || [];
      for (let i = pins.length - 1; i >= 0; i--) {
        const p = this._rt?.project(pins[i].at);
        if (p && Math.hypot(p.x - px.x, p.y - px.y) <= notePinReach(!!this._rtCoarse)) return i;
      }
      return -1;
    }
    rtTap(tap) {
      if (!this._rt) return;
      const pin = this.rtPinAt(tap.px);
      if (pin >= 0) {
        this.setState(Object.assign({ rtCard: { kind: "pin", i: pin } }, (this.state || {}).rtPhone ? { rtPanel: null } : {}));
        this.rtRoom(true);
        this.rtPanLater(((this.state || {}).rtPins || [])[pin]?.at);
        return;
      }
      // A tap at Town zooms in (T7); a bubble zooms in round itself.
      if (tap.band === 0) {
        this._rt.easeToBand(1, tap.hit ? tap.hit.at : tap.at);
        return;
      }
      if (tap.hit && tap.hit.kind === "building") {
        this.rtOpenCard(tap.hit.id, tap.hit.at);
        return;
      }
      this.kitMapSet({ msg: NO_BUILDING_HERE });
    }
    rtOpenCard(id, at, opts = {}) {
      // The person picked a place: a late location answer leaves the map here (code audit, 2026-12-07).
      this._rtMoved = true;
      // One sheet at a time on the phone: the card takes the place of an open panel.
      this.setState(Object.assign({ rtCard: Object.assign({ kind: "building", id }, opts.from ? { from: opts.from } : {}), rtCur: id }, (this.state || {}).rtPhone ? { rtPanel: null } : {}));
      this.rtRoom(true);
      this.kitMapSet({ msg: "" });
      const P = this._rtIndex && this._rtIndex.positions;
      const where = at || (P && id >= 0 && id < this._rtIndex.count ? [P[2 * id], P[2 * id + 1]] : null);
      if (opts.panAfterMs && typeof setTimeout !== "undefined") setTimeout(() => this.rtPanLater(where), opts.panAfterMs);
      else this.rtPanLater(where);
    }
    rtCardClose() {
      const c = (this.state || {}).rtCard;
      this.setState({ rtCard: null });
      // A job's card goes back to its pin (code review 8); any other card to the map.
      this.pgFocusLater(c && c.kind === "job" ? '.rt-jpin[data-pin="' + String(c.id).replace(/[^A-Z0-9-]/g, "") + '"]' : "#kit-map");
    }
    /** The live keyboard on #kit-map (T7), in Select only; the rail's own keys come first (rtKey). */
    rtMapKey(e) {
      const st = this.state || {}, L = this._rt;
      if (!L || st.rtMode !== "ready" || e.defaultPrevented) return;
      // A key on a button inside the map (a job pin, a report mark) is that button's (code review 8): Enter and Space
      // press it; only keys on the map itself move, zoom or pick.
      if (keyOnButtonInMap(e)) return;
      if ((st.rtTool || INITIAL_TOOL_STATE).tool !== "select") return;
      const k = e.key;
      if (k === "+" || k === "=") {
        e.preventDefault();
        L.zoomIn();
        return;
      }
      if (k === "-" || k === "_") {
        e.preventDefault();
        L.zoomOut();
        return;
      }
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
      const band = bandOf(L.zoom()), list = band && arrow ? L.pointsInView() : [];
      if (arrow && (e.shiftKey || !list.length)) {
        e.preventDefault();
        const r = RT.packs.hosts.mapHost.getBoundingClientRect();
        L.panBy(arrow[0] * r.width * 0.15, arrow[1] * r.height * 0.15);
        return;
      }
      if (arrow) {
        e.preventDefault();
        const i = list.indexOf(st.rtCur), n = list.length, d = arrow[0] + arrow[1];
        this.setState({ rtCur: list[i < 0 ? (d > 0 ? 0 : n - 1) : (i + d + n) % n] });
        this.kitMapSet({ msg: "" });
        return;
      }
      if (k === "Enter" || k === " ") {
        e.preventDefault();
        if (!band) L.easeToBand(1);
        else if (st.rtCur !== null && st.rtCur !== undefined) this.rtOpenCard(st.rtCur);
        else this.kitMapSet({ msg: PICK_A_BUILDING_FIRST });
      }
    }
    /** The rail's keys (T14, G7), on the document in the capture phase, after any open popup's own Esc. */
    rtKey(e) {
      const st = this.state || {};
      // The filled page's open key card: Esc inside it folds it and gives the focus to Map key (judge's graft from C).
      if ((e.key === "Escape" || e.key === "Esc") && st.rtKeyOpen && !st.rtCal && !st.shPop && !st.shAsk && this.rtFillOn(st)) {
        const t = e.target;
        if (t && typeof t.closest === "function" && t.closest(KEY_PARTS)) {
          e.preventDefault();
          e.stopPropagation();
          this.rtKeyTog(false);
          document.getElementById?.("rt-keyb")?.focus?.({ preventScroll: true });
          return;
        }
      }
      // The calendar (S1) is a dialog: Esc closes it, wherever the focus sits, before the map toolbar's and the pinned
      // Esc (pin mode, full screen); its other keys are its own (rtCalKey).
      if (st.rtCal) {
        if (e.key === "Escape" || e.key === "Esc") {
          e.preventDefault();
          e.stopPropagation();
          this.rtCalClose();
        }
        return;
      }
      if (!this._rt || st.rtMode !== "ready" || st.shPop || st.shAsk) return;
      const ts = st.rtTool || INITIAL_TOOL_STATE, t = e.target, ui = RT.packs.hosts.uiHost;
      const inUi = !!(t && ui && ui.contains && ui.contains(t)), typing = isEditableTarget(t);
      if (e.key === "Escape" || e.key === "Esc") {
        // A field outside the rail (the search box) keeps its own Esc: the pinned pgQKey clears it first (T14).
        if (typing && !inUi) return;
        // Pin mode hides a finger's tools (draft/live-maps.css): its pinned Esc comes first, then the tools' steps.
        if (st.pgPin && (st.rtPhone || this._rtCoarse)) return;
        // One step back per press (MT5 §9): the phone's open grid, then the shape, then the tool, then the card, then
        // the panel (on the phone the panel first, as it stands over the chip). In the rail's own panel (the pin's
        // note), Esc is the rail's step too. preventDefault keeps the pinned Esc (pin mode, then full screen) for a
        // later press. A control the step takes away hands the focus on (rtRefocus).
        const step = escapeStep({ grid: !!st.rtGrid, state: ts, card: !!st.rtCard, panel: !!st.rtPanel, phone: !!st.rtPhone });
        if (!step) return;
        e.preventDefault();
        if (step === "grid") this.rtGridClose("escape", true);
        else if (step === "shape" || step === "tool") {
          if (typing) {
            t.blur?.();
            this.pgFocusLater("#kit-map");
          } else this.rtRefocus(CHIP_CANCEL, RAIL_PRESSED, ".rt-toolsbtn");
          if (ts.tool === "pin") this.setState({ rtPinNote: "" });
          this._rt.drawCancel();
        } else if (step === "card") this.rtCardClose();
        else {
          this.rtRefocus(`.rt-tools .rt-btn[aria-controls="rt-panel-${st.rtPanel}"]`, ".rt-toolsbtn");
          this.setState({ rtPanel: null });
        }
        return;
      }
      // The arrow keys, Home and End on the map toolbar (role=toolbar): the rail, or the phone's tool grid.
      const bar = inUi && t.closest ? t.closest(".rt-tools") : null;
      if (bar && t.classList.contains("rt-btn")) {
        const btns = [...bar.querySelectorAll(".rt-btn")].filter((b) => b.getClientRects().length > 0);
        const centres = btns.map((b) => {
          const r = b.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });
        const j = toolbarArrow(centres, btns.indexOf(t), e.key);
        if (j === null) return;
        e.preventDefault();
        btns[j].focus({ preventScroll: true });
        return;
      }
      const box = this.kitMapEl();
      if (!(t === box || (t && t.classList && t.classList.contains("maplibregl-canvas")))) return;
      const ev = railKeyEvent(e, ts);
      if (!ev) return;
      e.preventDefault();
      if (ev.type === "finish") this._rt.drawFinish();
      else if (ev.type === "undo") this._rt.drawUndo();
    }
  };
}

// ---- The bag ------------------------------------------------------------------------------------------------------

/** The options panel's Cancel (always its last button), and the rail's pressed tool: where the focus goes on (rtRefocus). */
const CHIP_CANCEL = ".rt-side > .rt-panel:not([id]) > .kit-row > .kit-act:last-child";
const RAIL_PRESSED = '.rt-tools .rt-btn[aria-pressed="true"]';
/** The filled page's key card: its parts (Map key, the status line, the key, the notes under the map, the storm day's part, the summary). */
const KEY_PARTS = ".pg-maps .rt-keyb, .pg-maps .kit-mapk > .kit-mstat, .pg-maps .kit-mapk > .kit-mleg, .pg-maps .pg-mapcol > p:not(.sv-vh), .pg-maps .pg-mapcol > .pg-sday, .pg-maps .pg-mapcol > .pg-foot";
/** The ids Map key's aria-controls names (the key, the storm key, the summary), set on the pinned elements by rtAttachFill. */
const KEY_IDS = [[".pg-maps .kit-mapk > .kit-mleg", "rt-keyleg"], [".pg-maps .pg-mapcol > .pg-sday > .pg-sleg", "rt-keysleg"], [".pg-maps .pg-mapcol > .pg-foot", "rt-keyfoot"]];
/** The variables rtLayout sets on <html> for draft/live-maps.css. */
const FILL_VARS = ["--rt-keyr", "--rt-keypb", "--rt-capr", "--rt-L", "--rt-pw", "--rt-off", "--rt-railtop", "--rt-fah", "--rt-kw", "--rt-rx", "--rt-zh", "--rt-bandh", "--rt-layb", "--rt-crx", "--rt-pinl", "--rt-cardmax", "--rt-keytop", "--rt-top", "--rt-sidet"];
/** The parts whose size the layout reads (rtLayoutWatch): the navigation column, the title band, a property drawer, the zoom pair, the key card. */
const WATCHED = ".sv-sidecol, .sv-main > .pg-head, .kit-drawer, .sh-vab, .rt-ui > .rt-cap, .rt-ui > .rt-rail .rt-tools, #kit-map > .kit-mtools > .kit-mseg[data-rt=\"zoom\"], " + KEY_PARTS;

const TAIL = " Check the pin is on the right building: roofs changed since then will not show.";

/** The steps of a past customer's job (part G): its building is marked "Past customer", not left out as an open job. */
export const PAST_STEPS = new Set(["paid", "follow-up"]);
/** What a job in a step makes of its house: an open job's, a past customer's, or neither (Lost & Dead). */
const stepRole = (step) => (step === "lost-dead" ? "none" : PAST_STEPS.has(step) ? "past" : "open");
/**
 * A job's pin step and what it makes of its house (adversarial check M1, 2026-11-29). The step is the one the board
 * holds now (kitStepNow: a moved step, else Lost & Dead once retired, as the pinned retire sheet says for every
 * reason), so the pin is coloured as the Pipeline shows the job. The retire reason says only what the house is
 * (code review 4): a job retired as "Completed" leaves a past customer's house; any other reason (a Duplicate, a lost
 * lead) leaves an ordinary house.
 */
export function pinStepOf({ moved, retired, now, base }: { moved?: string; retired?: string; now?: string; base?: string }) {
  const step = moved || now || base;
  if (!moved && retired) {
    const why = String(retired).replace(/^[“"]|[”"]$/g, "").split(":")[0].trim();
    return { step, role: why === "Completed" ? "past" : "none" };
  }
  return { step, role: stepRole(step) };
}
/** What a pinned job makes of its house: an open job's, a past customer's, or neither (a lost lead: an ordinary house). */
export function placeRole(p) {
  return p.role || stepRole(p.step);
}
/** Whether a key event comes from a button inside the map box (a pin or a report mark), not from the map itself. */
export function keyOnButtonInMap(e) {
  const t = e && e.target;
  return Boolean(t && t !== e.currentTarget && typeof t.closest === "function" && t.closest("button"));
}
/** The source a filed storm opportunity takes (packages/domain LEAD_SOURCES.storm_opportunity). */
export const STORM_SOURCE = "Storm opportunity";
/**
 * The sources part G adds to the New lead sheet's list on this board (Carson, 2026-11-29; Canvass is pinned already),
 * each after the source it sits beside in packages/domain LEAD_SOURCES.
 */
export const PART_G_SOURCES: ReadonlyArray<[string, string]> = [["Ad", "Website form"], ["Word of mouth", "Referral"], [STORM_SOURCE, "Canvass"]];
/**
 * The sheet's source options with part G's sources added once each. Storm opportunity only on a sheet opened by File
 * as a lead (`storm`; adversarial check L7): a phone call, website or canvass lead never takes it without a storm day.
 */
export function withPartGSources(list, storm = true) {
  const out = [...list];
  for (const [v, after] of PART_G_SOURCES) {
    if (v === STORM_SOURCE && !storm) continue;
    if (out.some((o) => o && o.v === v)) continue;
    const i = out.findIndex((o) => o && o.v === after);
    out.splice(i < 0 ? out.length : i + 1, 0, { v, label: v });
  }
  return out;
}
/** A building's point in words, since the index holds no address: "Building at 43.5521 N, 96.7012 W". */
export function coordWords(at) {
  return `Building at ${Number(at[1]).toFixed(4)} N, ${Math.abs(Number(at[0])).toFixed(4)} W`;
}
/** An exact pin that stands for no index building (adversarial check L1, Proposed). */
export const STREET_NOT_MATCHED = "on the street at the address; the building is not matched";
/** The words of a pin's placement on its card (Proposed). */
export function placementWords(p) {
  if (p.approximate) return [APPROXIMATE_PLACE + ".", p.note ? "Where the pin is: " + p.note + "." : ""].filter(Boolean);
  // An exact pin on no index building (adversarial check L1): on the street at its address, with the pack's reason.
  const street = (p.how === "census" || p.how === "nominatim") && (p.building === null || p.building === undefined);
  if (street) return [(p.how === "census" ? "Placed by the U.S. Census Bureau's match of the address" : "Placed by OpenStreetMap's match of the address (Nominatim)") + ", " + STREET_NOT_MATCHED + ".", p.note ? "Why: " + p.note + "." : ""].filter(Boolean);
  if (p.how === "census") return ["Placed by the U.S. Census Bureau's match of the address, on the nearest building of the public index" + (p.snapM !== null && p.snapM !== undefined ? " (" + Math.round(p.snapM) + " m away)" : "") + "."];
  if (p.how === "nominatim") return ["Placed by OpenStreetMap's match of the address (Nominatim)" + (p.snapM !== null && p.snapM !== undefined ? ", on the nearest building of the public index (" + Math.round(p.snapM) + " m away)" : "") + "."];
  if (p.how === "opportunity") return ["Filed from a storm opportunity: on its building from the public index."];
  return [];
}
const fmt = (n) => Number(n).toLocaleString("en-US");

/** S0e values for the packed data (session words): the pack's fetch date, and the form for what the pack does not hold. */
export const PACKED = "packed for this draft on ";
export const NOT_PACKED = "unavailable at the last check (not in the pack)";

/**
 * The size of the sample's own photo at a place and zoom, in feet per pixel, or null where the sample holds the
 * neighbourhood at full detail (z17 tiles), so the flight's own size applies. The city is held at z14 only: 512-px
 * tiles over about 1,772 m, about 3.5 m (11 ft) a pixel, at every zoom. The neighbourhood's tiles (256 px a tile, so
 * MapLibre draws tile zoom round(zoom + 1)) are 6 ft (z15) and 3 ft (z16) a pixel, and full detail from z17.
 */
export function sampleFeet(view) {
  const near = RT.packs && RT.packs.aerial && RT.packs.aerial.near, c = view && view.center;
  const inNear = !!(near && c && c[0] >= near[0] && c[0] <= near[2] && c[1] >= near[1] && c[1] <= near[3]);
  const tz = inNear ? Math.min(17, Math.round(view.zoom + 1)) : 14;
  return tz >= 17 ? null : tz <= 14 ? 11 : tz === 15 ? 6 : 3;
}

/** Whether the aerial sample holds a photo at the centre of the view (the city's z14 copy covers its whole box). */
export function photoHeld(view) {
  const city = RT.packs && RT.packs.aerial && RT.packs.aerial.city, c = view && view.center;
  return !!(city && c && c[0] >= city[0] && c[0] <= city[2] && c[1] >= city[1] && c[1] <= city[3]);
}

/**
 * The aerial caption (B4): the pinned words, with the flight date of the place in view ("checking" or "unknown" while
 * it is not known, as pinned) and the size of the photo shown. Where the sample holds a coarser copy than the flight,
 * that copy's own size is given, never the flight's; and where the sample holds no photo at all, no size is stated
 * (R1: a value that does not exist is not given).
 */
export function captionWords(st, offline) {
  if (!(st.kitMapV || {}).aerial) return "";
  const v = st.rtView;
  if (!photoHeld(v)) return "Aerial photo flown: unknown." + TAIL;
  const ft = sampleFeet(v), read = !offline && st.rtAer !== -1 && photoIndexRead();
  const f = read ? flightAt(v.center) : null;
  const size = ft !== null ? `about ${ft} ft per pixel in this sample` : f ? `about ${f.ftPerPixel} ft per pixel` : "about 1 ft per pixel in this sample";
  if (offline || st.rtAer === -1) return `Aerial photo flown: unknown (${size}).` + TAIL;
  if (!read) return `Aerial photo flown: checking (${size}).` + TAIL;
  return (f ? `Aerial photo flown ${f.when} (${size}).` : `Aerial photo flown: unknown (${size}).`) + TAIL;
}

/**
 * S0c for the days on the map, with decision 9 (a)'s wind words and the stored-area note (§5.3). One day as before,
 * from that day's own reports and radar. Several days (S2): a sentence per day, newest first, then one radar sentence
 * for the highest estimate of the days shown, and "No radar estimate for {day}." for each chosen day with no grid. The
 * radar-only day says it has no storm report stored (Proposed), never no storm. `extra` adds S4's note.
 */
export function stormStat(st, chosen, view, radar, extra = "") {
  const lay = st.pgLay || {}, K = st.pgKinds || {}, b = view && view.bounds, multi = chosen.length > 1;
  const days = newest(chosen);
  const clauses = [];
  let radarSaid = false;
  for (const p of days) {
    const day = p.day, reps = reportsShown(p.reports, K, st.pgSize || "Any size", { largestHailIn: day.largestHailIn });
    const kinds = [
      K.Hail && day.hail && reps.some((r) => r.kind === "hail") ? day.hail + " hail (" + (day.largestHailIn === null ? "size unknown" : "largest " + day.largest + " reported") + ")" : "",
      K.Wind && day.wind ? day.wind + " wind" : "",
      K.Tornado && day.tornado ? day.tornado + " tornado" : "",
    ].filter(Boolean);
    const inView = b ? p.reports.filter((r) => inBox(r, b)) : p.reports;
    const radarIn = !!(p.radarBox && (!b || meets(p.radarBox, b)));
    let s = day.label + ": ";
    if (noReports(day)) {
      s += NO_REPORT_STORED + ".";
      if (!multi) {
        s += lay.radar === false ? " Radar estimates are off in Layers." : !radar.geo ? "" : radarIn ? " Radar hail estimates are shaded in three size bands." : " Its radar estimate lies outside the map area.";
        radarSaid = true;
      }
    } else if (inView.length) {
      const bits = [];
      const hail = reps.filter((r) => r.kind === "hail" && (!b || inBox(r, b))).length;
      bits.push(lay.reports === false ? "report points are off in Layers" : hail + " hail report" + (hail === 1 ? "" : "s") + " shown as points");
      // Decision 9 (a): the wind reports in view, as hail is counted, with every unknown speed said (windWords).
      const wind = reps.filter((r) => r.kind === "wind" && (!b || inBox(r, b)));
      if (K.Wind && wind.length && lay.reports !== false) bits.push(wind.length + " wind report" + (wind.length === 1 ? "" : "s") + ", " + windWords(wind) + ", shown as " + (wind.length === 1 ? "a point" : "points"));
      s += bits.join("; ") + ".";
      if (!multi) {
        s += lay.radar === false ? " Radar estimates are off in Layers." : radar.geo ? " Radar hail estimates are shaded in three size bands." : "";
        radarSaid = true;
      }
    } else {
      s += kinds.join(", ") + " stored; none of this day’s reports lies in the map area.";
      if (!multi) {
        s += !radarStored(day) || radarIn ? "" : " Its radar estimate lies outside the map area too.";
        radarSaid = true;
      }
    }
    clauses.push(s);
  }
  if (multi && !radarSaid) {
    const anyIn = days.some((p) => p.radarBox && (!b || meets(p.radarBox, b)));
    if (lay.radar === false) clauses.push("Radar estimates are off in Layers.");
    else if (radar.geo && anyIn) clauses.push("Radar hail estimates are shaded in three size bands: the highest of the days shown, each labelled with its day.");
    else if (radar.geo) clauses.push("Their radar estimates lie outside the map area.");
    for (const d of radar.missingDays) clauses.push(noRadarEstimateFor(d) + ".");
  }
  // A chosen day unknown in part of its grid: the cross-hatched area is named for it (S2), with one day or several.
  if (lay.radar !== false) for (const d of radar.unknownDays) if (!radar.missingDays.includes(d)) clauses.push(unknownPartLine(d) + ".");
  if (extra) clauses.push(extra);
  if (view && view.outsideStoredArea) clauses.push(OUTSIDE_STORED_AREA_NOTE);
  return clauses.join(" ").trim();
}

/**
 * The Map key on the live map (K1, K5): the job pins by step and the opportunity mark (part G, `marks`), the door
 * statuses while building dots show (K1; Do not knock left out for the
 * GC; the pinned .is-nocol rule hides them while Canvass status colors are off), no sample pins or office, and the radar lines
 * of the day on the map in its own date; with several days, the bands of the highest estimate of the days shown.
 */
export function liveLegend(st, chosen, reps, dotsOn, radar, marks = {}) {
  const lay = st.pgLay || {}, out = [], me = person(st.shWho);
  // Part G (2026-11-29; design.md §1.6 order): the job pins by the steps on the map, each its own badge, the approximate
  // ring, then the storm opportunity mark.
  for (const step of Object.keys(STEP_PINS)) if ((marks.steps || []).includes(step)) out.push({ cls: "rt-stepk rt-stepk-" + step, t: "Job in " + stepName(step) });
  if (marks.approx) out.push({ cls: "rt-stepk rt-stepk-approx", t: APPROX_KEY });
  if (marks.opps) {
    out.push({ cls: "rt-oppk", t: OPP_KEY });
    // UX review 1 and 6: the zoomed-out looks of the same lead, each said once.
    out.push({ cls: "rt-oppk rt-oppk-ring", t: OPP_RING_KEY });
    out.push({ cls: "rt-oppk rt-oppk-num", t: OPP_NUM_KEY });
  }
  if ((marks.steps || []).length) out.push({ cls: "rt-keynote", t: PIN_KEY_NOTE });
  if (dotsOn) BUILDING_STATUSES.forEach((s, i) => !(me && me.role === "gc" && s === "Do not knock") && out.push({ cls: "kit-dot kit-s" + i, t: s }));
  if (chosen.length && lay.radar !== false && radar.geo) {
    const lines = chosen.length > 1 ? bandWords().map((w) => "Radar hail, highest of the days shown: " + w.charAt(0).toLowerCase() + w.slice(1)) : radarKeyLines(chosen[0].day.date);
    lines.forEach((t, i) => out.push({ cls: "kit-hailk" + (i ? " is-b" + i : ""), t }));
  }
  if (chosen.length && lay.reports !== false && reps.some(windMarked)) out.push({ cls: "rt-w58k", t: STORM_KEY.windMark });
  if (lay.outlook === true) out.push({ cls: "rt-olk", t: STORM_KEY.outlook });
  if ((st.rtPins || []).length) out.push({ cls: "rt-npk", t: "Note pin" });
  return out;
}

/**
 * The Storm key for the days on the map (K4, K5). With several days (S2): K5's line for the highest estimate, and
 * "No radar estimate for {day}" for each chosen day with no grid (no swatch: nothing is drawn for it) or with cells
 * hatched as unknown.
 */
export function stormKey(st, chosen, reps, radar) {
  const lay = st.pgLay || {}, key = [], shown = lay.reports === false ? [] : reps, multi = chosen.length > 1;
  if (shown.some((r) => r.kind === "hail")) key.push({ cls: "pg-rk", s: "H", t: STORM_KEY.hail });
  if (shown.some((r) => r.kind === "wind" && r.magnitude !== null)) key.push({ cls: "pg-rk", s: "W", t: STORM_KEY.wind });
  if (shown.some((r) => r.kind === "wind" && r.magnitude === null)) key.push({ cls: "pg-rk", s: "W", t: STORM_KEY.windUnknown });
  if (shown.some((r) => r.kind === "tornado")) key.push({ cls: "pg-rk", s: "T", t: STORM_KEY.tornado });
  if (lay.radar !== false && radar.geo) key.push({ cls: "pg-nk", s: "", t: STORM_KEY.radar });
  if (lay.radar !== false && multi && radar.geo) key.push({ cls: "pg-nk", s: "", t: RADAR_HIGHEST });
  if (lay.radar !== false && (multi || !radar.geo)) for (const d of radar.missingDays) key.push({ cls: "rt-nok", s: "", t: noRadarEstimateFor(d) });
  // Cells a chosen day leaves unknown: the cross-hatch's own swatch, never the outside hatch's (one day or several).
  if (lay.radar !== false) for (const d of radar.unknownDays) if (!radar.missingDays.includes(d)) key.push({ cls: "rt-oxk", s: "", t: unknownPartLine(d) });
  if (lay.reports !== false || lay.radar !== false) key.push({ cls: "rt-osk", s: "", t: STORM_KEY.outsideStored });
  return key;
}

/** "Jul 9, 2025" for each day: the sample line's dates. */
const yearDay = (p) => shortDay(p.day.date) + ", " + p.day.date.slice(0, 4);

/** The S1, S2 and S4 parts of the bag (draft/storm-tools-view.ts draws them), or null while no day can go on the map. */
function stormTools(L, st, pn, chosen) {
  if (st.rtMode === "failed" || !pn.ready || !RT.packs) return null;
  const S = () => L.state || {}, all = packedDays(), K = st.pgKinds || {}, size = st.pgSize || "Any size";
  // The Period tile is not applied to the packed days: said while it would hide one that the other tiles show.
  const hidden = all.some((p) => dayShows(p.day, K, size) && !periodKeeps(p.day.date, st.pgPer || "12 months", NOW.date));
  const gone = RT.packs.unavailableDays || [];
  const out = {
    multi: !!st.rtMulti,
    multiTog: () => L.rtMultiTog(),
    calOpen: () => (S().rtCal ? L.rtCalClose() : L.rtCalOpen()),
    periodNote: hidden ? PERIOD_NOTE : "",
    // On the phone the map is above the list, out of view after a pick: one press brings it back (Proposed).
    showMap: st.rtPhone && chosen.length ? () => L.rtShowMap() : null,
    // A day the pack lists but could not read: unavailable, never no storms (the pinned S0d words, with the day).
    unavailable: gone.length ? [unavailableLine(gone)] : [],
    cal: null,
    near: null,
  };
  if (st.rtCal) {
    const dates = all.filter((p) => calendarHolds(p.day)).map((p) => p.day.date), months = storedMonths(dates), i = months.indexOf(st.rtCal);
    const prev = i > 0 ? months[i - 1] : null, next = i >= 0 && i < months.length - 1 ? months[i + 1] : null;
    const short = (m) => (m ? monthTitle(m).replace(/^(\w{3})\w*/, "$1") : "");
    const days = Object.fromEntries(calDays(all, chosen.map((p) => p.day.date), (d) => dayShows(d, K, size)));
    let at = null;
    try {
      const r = document.getElementById("rt-cal-b")?.getBoundingClientRect();
      if (r && r.width) {
        // Under the button; the view moves it up once drawn, by its own height, so it shows whole (calendarTop).
        at = { left: Math.round(Math.max(8, Math.min(r.left, window.innerWidth - 328))), top: Math.round(Math.max(8, r.bottom + 6)) };
      }
    } catch {
      // no layout: the stylesheet places it
    }
    out.cal = {
      month: st.rtCal,
      title: monthTitle(st.rtCal),
      weeks: monthWeeks(st.rtCal),
      days,
      prev, next, prevTitle: prev ? monthTitle(prev) : "", nextTitle: next ? monthTitle(next) : "", prevShort: short(prev), nextShort: short(next),
      msg: st.rtCalMsg || "",
      at,
      // S2's opt-in inside the calendar too, so several days can be picked here (the same accepted words).
      multi: !!st.rtMulti,
      multiTog: () => L.rtMultiTog(),
      go: (m) => L.rtCalMonth(m),
      pick: (d) => L.rtCalPick(d),
      close: () => L.rtCalClose(),
      key: (e) => L.rtCalKey(e),
    };
  }
  out.opp = chosen.length ? oppTools(L, st, chosen) : null;
  if (chosen.length) {
    const km = st.rtNearKm || "1 km", near = L.rtNearOf(st, chosen), tags = dayTags(chosen.map((p) => p.day.date));
    const withR = newest(chosen).filter((p) => L.pgRepsOn(st, p.day).length);
    // Days whose points the tiles hide, and days with no report stored at all (the radar-only day): said apart.
    const without = newest(chosen).filter((p) => !L.pgRepsOn(st, p.day).length && !noReports(p.day));
    const noneStored = newest(chosen).filter((p) => noReports(p.day));
    out.near = {
      on: !!st.rtNear,
      km,
      lines: near ? nearLines(withR.map((p) => tags[p.day.date]), without.map((p) => p.day.label), km, near.count, noneStored.map((p) => p.day.label)) : [],
      tog: () => L.setState({ rtNear: !S().rtNear }),
      kmSet: (t) => L.setState({ rtNearKm: t }),
    };
  }
  return out;
}

/** A report named in the unknown-size note: its kind, its place and when it came in. */
const reportNamed = (r) => KIND_WORDS[r.kind] + " report, " + reportSize(r) + ", " + (reportPlace(r)[0] || "place not given") + ", " + reportWhen(r, currentAreaZone());

/** The New lead sheet's pin line for a storm opportunity being filed (UX review 13, Proposed). */
export const OPP_PIN_LINE = "Pinned on a building from the public index.";
/** A saved property's "Location source" from its pin (UX review 3, Proposed): the words of its pin and card. */
export function panelSource(j) {
  if (j.approximate) return APPROXIMATE_PLACE + (j.note ? " (" + j.note + ")" : "");
  if ((j.how === "census" || j.how === "nominatim") && (j.building === null || j.building === undefined)) return (j.how === "census" ? "U.S. Census Bureau address match" : "OpenStreetMap address match (Nominatim)") + ", " + STREET_NOT_MATCHED;
  if (j.how === "census") return "U.S. Census Bureau address match, on the nearest building of the public index" + (j.snapM !== null && j.snapM !== undefined ? " (" + Math.round(j.snapM) + " m away)" : "");
  if (j.how === "nominatim") return "OpenStreetMap address match (Nominatim)" + (j.snapM !== null && j.snapM !== undefined ? ", on the nearest building of the public index (" + Math.round(j.snapM) + " m away)" : "");
  return "Not recorded";
}

/** The Map key's words for the part G marks (Proposed; UX review 9, 16, 17: one phrase, "not a lead yet"). */
export const APPROX_KEY = "Dashed ring with ≈: approximate place, address not found on the map";
export const OPP_KEY = "Storm opportunity lead (blue S, made by Rooftec, not a report): a reason to look, not a lead yet";
export const OPP_RING_KEY = "Blue ring dot: a storm opportunity lead, zoomed out";
export const OPP_NUM_KEY = "Blue number: storm opportunity leads here (the gray building counts step aside while they show)";
/** The key's footnote for the step pins (UX review 9): colour is never the only sign. */
export const PIN_KEY_NOTE = "Colour is never the only sign: each step's badge has its own symbol, and its name shows when you point at a pin or move to it.";

/** The Owner's Do-not-knock line in the draft, where no door result is recorded for real buildings (Proposed). */
export const NO_DNK_HERE = "Left out: no Do not knock building, as no door result is recorded for real buildings in this draft.";

/** The rows an opportunity list shows at first, and how many more each "Show more" adds. */
export const OPP_FIRST = 10;
export const OPP_MORE = 25;

/**
 * The Storms tab's "Opportunity leads" (part G, 2026-11-29) for the days on the map, newest first: each day's count
 * line, what was left out and why, the reports whose size is unknown, "Show all on the map", and its leads in groups
 * (UX review 5: one per qualifying report, "Hail report of 1.75 in, {place}: 212 buildings within 1 km", then the radar
 * bands), each with "Show on the map" (its bounds) and "Show its buildings" (its rows, nearest first, 10 at first),
 * each row with the reason and distance, "Show on the map" and, for a person who may create leads, "File as a lead".
 * "Only in the map view" keeps the rows on screen. Null before the index has loaded, and for the General contractor.
 */
function oppTools(L, st, chosen) {
  if (!L._rtIndex || !L.rtOppOn(st)) return null;
  const S = () => L.state || {}, me = person(st.shWho), owner = me && me.role === "owner", canLead = may(st.shWho, "leads") === "do";
  const open = st.rtOppOpen || {}, inView = !!st.rtOppInView, b = st.rtView && st.rtView.bounds;
  const box = b ? [b.west, b.south, b.east, b.north] : null;
  const seen = (o) => !box || inBounds(o.at, box);
  // A row in a report's group names that report's distance only when its own nearest report of that kind is another.
  const row = (o, m, g) => ({
    key: o.key,
    title: coordWords(o.at),
    line: opportunityLine(o),
    near: m !== null && m !== undefined && g && g.report && !o.reasons.some((x) => x.reportId === g.report.id) ? "This group's report: placed " + distanceWords(m) + "." : "",
    past: o.pastJobs && o.pastJobs.length ? "Past customer: " + joinWords(o.pastJobs) + "." : "",
    show: () => L.rtOppShow(o.building, o.at),
    file: canLead ? (e) => L.rtOppFile(o, e) : null,
  });
  const days = newest(chosen).map((p) => {
    const d = L.rtOpps(p);
    if (!d) return null;
    const date = p.day.date, here = d.rows.filter(seen).length;
    const groups = groupOpportunities(d).map((g) => {
      const k = date + ":" + g.id, items = inView ? g.items.filter((x) => seen(x.o)) : g.items, n = open[k] || 0, left = items.length - n;
      return {
        id: k,
        title: groupTitle(g, reportNamedShort),
        inView: inView ? fmt(items.length) + " in the map view" : "",
        open: n > 0,
        toggle: () => L.setState({ rtOppOpen: Object.assign({}, S().rtOppOpen, { [k]: n > 0 ? 0 : OPP_FIRST }) }),
        show: () => L.rtOppFit(g.box),
        rows: n > 0 ? items.slice(0, n).map((x) => row(x.o, x.m, g)) : [],
        more: n > 0 && left > 0 ? () => L.setState({ rtOppOpen: Object.assign({}, S().rtOppOpen, { [k]: n + OPP_MORE }) }) : null,
        moreLabel: n > 0 && left > 0 ? "Show " + fmt(Math.min(OPP_MORE, left)) + " more (" + fmt(left) + " not shown)" : "",
      };
    });
    const bb = d.rows.length ? d.rows.reduce((a, o) => [Math.min(a[0], o.at[0]), Math.min(a[1], o.at[1]), Math.max(a[2], o.at[0]), Math.max(a[3], o.at[1])], [Infinity, Infinity, -Infinity, -Infinity]) : null;
    return {
      date,
      label: p.day.label,
      count: dayCountLine(d, { day: false }),
      // No door result is recorded for real buildings in the draft: the Owner's left-out count says why it is none.
      notes: [...leftOutLines(d, { owner }).map((t) => (/^Left out: 0 Do not knock/.test(t) ? NO_DNK_HERE : t)), ...unknownLines(d, reportNamed)],
      groupsNote: groups.length > 1 ? "A building can be in more than one group." : "",
      // UX review 8: a day whose leads are all off screen says so, and offers to show them.
      showAll: bb && d.rows.length ? () => L.rtOppFit(bb) : null,
      showAllLabel: "Show all " + fmt(d.rows.length) + " on the map",
      none: d.rows.length && box && !here ? noneInView(d.rows.length) : "",
      groups,
    };
  }).filter(Boolean);
  return {
    days,
    what: OPPORTUNITY_WHAT,
    address: OPPORTUNITY_NO_ADDRESS,
    precision: OPPORTUNITY_PRECISION,
    caution: OPPORTUNITY_CAUTION,
    inView,
    inViewTog: () => L.setState({ rtOppInView: !S().rtOppInView }),
    filing: canLead ? "File as a lead opens the New lead sheet with the source Storm opportunity and the storm day. In this draft the lead is kept in this browser only; in the app it is saved on the server." : "",
    off: (st.pgLay || {}).opp === false ? "Storm opportunity leads are off in Layers, so the map does not draw them." : "",
  };
}

/** A group's report, named briefly: its place and when it came in. */
const reportNamedShort = (r) => (reportPlace(r)[0] || "place not given") + ", " + reportWhen(r, currentAreaZone());
/** A day whose opportunity leads are all outside the map view (UX review 8, Proposed). */
export const noneInView = (n) => "None of this day's " + fmt(n) + (n === 1 ? " storm opportunity lead is" : " storm opportunity leads is") + " in the map view.";

/** The one pass over the board's bag: words and values for the live map (mount design §2.2). */
export function patchBag(L, v) {
  const st = L.state || {}, P = RT.packs, mode = st.rtMode, pn = L.shPanel(), lay = st.pgLay || {}, S = () => L.state || {};
  // The days on the map (S2: several by opt-in), newest first where they are named, and their report points.
  const chosen = L.rtChosen(st), shown = newest(chosen), multi = chosen.length > 1;
  const reps = L.rtReps(st, chosen), radar = L.rtRadar(chosen);
  // Whether the map draws a chosen day's radar: it has a grid, and the grids could be merged (rtRadar).
  const drawsRadar = (p) => !!(p.radarGeo || p.radar) && !radar.missingDays.includes(p.day.date);
  v.pgWrapCls = String(v.pgWrapCls || "").replace(" is-aerq", "") + " rt-live" + (mode === "failed" ? " rt-failed" : "");
  v.pgAerQ = "";

  // The Storms tab: every packed day's row under its own date, as a sample day; the radar-only day says it holds no
  // storm report (Proposed), and each day on the map reads as pressed (several, with S2).
  const onSet = new Set(chosen.map((p) => p.day.date));
  v.pgDayRows = (v.pgDayRows || []).map((r) => {
    const p = packOf(String(r.bid || "").replace(/^pg-day-/, ""));
    if (!p) return r;
    const on = onSet.has(p.day.date);
    return Object.assign({}, r, { title: r.title + SAMPLE_TAG, line: noReports(p.day) ? [NO_REPORT_STORED, p.day.radar].join(" · ") : r.line, on: on ? "true" : "false", act: on ? ROW_ON : ROW_OFF });
  });
  // S0e: the pack's own fetch dates (of the days on the map, or the default day's), said as packed for this draft,
  // never "checked" against the sample clock (which reads Nov 14, 2026). The pack holds no report archive, so that row
  // reads unavailable with its reason (R1).
  const src = chosen.length ? shown : [defaultPack()].filter(Boolean);
  const dates = (xs) => joinWords([...new Set(xs)]);
  const withRadar = src.filter((p) => p.radarGeo || p.radar);
  const fresh = [PACKED + dates(src.map((p) => p.checked.reports)), NOT_PACKED, withRadar.length ? PACKED + dates(withRadar.map((p) => p.checked.radar)) : NOT_PACKED];
  v.pgFresh = (v.pgFresh || []).map((r, i) => Object.assign({}, r, { v: fresh[i] ?? r.v }));
  if (Array.isArray(v.pgCreditRows)) {
    const flown = P.aerialDates && P.aerialDates.length ? flightWords({ dates: P.aerialDates, metresPerPixel: null }) : "";
    v.pgCreditRows = v.pgCreditRows.map((r) =>
      /^National storm reports · /.test(r.t) ? { t: "National storm reports · " + fresh[0] }
        : /^National radar mosaic · /.test(r.t) ? { t: "National radar mosaic · " + fresh[2] }
          : P.aerial && /^Federal aerial survey, flown /.test(r.t) ? { t: "Federal aerial survey, flown " + (flown || "on a date not on file") }
            : r,
    );
  }
  const K = st.pgKinds || {};
  const sizeUnknown = packedDays().some((p) => (p.day.hail && p.day.largestHailIn === null) || (noReports(p.day) && radarStored(p.day)));
  v.pgSizeNote = K.Hail && st.pgSize !== "Any size" && sizeUnknown ? "A day whose largest hail size is unknown shows under Any size only." : "";
  // The report popover: a report of any packed day. Its line names when it came in (its own date) and, as the SPC
  // daily reports are preliminary, "early report"; with several days on, its storm day too (S2, Proposed).
  let rep = null;
  for (const p of packedDays()) rep = rep || p.reports.find((r) => r.id === st.pgRep) || null;
  if (rep) v.pgRepV = Object.assign({}, v.pgRepV, { title: reportTitle(rep), line: reportLine(rep, undefined, currentAreaZone()) + (multi && rep.day ? " · storm day " + dayLabel(rep.day) : "") });

  // Layers: the pinned five, then the two the decision 2 line adds (O16, O17), both off at first.
  const row = (k, label) => ({ label, on: lay[k] === true ? "true" : "false", off: "false", dis: false, why: "", tog: () => L.setState({ pgLay: Object.assign({}, S().pgLay, { [k]: S().pgLay[k] !== true }) }) });
  // Part G: the storm opportunity leads of the days on the map, on at first.
  const onRow = (k, label) => ({ label, on: lay[k] === false ? "false" : "true", off: "false", dis: false, why: "", tog: () => L.setState({ pgLay: Object.assign({}, S().pgLay, { [k]: S().pgLay[k] === false }) }) });
  v.pgLayers = [...(v.pgLayers || []), row("warn", "Weather service warnings"), row("outlook", "Storm outlook"), ...(L.rtOppOn(Object.assign({}, st, { pgLay: Object.assign({}, lay, { opp: true }) })) ? [onRow("opp", "Storm opportunity leads")] : [])];

  // Part G's sources in the New lead sheet's list on this board.
  // A storm opportunity being filed: it counts like a lead found canvassing (D11, Carson, 2026-11-30), so the pinned role
  // rule says who it is from (a Sales person files it found by you, COM-4; anyone else, a company lead, COM-3). The
  // pin line says what the pin is, once, beside the pinned "A map pin is not a verified building match."
  const pre = st.kitLeadPrefill || {};
  if (v.kitL && Array.isArray(v.kitL.sources)) v.kitL = Object.assign({}, v.kitL, { sources: withPartGSources(v.kitL.sources, Boolean(pre.opp)) });
  if (v.kitL && pre.opp && pre.source === STORM_SOURCE) v.kitL = Object.assign({}, v.kitL, { pinDist: OPP_PIN_LINE });

  // The saved property's panel (UX review 3): where its pin came from, in the words of its pin and card.
  const pj = v.pgP && v.pgP.id && RT.packs && RT.packs.jobs ? RT.packs.jobs.jobs.find((j) => j.id === v.pgP.id) : null;
  if (pj) v.pgP = Object.assign({}, v.pgP, { draft: false, source: panelSource(pj) });

  // S1, S2 and S4 in the Storms tab (draft/storm-tools-view.ts).
  v.rtStorm = stormTools(L, st, pn, chosen);

  // The filled page's handle, pill switch and Map key (part G; draft/live-maps-view.ts): drawn always, shown by the
  // stylesheet only while the page is filled. None while the map failed (the pinned failure panel shows, unfilled).
  v.rtFill =
    mode === "failed"
      ? null
      : {
          open: L.rtListOpen(st),
          key: !!st.rtKeyOpen,
          tab: st.pgTab === "storms" ? "storms" : "props",
          listTog: () => L.rtListTog(),
          keyTog: () => L.rtKeyTog(),
          show: (t) => L.rtListShow(t),
          keyIds: ["rt-keyleg", v.pgOn ? "rt-keysleg" : "", "rt-keyfoot"].filter(Boolean).join(" "),
        };

  if (mode === "failed") {
    // T13: the pinned failure panel replaces the map area; nothing can be on a map.
    v.kitMapShow = false;
    v.pgMapDown = true;
    v.pgOn = null;
    const r = v.pgRetry;
    v.pgRetry = () => {
      if (typeof r === "function") r();
      L.rtRetry();
    };
    v.rt = null;
    return v;
  }

  // "Take it off the map" (pinned words): every day on the map comes off, with the pinned message, named for each.
  v.pgDayOff = () => {
    const now = L.rtChosen();
    if (now.length === 1) L.pgDaySet(now[0].day.date);
    else if (now.length > 1) L.setState({ pgDay: null, rtDays: [], pgMsg: offTheMap(newest(now).map((p) => p.day.label)) });
    // The pinned focus target (the tab's heading) takes no focus, so it would fall to the page: "Pick a date…" takes it.
    L.pgFocusLater("#rt-cal-b");
  };

  // S4's dots: the building points near the shown reports, while the filter is on.
  const near = L.rtNearOf(st, chosen), km = st.rtNearKm || "1 km";
  const noneStored = chosen.length && chosen.every((p) => noReports(p.day)) ? newest(chosen).map((p) => p.day.label) : [];
  const nearNote = near ? nearStatNote(km, near.reps > 0, noneStored) : "";
  // A link that asked for a day the draft does not hold: its line repeats under the map while those days stay on.
  const asked = st.rtAsked && st.rtAsked.days === chosen.map((p) => p.day.date).join(",") ? st.rtAsked.line : "";

  // The "On the map" box and the status line under the map, for the days on the map.
  if (v.pgOn && chosen.length) {
    const labels = shown.map((p) => p.day.label);
    let lines;
    // A chosen day unknown in part of its grid (−3 or another value): named with the cross-hatch (S2).
    const part = lay.radar === false ? [] : radar.unknownDays.filter((d) => !radar.missingDays.includes(d)).map((d) => ({ t: unknownPartLine(d) + "." }));
    if (!multi) {
      lines = [...part, ...(v.pgOn.lines || [])];
      if (noReports(shown[0].day)) lines.unshift({ t: noReportLine(null) });
    } else {
      lines = [
        ...shown.filter((p) => !radarStored(p.day)).map((p) => ({ t: noRadarEstimateFor(p.day.date) + "." })),
        ...part,
        ...shown.filter((p) => noReports(p.day)).map((p) => ({ t: noReportLine(p.day.label) })),
        { t: CAUTION },
      ];
      // "Place a pin for a lead on this day": a lead keeps one storm day (W10), the one put on the map last.
      if (v.pgCanLead) lines.push({ t: leadDayLine(chosen[chosen.length - 1].day.label) });
    }
    // What each day really holds on the map: its reports, and its radar only where the map draws it (S2: an unknown
    // day is never named with radar it does not have).
    const sample = sampleLine(shown.map((p) => ({ label: yearDay(p), reports: !noReports(p.day), radar: drawsRadar(p) })));
    if (sample) lines.push({ t: sample });
    v.pgOn = Object.assign({}, v.pgOn, {
      label: joinWords(labels),
      stat: stormStat(st, chosen, st.rtView, radar, [nearNote, asked].filter(Boolean).join(" ")),
      lines,
      key: stormKey(st, chosen, reps, radar),
      watch: "",
      select: "",
    });
  }

  // The map box: no drawn layer, the live words and the live controls.
  const view = st.rtView, zoom = view ? view.zoom : (L._rtOpen || HOME).zoom, band = view ? view.band : bandOf(zoom);
  const dotsOn = lay.dots !== false && !pn.offline, zb = zoomButtons(zoom);
  const tags = dayTags(shown.map((p) => p.day.date)), tag = (p) => tags[p.day.date];
  const outDay = L.rtOutlookDay(chosen);
  // K8 names only what the map draws: the radar of the days whose grid it draws (S2: no maximum silently takes in an
  // unknown day), and the reports of the days whose points show. Each unknown day is then said as the box says it.
  const drawn = shown.filter(drawsRadar), withPoints = shown.filter((p) => L.pgRepsOn(st, p.day).length);
  const radarOn = chosen.length && lay.radar !== false;
  // Part G: the job pins and the opportunity leads the map draws.
  const pinList = L._rt && L.rtPinsOn(st) ? L.rtPinsView(st) : [];
  const oppDays = L.rtOppOn(st) ? shown.map((p) => L.rtOpps(p)).filter((d) => d && d.rows.length) : [];
  const nApprox = pinList.filter((p) => p.approximate).length;
  // The visible line under the key (UX review 2, 8, 11): how many pins are approximate, how many are off this view,
  // and a day whose opportunity leads are all off it.
  const vb = view && view.bounds, inV = (at) => !vb || (at[0] >= vb.west && at[0] <= vb.east && at[1] >= vb.south && at[1] <= vb.north);
  const off = pinList.filter((p) => !inV(p.at)).length;
  const extra = [
    nApprox ? fmt(nApprox) + " of " + fmt(pinList.length) + " job pins are at an approximate place (address not found on the map)." : "",
    off ? fmt(off) + (off === 1 ? " job pin is" : " job pins are") + " outside this view." : "",
    ...oppDays.filter((d) => vb && !d.rows.some((o) => inV(o.at))).map((d) => noneInView(d.rows.length).replace("this day's", yearDay({ day: { date: d.day } }) + "'s")),
  ].filter(Boolean);
  if (extra.length && typeof v.pgIndexLine === "string") v.pgIndexLine = [v.pgIndexLine, ...extra].join(" ");
  const parts = [
    pinList.length ? fmt(pinList.length) + (pinList.length === 1 ? " job pin" : " job pins") + " by pipeline step" + (nApprox ? " (" + fmt(nApprox) + " at an approximate place)" : "") : "",
    oppDays.length ? oppDays.map((d) => fmt(d.rows.length) + " storm opportunity leads for " + tag({ day: { date: d.day } })).join(", ") : "",
    // With the filter by storm on and no report point on the map, no building is drawn: no count is given for it.
    dotsOn && L._rtIndex && !(near && !near.reps) ? (near ? fmt(near.count) + " residential buildings from the public index within " + km + " of the storm reports" : fmt(L._rtIndex.count) + " residential buildings from the public index") + (oppDays.length ? " (as dots from street zoom: their counts step aside while storm opportunity leads show)" : "") : "",
    radarOn && radar.geo && drawn.length ? (drawn.length > 1 ? "the highest radar hail estimate of " + joinWords(drawn.map(tag)) + " in three size bands, each marked with its day" : "the " + tag(drawn[0]) + " radar hail estimate in three size bands") : "",
    chosen.length && lay.reports !== false && reps.length && withPoints.length ? "the " + joinWords(withPoints.map(tag)) + " storm reports as points" + (multi ? ", each labelled with its day" : "") : "",
    lay.outlook === true && outDay ? "the " + yearDay(outDay) + " storm outlook (a forecast)" : "",
  ].filter(Boolean);
  const unknownSaid = radarOn
    ? [...shown.filter((p) => !drawsRadar(p)).map((p) => noRadarEstimateFor(p.day.date) + "."), ...radar.unknownDays.filter((d) => !radar.missingDays.includes(d)).map((d) => unknownPartLine(d) + ".")]
    : [];
  v.kitMap = Object.assign({}, v.kitMap, {
    gSty: "display:none", labels: [], dots: [], bubbles: [], leads: [], pins: [], marks: [], office: false, aerial: false,
    hailSty: "display:none", bandSty: "display:none", windSty: "display:none", dragCls: "",
    maxed: zb.maxed, minned: zb.minned,
    status: (st.kitMapV || {}).msg || statusLine(band, dotsOn && view ? view.pointsInView : 0),
    aria: liveMapLabel(dotsOn),
    summary: ["The map shows " + (parts.length ? parts.join(", ") : "the streets only") + ".", ...unknownSaid].join(" "),
    legend: liveLegend(st, chosen, reps, dotsOn, radar, { steps: [...new Set(pinList.map((p) => p.step).filter(Boolean))], approx: nApprox > 0, opps: oppDays.length > 0 }),
  });
  const noop = () => {};
  v.kitMapDown = noop;
  v.kitMapMove = noop;
  v.kitMapUp = noop;
  v.kitMapCancel = noop;
  v.kitMapIn = () => L._rt?.zoomIn();
  v.kitMapOut = () => L._rt?.zoomOut();
  v.kitMapKey = (e) => L.rtMapKey(e);

  // The rail, its panels, the building card and the notes inside the map box (draft/live-maps-view.ts).
  v.rt = mode === "ready" ? railView(L, st, pn, chosen, near) : null;
  return v;
}

/** S0g and S2 on the building card: "Storms near here" for each day on the map, or null with none on. */
function buildingStorms(L, st, id, chosen) {
  const I = L._rtIndex;
  if (!chosen.length || !I || !(id >= 0 && id < I.count)) return null;
  return cardStormLines([I.positions[2 * id], I.positions[2 * id + 1]], newest(chosen), st.pgKinds || {}, st.pgSize || "Any size", L.rtRadar(chosen).missingDays);
}

/**
 * A building's card: its storm lines and, on the days on the map, its storm opportunity leads. A building that is an
 * opportunity is titled as one, with its day (UX review 12), and its fixed line says "Not a lead yet" (UX review 18).
 */
function buildingCard(L, st, card, chosen) {
  const opps = buildingOpps(L, st, card.id, chosen);
  return { kind: "building", storms: buildingStorms(L, st, card.id, chosen), opps, title: opps.length ? "Storm opportunity lead · " + opps.map((o) => o.day).join(", ") : "" };
}

/**
 * A building's storm opportunity leads on the days on the map (part G), for its card: the day, the reasons and the
 * distance, and "File as a lead" for a person who may create leads. Empty when it has none.
 */
function buildingOpps(L, st, id, chosen) {
  if (!L.rtOppOn(st)) return [];
  const canLead = may(st.shWho, "leads") === "do";
  return newest(chosen).flatMap((p) => {
    const d = L.rtOpps(p), o = d && d.rows.find((x) => x.building === id);
    return o ? [{ key: o.key, day: p.day.label, line: opportunityLine(o), past: o.pastJobs && o.pastJobs.length ? "Past customer: " + joinWords(o.pastJobs) + "." : "", file: canLead ? (e) => L.rtOppFile(o, e) : null }] : [];
  });
}

/**
 * A job pin's card (part G): the P-number and the step the board holds now, its address, where the pin is (an
 * approximate spot says so), who is accountable and the next action (no amount), the storm-day notes of the packed days
 * on which its house met the opportunity rule (no opportunity is made for a house with an open job), and the way to the
 * job ("Open the job", the pinned job link) and, for a saved property, its pinned panel.
 */
function jobCard(L, st, id) {
  const pin = L.rtPinJobs().find((p) => p.id === id);
  if (!pin) return null;
  const j = L.kitJobOf(id) || {}, who = PEOPLE[j.accountable];
  const lines = [L.rtJobAddr(id), ...placementWords(pin)];
  if (who || j.next) lines.push([who ? "Accountable: " + who.name : "", j.next ? "Next: " + j.next + (j.due === "not set" ? " (no due date)" : j.due ? ", due " + j.due : "") : ""].filter(Boolean).join(" · "));
  for (const n of (RT.packs && RT.packs.jobs && RT.packs.jobs.notPinned) || []) if (n.why.includes(id + "'s pin")) lines.push("Also on this house: " + n.id + ", " + n.why.split(";")[0] + ".");
  const notes = [];
  if (!pin.approximate && pin.building !== null && placeRole(pin) === "open") {
    for (const p of packedDays()) {
      const d = L.rtOpps(p);
      for (const x of (d && d.leftOut.openJob) || []) if (x.jobs.includes(id)) notes.push(jobStormNote(x));
    }
  }
  const saved = L.pgProps().some((x) => x.id === id);
  return {
    kind: "job",
    title: id + " · " + stepName(pin.step),
    approximate: !!pin.approximate,
    lines,
    notes: notes.length ? [...notes.slice(0, 3), ...(notes.length > 3 ? ["And " + (notes.length - 3) + " more storm days near here."] : []), CAUTION] : [],
    href: pin.filed || !JOBS[id] ? "Project-Lead.dc.html#job=" + id : L.shJobHref(id),
    panel: saved ? (e) => L.pgSelect(id, e, false) : null,
    step: pin.step || "none",
  };
}

/** What the portal draws, from the board's own state. */
function railView(L, st, pn, chosen = [], near = null) {
  const me = person(st.shWho), role = me.role, ts = st.rtTool || INITIAL_TOOL_STATE, lay = st.pgLay || {};
  // The words follow the primary pointer (a finger taps the lasso's corners; no keys footnote), and the lasso's hint the
  // pointer that last pressed the map with it (a finger on a touchscreen laptop, a pen on a tablet).
  const model = railModel(ts, { role, panel: st.rtPanel, coarse: !!L._rtCoarse, lassoInput: st.rtLassoIn || null });
  const tool = model.options ? model.options.tool : "select";
  const done = ts.done && !ts.problem;
  let count = null;
  if (done && (tool === "lasso" || tool === "territory")) {
    // A lasso counts the buildings drawn as dots: with the filter by storm on (S4), only those near the reports. A
    // territory is an area, so it counts every building in it.
    const keep = tool === "lasso" && near ? near.keep : null;
    const key = JSON.stringify(ts.points) + (keep ? "|" + near.key : "");
    if (L._rtCountKey !== key) {
      L._rtCountKey = key;
      L._rtCount = pointsInside(L._rtIndex, ts.points, keep);
    }
    count = L._rtCount;
  }
  const notes = [];
  if (lay.warn === true) notes.push("Weather service warnings are unavailable right now. That is not the same as no warnings.");
  // The outlook is archived: it is said to be a sample, so its valid time is never read as today's forecast (R2).
  // Its labels give way to the count bubbles where those are dense, so the class and valid time are said here too.
  const outDay = L.rtOutlookDay(chosen);
  if (lay.outlook === true) notes.push("The storm outlook is a sample, packed for this draft: a " + ((outDay && outDay.outlookValid) || RT.packs.outlookValid || "forecast, valid time unknown") + ".");
  if (st.rtTiles) notes.push("Some map tiles did not load. The pins and the property list still work.");
  if (st.rtDrawFail && tool !== "select") notes.push("The drawing tools could not start on this device.");
  const card = st.rtCard;
  return {
    model,
    role,
    tool,
    count,
    done,
    pinDone: tool === "pin" && ts.done,
    pinNote: st.rtPinNote || "",
    notes,
    caption: captionWords(st, pn.offline),
    card: card && card.kind === "pin" ? { kind: "pin", note: (st.rtPins[card.i] || {}).note || "" } : card && card.kind === "job" ? jobCard(L, st, card.id) : card ? buildingCard(L, st, card, chosen) : null,
    gc: role === "gc",
    // MT5: the phone layout and its tool grid.
    phone: !!st.rtPhone,
    grid: !!st.rtGrid && !!st.rtPhone && !st.pgPin,
    gridTog: () => L.rtGridTog(),
    hide: st.rtHide || {},
    who: st.rtWho,
    heat: !!st.rtHeat,
    heatPer: st.rtHeatPer,
    choose: (t) => L.rtChoose(t),
    panel: (id) => L.rtPanelSet(id),
    // Undo corner and Finish can turn themselves off, and Cancel can close the panel: the focus goes on (rtRefocus).
    undo: () => {
      L.rtRefocus(CHIP_CANCEL);
      L._rt?.drawUndo();
    },
    finish: () => {
      L.rtRefocus(CHIP_CANCEL);
      L._rt?.drawFinish();
    },
    cancel: () => {
      L.rtRefocus(CHIP_CANCEL, RAIL_PRESSED, ".rt-toolsbtn");
      L._rt?.drawCancel();
    },
    pinNoteIn: (e) => L.setState({ rtPinNote: e && e.target ? e.target.value : "" }),
    pinSave: () => {
      const s = L.state || {}, at = (s.rtTool || INITIAL_TOOL_STATE).points[0];
      if (!at) return;
      L.rtRefocus(CHIP_CANCEL);
      L.setState({ rtPins: [...(s.rtPins || []), { at, note: String(s.rtPinNote || "").trim() }], rtPinNote: "" });
      L._rt?.clearDrawing();
      L.rtSend({ type: "consumed" });
    },
    closeCard: () => L.rtCardClose(),
    hideTog: (s) => L.setState({ rtHide: Object.assign({}, (L.state || {}).rtHide, { [s]: !((L.state || {}).rtHide || {})[s] }) }),
    whoSet: (w) => L.setState({ rtWho: w }),
    heatTog: () => L.setState({ rtHeat: !(L.state || {}).rtHeat }),
    heatPerSet: (p) => L.setState({ rtHeatPer: p }),
  };
}
