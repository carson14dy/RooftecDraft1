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
// - the sample saved properties stay in the list and drawers with no pin on the live map;
// - a tap on a real building opens a small card inside the map box, never the sample P-101 drawer;
// - nothing drawn is stored: lasso selections, territories and note pins live in the page only;
// - the door-knock heatmap has no data in the draft; weather service warnings show their unavailable line (O16);
// - the Storm outlook layer shows the archived 2025-07-09 day-1 outlook, labelled a forecast with its valid time;
// - Locate me asks the browser only after the pinned dialog's Continue; the position is never stored or sent;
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
import { pointInRing } from "../app/map/geometry";
import { createLiveMap, MARK_MOVE_RADII, RAIL_MOVE_RADII } from "../app/map/live-map";
import { escapeStep, isGhostOfMapTap, isMapTap, needsRoom, notePinRadius, notePinReach, panClearOfStack, railKeyEvent, railModel, ringSideLengths, toolbarArrow, toolGrid, wholeRailHeight } from "../app/map/rail";
import {
  dayPassesSize, OUTSIDE_STORED_AREA_NOTE, radarKeyLines, reportLine, reportsShown, reportTitle, shortDay, STORM_KEY, windMarked, windWords,
} from "../app/map/storm-day";
import { INITIAL_TOOL_STATE, toolReducer } from "../app/map/tools";
import { bandOf, liveMapLabel, NO_BUILDING_HERE, PICK_A_BUILDING_FIRST, statusLine, zoomButtons } from "../app/map/zoom-bands";
import { BUILDING_STATUSES, may, person } from "../fixtures/canvas/registry";
import "./live-maps.css";
import { withLiveMap } from "./live-maps-view";
import { AERIAL_CITY, AERIAL_NEAR, flightAt, loadBuildings, loadPackIndex, loadPhotoIndex, loadStyle, photoIndexRead, registerPackProtocol } from "./pack-load";

/** The draft map's mode, set before the board is built (the board's constructor reads it through pageState and pgHash). */
export const RT = { mode: "drawn", packs: null };

/** The start view: Town view over the city (B5: the map opens at Town view). */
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
  RT.packs = { ...idx, hosts: { mapHost, uiHost } };
  RT.mode = webglWorks() ? "live" : "failed";
  return { Logic: liveMapsClass(Base), screen: withLiveMap(screen, RT.packs.hosts) };
}

/** Counts the building points inside a ring (the drawing's corners), with a box test first. */
export function pointsInside(index, ring) {
  if (!index || !ring || ring.length < 3) return 0;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of ring) {
    w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
  }
  const p = index.positions;
  let c = 0;
  for (let i = 0; i < index.count; i++) {
    const x = p[2 * i], y = p[2 * i + 1];
    if (x < w || x > e || y < s || y > n) continue;
    if (pointInRing([x, y], ring)) c++;
  }
  return c;
}

/** The Maps board's logic with the live map: every override names a pinned method (tests/unit/live-maps-logic.test.ts). */
export function liveMapsClass(Base) {
  return class LiveMaps extends Base {
    // ---- State and the address ----
    pageState() {
      const s = super.pageState();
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
      });
    }
    pgHash() {
      const h = super.pgHash();
      let raw = "";
      try {
        raw = String(window.location.hash || "");
      } catch {
        // no window: no address
      }
      const s = /storms=(\d{4}-\d{2}-\d{2})/.exec(raw);
      // Only the packed day exists on the live map: the drawn Nov 13 (the Dashboard's link) is not put on it.
      return Object.assign({}, h, { day: s && RT.packs && s[1] === RT.packs.day.date ? s[1] : null });
    }

    rtOk() {
      const m = (this.state || {}).rtMode;
      return m === "loading" || m === "ready";
    }

    // ---- Storm days: the packed sample day under its own date ----
    pgDayList(st) {
      const d = RT.packs.day, K = st.pgKinds || {};
      // The Period tile is not applied: the sample day is 493 days before the sample clock (session choice).
      const hail = K.Hail && d.hail > 0 && dayPassesSize(d.largestHailIn, st.pgSize || "Any size");
      const wind = K.Wind && d.wind > 0, torn = K.Tornado && d.tornado > 0;
      return hail || wind || torn ? [d] : [];
    }
    pgDayOn() {
      const st = this.state || {};
      if (!this.rtOk() || !this.shPanel().ready) return null;
      return st.pgDay && this.pgDayList(st).some((d) => d.date === st.pgDay) ? RT.packs.day : null;
    }
    pgDaySet(date) {
      const st = this.state || {}, d = RT.packs.day;
      if (date !== d.date) return;
      const on = st.pgDay !== date;
      this.setState({ pgDay: on ? date : null, pgMsg: on ? "" : d.label + " is off the map.", shPop: st.shPop === "PG-REPORT" ? null : st.shPop });
    }
    pgRepsOn(st, day) {
      if (!day || !day.sample) return super.pgRepsOn(st, day);
      return reportsShown(RT.packs.reports, st.pgKinds || {}, st.pgSize || "Any size", { largestHailIn: day.largestHailIn });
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
      return super.pgSelect(id, e, false);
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
          this._rt?.easeTo(at, Math.max(14, this._rt.zoom()));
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
      this.setState({ rtCard: null, rtCur: null });
      this._rt?.home();
    }

    // ---- Lifecycle ----
    renderVals() {
      return patchBag(this, super.renderVals());
    }
    componentDidMount() {
      super.componentDidMount();
      this.rtAttach();
      this._rtKey = (e) => this.rtKey(e);
      try {
        document.addEventListener("keydown", this._rtKey, true);
      } catch {
        // no document
      }
      // The controls' rectangles move with the window (the cluster wraps): the engine keeps the map clear of them.
      this._rtResize = () => this.rtSync();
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
    }
    componentDidUpdate(...args) {
      super.componentDidUpdate(...args);
      this.rtAttach();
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
      } catch {
        // no document
      }
      this._rtPhoneOff?.();
      this._rtCoarseOff?.();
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
      if (uiHost.parentNode !== box || (tools ? uiHost.previousSibling !== tools : uiHost !== box.firstChild)) box.insertBefore(uiHost, tools ? tools.nextSibling : box.firstChild);
      if (mapHost.parentNode !== box || mapHost.previousSibling !== uiHost) {
        box.insertBefore(mapHost, uiHost.nextSibling);
        this._rt?.resize();
      }
      // K8's summary is built in English parts that have no Spanish rows yet: the shell's Spanish pass leaves it whole,
      // in English, rather than half translated.
      const sum = box.previousElementSibling;
      if (sum && sum.classList && sum.classList.contains("sv-vh") && !sum.hasAttribute("data-sh-nw")) {
        sum.setAttribute("data-sh-nw", "");
        sum.setAttribute("lang", "en");
      }
      const g = this.kitMapGeo(this.state || {}), top = (g.T || 0) + "px";
      if (mapHost.style.top !== top) mapHost.style.top = top;
      uiHost.style.setProperty("--rt-top", top);
      uiHost.style.setProperty("--rt-rail-top", ((g.tools && g.tools[3]) || 40) + 8 + "px");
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
          home: HOME,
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
      if (this._rtMeWanted) {
        this._rtMeWanted = false;
        this.pgShowMe();
      }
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
      put("layers", { dots: lay.dots !== false && !pn.offline, colour: lay.colour !== false, reports: lay.reports !== false, radar: lay.radar !== false, outlook: lay.outlook === true, warnings: lay.warn === true, heatmap: !!st.rtHeat }, (p) => L.setLayers(p));
      put("outlook", "on", () => L.setOutlook(RT.packs.outlook));
      const day = this.pgDayOn(), reps = day ? this.pgRepsOn(st, day) : [];
      put("day", day ? day.date + ":" + reps.map((r) => r.id).join(",") : "", () => L.setStormDay(day ? { day: day.date, reports: reps, radarGeo: RT.packs.radarGeo } : null));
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
      if (!(this.state || {}).rtPhone) return { rects: [cluster, hosts.uiHost.querySelector?.(".rt-tools"), credits].map(rect).filter(Boolean), cover: [], moveRadii: RAIL_MOVE_RADII, wholeOnly: !!this._rtCoarse };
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
    rtOpenCard(id, at) {
      // One sheet at a time on the phone: the card takes the place of an open panel.
      this.setState(Object.assign({ rtCard: { kind: "building", id }, rtCur: id }, (this.state || {}).rtPhone ? { rtPanel: null } : {}));
      this.rtRoom(true);
      this.kitMapSet({ msg: "" });
      const P = this._rtIndex && this._rtIndex.positions;
      this.rtPanLater(at || (P && id >= 0 && id < this._rtIndex.count ? [P[2 * id], P[2 * id + 1]] : null));
    }
    rtCardClose() {
      this.setState({ rtCard: null });
      this.pgFocusLater("#kit-map");
    }
    /** The live keyboard on #kit-map (T7), in Select only; the rail's own keys come first (rtKey). */
    rtMapKey(e) {
      const st = this.state || {}, L = this._rt;
      if (!L || st.rtMode !== "ready" || e.defaultPrevented) return;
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

const TAIL = " Check the pin is on the right building: roofs changed since then will not show.";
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

/** S0c for the sample day, with decision 9 (a)'s wind words and the stored-area note (§5.3). */
export function stormStat(st, day, reps, view) {
  const P = RT.packs, lay = st.pgLay || {}, K = st.pgKinds || {};
  const kinds = [
    K.Hail && day.hail && dayPassesSize(day.largestHailIn, st.pgSize || "Any size") ? day.hail + " hail (" + (day.largestHailIn === null ? "size unknown" : "largest " + day.largest + " reported") + ")" : "",
    K.Wind && day.wind ? day.wind + " wind" : "",
    K.Tornado && day.tornado ? day.tornado + " tornado" : "",
  ].filter(Boolean);
  const b = view && view.bounds;
  const inView = b ? P.reports.filter((r) => inBox(r, b)) : P.reports;
  let s = day.label + ": ";
  if (inView.length) {
    const bits = [];
    const hail = reps.filter((r) => r.kind === "hail" && (!b || inBox(r, b))).length;
    bits.push(lay.reports === false ? "report points are off in Layers" : hail + " hail report" + (hail === 1 ? "" : "s") + " shown as points");
    // Decision 9 (a): the wind reports in view, as hail is counted, with every unknown speed said (windWords).
    const wind = reps.filter((r) => r.kind === "wind" && (!b || inBox(r, b)));
    if (K.Wind && wind.length && lay.reports !== false) bits.push(wind.length + " wind report" + (wind.length === 1 ? "" : "s") + ", " + windWords(wind) + ", shown as " + (wind.length === 1 ? "a point" : "points"));
    s += bits.join("; ") + ". ";
    s += lay.radar === false ? "Radar estimates are off in Layers." : P.radarGeo ? "Radar hail estimates are shaded in three size bands." : "";
  } else {
    const radarIn = P.radarBox && (!b || meets(P.radarBox, b));
    s += kinds.join(", ") + " stored; none of this day’s reports lies in the map area." + (/^no /i.test(day.radar) || radarIn ? "" : " Its radar estimate lies outside the map area too.");
  }
  if (view && view.outsideStoredArea) s += " " + OUTSIDE_STORED_AREA_NOTE;
  return s.trim();
}

/**
 * The Map key on the live map (K1, K5): the door statuses while building dots show (K1; Do not knock left out for the
 * GC; the pinned .is-nocol rule hides them while Canvass status colors are off), no pins or office, and the day's
 * radar lines in its own date.
 */
export function liveLegend(st, day, reps, dotsOn) {
  const lay = st.pgLay || {}, out = [], me = person(st.shWho);
  if (dotsOn) BUILDING_STATUSES.forEach((s, i) => !(me && me.role === "gc" && s === "Do not knock") && out.push({ cls: "kit-dot kit-s" + i, t: s }));
  if (day && lay.radar !== false && RT.packs.radarGeo) radarKeyLines(day.date).forEach((t, i) => out.push({ cls: "kit-hailk" + (i ? " is-b" + i : ""), t }));
  if (day && lay.reports !== false && reps.some(windMarked)) out.push({ cls: "rt-w58k", t: STORM_KEY.windMark });
  if (lay.outlook === true) out.push({ cls: "rt-olk", t: STORM_KEY.outlook });
  if ((st.rtPins || []).length) out.push({ cls: "rt-npk", t: "Note pin" });
  return out;
}

/** The Storm key for the sample day (K4, K5). */
export function stormKey(st, reps) {
  const lay = st.pgLay || {}, key = [], shown = lay.reports === false ? [] : reps;
  if (shown.some((r) => r.kind === "hail")) key.push({ cls: "pg-rk", s: "H", t: STORM_KEY.hail });
  if (shown.some((r) => r.kind === "wind" && r.magnitude !== null)) key.push({ cls: "pg-rk", s: "W", t: STORM_KEY.wind });
  if (shown.some((r) => r.kind === "wind" && r.magnitude === null)) key.push({ cls: "pg-rk", s: "W", t: STORM_KEY.windUnknown });
  if (shown.some((r) => r.kind === "tornado")) key.push({ cls: "pg-rk", s: "T", t: STORM_KEY.tornado });
  if (lay.radar !== false && RT.packs.radarGeo) key.push({ cls: "pg-nk", s: "", t: STORM_KEY.radar });
  if (lay.reports !== false || lay.radar !== false) key.push({ cls: "rt-osk", s: "", t: STORM_KEY.outsideStored });
  return key;
}

/** The one pass over the board's bag: words and values for the live map (mount design §2.2). */
export function patchBag(L, v) {
  const st = L.state || {}, P = RT.packs, mode = st.rtMode, pn = L.shPanel(), lay = st.pgLay || {}, S = () => L.state || {};
  const day = L.pgDayOn(), reps = day ? L.pgRepsOn(st, day) : [];
  v.pgWrapCls = String(v.pgWrapCls || "").replace(" is-aerq", "") + " rt-live" + (mode === "failed" ? " rt-failed" : "");
  v.pgAerQ = "";

  // The Storms tab: the sample day's row, sources and freshness from the pack.
  v.pgDayRows = (v.pgDayRows || []).map((r) =>
    r.bid === "pg-day-" + P.day.date ? Object.assign({}, r, { title: r.title + " (sample day)", on: day ? r.on : "false", act: day ? r.act : "Put it on the map" }) : r,
  );
  // S0e: the pack's own fetch dates, said as packed for this draft, never "checked" against the sample clock (which
  // reads Nov 14, 2026). The pack holds no report archive, so that row reads unavailable with its reason (R1).
  const fresh = [PACKED + P.checked.reports, NOT_PACKED, P.radarGeo ? PACKED + P.checked.radar : NOT_PACKED];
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
  v.pgSizeNote = K.Hail && st.pgSize !== "Any size" && P.day.hail && P.day.largestHailIn === null ? "A day whose largest hail size is unknown shows under Any size only." : "";
  const rep = P.reports.find((r) => r.id === st.pgRep);
  // The line names when the report came in (its own date) and, as the SPC daily reports are preliminary, "early report".
  if (rep) v.pgRepV = Object.assign({}, v.pgRepV, { title: reportTitle(rep), line: reportLine(rep) });

  // Layers: the pinned five, then the two the decision 2 line adds (O16, O17), both off at first.
  const row = (k, label) => ({ label, on: lay[k] === true ? "true" : "false", off: "false", dis: false, why: "", tog: () => L.setState({ pgLay: Object.assign({}, S().pgLay, { [k]: S().pgLay[k] !== true }) }) });
  v.pgLayers = [...(v.pgLayers || []), row("warn", "Weather service warnings"), row("outlook", "Storm outlook")];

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

  // The "On the map" box and the status line under the map, for the sample day.
  if (v.pgOn && day) {
    const year = day.date.slice(0, 4);
    v.pgOn = Object.assign({}, v.pgOn, {
      stat: stormStat(st, day, reps, st.rtView),
      lines: [...(v.pgOn.lines || []), { t: "A sample day: real reports" + (P.radarGeo ? " and radar" : "") + " for " + shortDay(day.date) + ", " + year + ", packed for this draft." }],
      key: stormKey(st, reps),
      watch: "",
      select: "",
    });
  }

  // The map box: no drawn layer, the live words and the live controls.
  const view = st.rtView, zoom = view ? view.zoom : HOME.zoom, band = view ? view.band : 0;
  const dotsOn = lay.dots !== false && !pn.offline, zb = zoomButtons(zoom), d = shortDay(P.day.date);
  const parts = [
    dotsOn && L._rtIndex ? fmt(L._rtIndex.count) + " residential buildings from the public index" : "",
    day && lay.radar !== false && P.radarGeo ? "the " + d + " radar hail estimate in three size bands" : "",
    day && lay.reports !== false && reps.length ? "the " + d + " storm reports as points" : "",
    lay.outlook === true ? "the " + d + ", " + P.day.date.slice(0, 4) + " storm outlook (a forecast)" : "",
  ].filter(Boolean);
  v.kitMap = Object.assign({}, v.kitMap, {
    gSty: "display:none", labels: [], dots: [], bubbles: [], leads: [], pins: [], marks: [], office: false, aerial: false,
    hailSty: "display:none", bandSty: "display:none", windSty: "display:none", dragCls: "",
    maxed: zb.maxed, minned: zb.minned,
    status: (st.kitMapV || {}).msg || statusLine(band, dotsOn && view ? view.pointsInView : 0),
    aria: liveMapLabel(dotsOn),
    summary: "The map shows " + (parts.length ? parts.join(", ") : "the streets only") + ".",
    legend: liveLegend(st, day, reps, dotsOn),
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
  v.rt = mode === "ready" ? railView(L, st, pn) : null;
  return v;
}

/** What the portal draws, from the board's own state. */
function railView(L, st, pn) {
  const me = person(st.shWho), role = me.role, ts = st.rtTool || INITIAL_TOOL_STATE, lay = st.pgLay || {};
  // The words follow the primary pointer (a finger taps the lasso's corners; no keys footnote), and the lasso's hint the
  // pointer that last pressed the map with it (a finger on a touchscreen laptop, a pen on a tablet).
  const model = railModel(ts, { role, panel: st.rtPanel, coarse: !!L._rtCoarse, lassoInput: st.rtLassoIn || null });
  const tool = model.options ? model.options.tool : "select";
  const done = ts.done && !ts.problem;
  let count = null;
  if (done && (tool === "lasso" || tool === "territory")) {
    const key = JSON.stringify(ts.points);
    if (L._rtCountKey !== key) {
      L._rtCountKey = key;
      L._rtCount = pointsInside(L._rtIndex, ts.points);
    }
    count = L._rtCount;
  }
  const notes = [];
  if (lay.warn === true) notes.push("Weather service warnings are unavailable right now. That is not the same as no warnings.");
  // The outlook is archived: it is said to be a sample, so its valid time is never read as today's forecast (R2).
  // Its labels give way to the count bubbles where those are dense, so the class and valid time are said here too.
  if (lay.outlook === true) notes.push("The storm outlook is a sample, packed for this draft: a " + (RT.packs.outlookValid || "forecast, valid time unknown") + ".");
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
    card: card && card.kind === "pin" ? { kind: "pin", note: (st.rtPins[card.i] || {}).note || "" } : card ? { kind: "building" } : null,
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
