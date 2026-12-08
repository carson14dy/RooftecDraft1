/**
 * The Maps page with the map filling the page (Carson, 2026-11-29, decision register part G: "I want the map to take up
 * all of the background to roughly the right of the line ... and rearrange the maps tabs specific buttons"; the layout
 * is the judged layout A of 2026-11-30 with its grafts, Proposed). Above the phone layout (MT5) the live map covers
 * everything right of the navigation column, top to bottom of the window, and every Maps control floats over it:
 *
 * - the app header's search and its right-hand group as two floating white bars, the app rail at the right edge;
 * - the title band (Maps, the date, New lead, the list's handle) over the list panel, both floating at the left; the
 *   band alone is a pill while the list is folded, and carries a Properties | Storms switch then;
 * - the map toolbar's rail just right of the list (under the pill while folded), Layers top right, Street | Aerial
 *   photo bottom left, zoom (+ over −) and Locate me bottom right; Full screen is not shown (the map already fills the
 *   page; the phone keeps it);
 * - the key card bottom right (a Map key button, the status line and the storm day's status always; the key, the storm
 *   key and the summary while open), the job, building or opportunity card top right under Layers; where the bottom row
 *   is too narrow (the list open below about 1050 px), the key card stacks left of the right-hand column, above Locate me;
 * - a property drawer in the list's place (its "Back to the list" returns there), the band and the list hidden under it;
 * - the credit lines (R4) always whole, right of the list.
 *
 * Pure code: the numbers here are the layout's rules, which draft/live-maps.ts turns into CSS variables for
 * draft/live-maps.css, so the stylesheet and the tests read the same values. Every value is in CSS pixels of the
 * window; the map's own left edge is `left`, so a place inside the map is `x - left`.
 */

/** The handle's names (the list panel's fold), and the key card's button. Proposed words. */
export const HIDE_THE_LIST = "Hide the list";
export const SHOW_THE_LIST = "Show the list";
export const MAP_KEY = "Map key";
/** The folded pill's switch: the two lists, by the pinned tab names. */
export const LIST_SWITCH_LABEL = "Map lists";

/** Floating parts sit 12 px apart and 12 px from the window's edges. */
export const GAP = 12;
/** The top of the floating parts, under the header's floating bars (search at y 19 to 55). */
export const TOP = 72;
/** The title band's least height (one row of 44 px controls and the date under them in the open band). */
export const BAND_MIN_H = 52;
/** A floating chip's height: 40 px buttons in the kit's 2 px segment. */
export const CHIP_H = 44;
/** The app rail: 48 px wide, 17 px from the window's right edge (its scrollbar gutter in the shell). */
export const APP_RAIL = { right: 17, width: 48 } as const;
/** Layers: top right, left of the app rail (17 + 48 + 8). */
export const LAYERS_RIGHT = 73;
/** Zoom and Locate me: the right-hand column, 17 px from the edge as the app rail. */
export const COLUMN_RIGHT = 17;
/** The key card stands left of the zoom column (17 + 44 + ... + gap), at most 360 px wide. */
export const KEY_RIGHT = 112;
export const KEY_MAX_W = 360;
/**
 * The key card is never narrower than this (adversarial check A1, 2026-11-30: with the list open below about 1100 px
 * the bottom row left it 90 to 190 px, its status lines wrapped a word a line and it climbed above the window). Where
 * the bottom row cannot give it this much, the key card stacks instead: left of the right-hand column, above Locate me.
 */
export const KEY_MIN_W = 240;
/** The rail's tools' width by mouse (measured 36; a finger's are 44, measured by draft/live-maps.ts). */
export const RAIL_W = 36;
/** Room kept left of the key card for the Street | Aerial photo tile (its 157 px and a gap). */
export const KEY_TILE_ROOM = 168;
/** With a card open, it keeps at least this share of the map's height; the open key card scrolls in what is left. */
export const CARD_MIN_SHARE = 0.45;
/** The open key card takes at most this share of the map's height; its key and storm key scroll inside (UX review 4). */
export const KEY_MAX_SHARE = 0.5;
/**
 * On a coarse pointer a pin's or mark's target is 44 px, more than it draws: the keep-clear rectangles grow by this much
 * each way, so no target reaches under the rail or a panel (UX review 8).
 */
export const COARSE_HIT_PAD = 6;
/**
 * The narrowest window the page is filled in (session choice, 2026-11-30): below it the shell's own header wraps to two
 * rows (the logo, a 320 px search and the 344 px right-hand group need about 884 px) and its columns stack, so the
 * floating bars would meet; from 601 px to here the page stays as built, and at 600 px and narrower the phone (MT5).
 */
export const FILL_MIN_WIDTH = 900;
/**
 * The shortest window the page is filled in (code review 6, 2026-11-30): the right-hand column (Locate me over the zoom
 * pair, above the credit lines) stands under the floating app rail (72 + 206 px) only from about 500 px; with room for
 * the view-as bar and a second credit line, 560. Shorter windows keep the page as built (it scrolls); short touch screens
 * are the phone layout already (MT5).
 */
export const FILL_MIN_HEIGHT = 560;
/** The media query the page is filled in (above the phone layout, which a narrower or short touch screen takes first). */
export const FILL_QUERY = `(min-width: ${FILL_MIN_WIDTH}px) and (min-height: ${FILL_MIN_HEIGHT}px)`;
/** The list is open by default at this width and wider, folded below it (judge's graft from layout B). */
export const LIST_OPEN_MIN_WIDTH = 1200;
/** The viewer's own choices (list folded or open, key card open or folded), per viewer, in this browser only. */
export const LAYOUT_KEY = "rooftec.mapsLayout.v1";

/** The list panel's width: clamp(320px, 24vw, 360px); 320 keeps a row's address on one line (UX review 13). */
export function panelWidth(vw: number): number {
  return Math.round(Math.min(360, Math.max(320, 0.24 * vw)));
}

/** Whether the list is open: the viewer's choice when made, else open at 1200 px and wider. */
export function listOpen(choice: boolean | null | undefined, vw: number): boolean {
  return typeof choice === "boolean" ? choice : vw >= LIST_OPEN_MIN_WIDTH;
}

export interface FillInput {
  /** The window's width and height. */
  vw: number;
  vh: number;
  /** The navigation column's right edge (.sv-sidecol), 180 with the sidebar, 60 with "Hide sidebar". */
  navRight: number;
  /** The list panel open, or folded to the pill. */
  open: boolean;
  /** The credit lines' measured height (about 36; two lines on storm days or narrow windows). */
  creditsH?: number;
  /** The title band's measured height (52 and up). */
  bandH?: number;
  /** The zoom pair's measured height (two 40 px buttons in the kit's segment: 86). */
  zoomH?: number;
  /**
   * Room taken at the right, added to every right-hand offset. The draft passes 0: a property drawer stands in the
   * list's place on the filled page (adversarial check A2), so nothing on the right moves for it.
   */
  drawerW?: number;
  /** The rail's tools' measured width (RAIL_W by mouse, 44 by finger). */
  railW?: number;
  /** The aerial caption's measured height while it shows (0: none); the stacked key card stops above it. */
  capH?: number;
  /**
   * The floating parts' top (TOP, 72, at least): under the header's measured bars, and under the view-as bar while an
   * Owner views as someone else (UX review 2).
   */
  top?: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface FillLayout {
  /** The map's left edge (the navigation column's right + 6); it runs to the window's right and bottom edges. */
  left: number;
  /** The list panel's width, and the floating parts' offset from the map's left edge (12 + panel + 12, or 12). */
  pw: number;
  off: number;
  /** The rail's top: with the list open, level with the band; folded, under the pill. */
  railTop: number;
  /** The key card's width, and the extra right-hand offset of an open drawer. */
  keyW: number;
  /**
   * Whether the key card stacks (the bottom row too narrow for KEY_MIN_W): left of the right-hand column, its right
   * edge on Layers', its foot above Locate me (and above the aerial caption).
   */
  stack: boolean;
  /** The aerial caption's right edge, from the window's right: left of the key card in the bottom row, or of Locate me. */
  capRight: number;
  rightX: number;
  /** The credit lines' height used for the bottom row. */
  creditsH: number;
  /** In window pixels: the map, the band (open: its top row and date), the list panel, the rail's left, Layers'
   * right edge, the bottom row's top, the zoom column, the key card's left and right, the credits' left. */
  map: Box;
  band: { left: number; top: number; width: number | null };
  list: Box | null;
  railLeft: number;
  layers: { right: number; top: number; bottom: number };
  bottomRow: number;
  zoom: { left: number; right: number; bottom: number };
  locateBottom: number;
  key: { left: number; right: number; bottom: number };
  creditsLeft: number;
}

/** The layout's rules for one window (judge.md's exact spec, above the phone layout only). */
export function fillLayout(i: FillInput): FillLayout {
  const left = Math.round(i.navRight + 6);
  const pw = panelWidth(i.vw);
  const off = i.open ? GAP + pw + GAP : GAP;
  const top = Math.max(TOP, Math.round(i.top ?? TOP));
  const bandH = Math.max(BAND_MIN_H, i.bandH ?? BAND_MIN_H);
  // Folded, the rail starts 8 px under the pill's measured foot (a finger's pill is 60 px: code review 5).
  const railTop = i.open ? top : top + bandH + 8;
  const creditsH = Math.max(0, i.creditsH ?? 36);
  const zoomH = i.zoomH ?? 86;
  const rx = Math.max(0, i.drawerW ?? 0);
  const bottomRow = i.vh - creditsH - GAP;
  const locateBottom = bottomRow - zoomH - 8;
  const rowW = i.vw - left - off - KEY_RIGHT - rx - KEY_TILE_ROOM;
  const stack = rowW < KEY_MIN_W;
  let keyW: number, key: { left: number; right: number; bottom: number };
  if (!stack) {
    keyW = Math.min(KEY_MAX_W, rowW);
    key = { left: i.vw - KEY_RIGHT - rx - keyW, right: i.vw - KEY_RIGHT - rx, bottom: bottomRow };
  } else {
    // Stacked (adversarial A1): right edge on Layers' (left of the app rail and of Locate me's column), left edge a gap
    // right of the rail, foot a gap above Locate me and above the aerial caption over the picture tile.
    const right = i.vw - LAYERS_RIGHT - rx;
    keyW = Math.max(0, Math.min(KEY_MAX_W, right - (left + off + (i.railW ?? RAIL_W)) - GAP));
    const capH = Math.max(0, i.capH ?? 0);
    const underCap = capH > 0 ? bottomRow - CHIP_H - 8 - capH - GAP : Infinity;
    key = { left: right - keyW, right, bottom: Math.min(locateBottom - CHIP_H - GAP, underCap) };
  }
  return {
    left,
    pw,
    off,
    railTop,
    keyW,
    stack,
    capRight: stack ? KEY_RIGHT + rx : KEY_RIGHT + rx + keyW + GAP,
    rightX: rx,
    creditsH,
    map: { left, top: 0, right: i.vw, bottom: i.vh },
    band: { left: left + GAP, top, width: i.open ? pw : null },
    list: i.open ? { left: left + GAP, top: top + bandH, right: left + GAP + pw, bottom: i.vh - GAP } : null,
    railLeft: left + off,
    layers: { right: i.vw - LAYERS_RIGHT - rx, top, bottom: top + CHIP_H },
    bottomRow,
    zoom: { left: i.vw - COLUMN_RIGHT - rx - CHIP_H, right: i.vw - COLUMN_RIGHT - rx, bottom: bottomRow },
    locateBottom,
    key,
    creditsLeft: left + off,
  };
}

/**
 * The card (a job's, a building's or an opportunity's) and the open key card share the right-hand side (judge's
 * graft from layout C): the card starts under Layers and stops above the key card, but keeps at least 45% of the
 * map's height; the key card then starts under the card and its key scrolls in what is left. `keyNatural` is the key
 * card's whole height (its parts unscrolled). Returns the card's most height and, with the card's height drawn
 * (`cardH`), the key card's highest top; with no card, the key card never rises above Layers' foot.
 */
export function rightSide(i: { mapH: number; creditsH: number; keyNatural: number; cardH?: number | null; floor?: number; keyBottom?: number }): { cardMax: number; keyTop: number } {
  // Layers' foot (measured: 116, or 120 with a finger's 44 px buttons), or the folded pill's (keyFloor).
  const floor = i.floor ?? TOP + CHIP_H;
  // The key card's foot: the bottom row's top, or above Locate me where it stacks (fillLayout's key.bottom).
  const foot = i.keyBottom ?? i.mapH - i.creditsH - GAP;
  // The open key card is at most half the map's height (UX review 4): its key and storm key scroll in that.
  const cap = Math.round(KEY_MAX_SHARE * i.mapH);
  const room = foot - floor - GAP - Math.min(i.keyNatural, cap);
  const cardMax = Math.max(0, Math.round(Math.max(CARD_MIN_SHARE * i.mapH, room)));
  const under = i.cardH && i.cardH > 0 ? floor + Math.min(i.cardH, cardMax) + GAP : floor;
  const keyTop = Math.max(under, foot - cap);
  return { cardMax, keyTop };
}

/**
 * The key card's highest top: Layers' foot, or the folded pill's foot plus a gap where the pill reaches over the key
 * card's left edge (a window from 900 to about 960 px with a storm day's long pill: code review 4, UX review 7).
 */
export function keyFloor(i: { layersBottom: number; keyLeft: number; pill: { right: number; bottom: number } | null }): number {
  const pill = i.pill && i.pill.right + GAP > i.keyLeft ? Math.ceil(i.pill.bottom) + GAP : 0;
  return Math.max(Math.ceil(i.layersBottom), pill);
}

/**
 * The map's padding (its centre and its fits land in the open part): right of the rail, under the header's bars,
 * left of the right-hand column (and of an open property drawer, `rightX`), above the bottom row. `railRight` is in the
 * map element's pixels.
 */
export function fillPadding(i: { railRight: number; creditsH: number; rightX?: number }): { top: number; right: number; bottom: number; left: number } {
  return { top: 60, right: 80 + Math.max(0, Math.round(i.rightX ?? 0)), bottom: Math.round(i.creditsH + 60), left: Math.max(0, Math.round(i.railRight + 8)) };
}

/**
 * A fit's own padding (MapLibre adds it to the map's padding): 24 px each way, more at the top to stand under Layers'
 * foot, and at the right to stop 12 px left of the open key card (`keyLeft`, in the map element's pixels; null while it
 * is folded). UX review 3: "Show on the map" fitted rings under the open key card and the header's right-hand group.
 */
/** The least width a fit keeps between its paddings. */
export const FIT_MIN_W = 120;
export function fitExtra(i: { pad: { top: number; right: number; bottom: number; left: number }; mapW: number; layersBottom: number; keyLeft: number | null }): { top: number; right: number; bottom: number; left: number } {
  const top = Math.max(24, Math.round(i.layersBottom + GAP - i.pad.top));
  let right = i.keyLeft === null ? 24 : Math.max(24, Math.round(i.mapW - i.keyLeft + GAP - i.pad.right));
  // A stacked key card (a narrow map) can leave the fit no room: the fit then passes under it rather than fail.
  if (i.mapW - i.pad.left - i.pad.right - 24 - right < FIT_MIN_W) right = 24;
  return { top, right, bottom: 24, left: 24 };
}

/** Rectangles grown by `pad` each way (a finger's 44 px target round a smaller drawn mark: COARSE_HIT_PAD). */
export function padRects<T extends { left: number; top: number; right: number; bottom: number }>(rects: readonly T[], pad: number): T[] {
  return rects.map((r) => ({ ...r, left: r.left - pad, top: r.top - pad, right: r.right + pad, bottom: r.bottom + pad }));
}

/** The map element's point that is the view's centre under a padding (MapLibre puts the centre there). */
export function paddedCentre(w: number, h: number, p: { top: number; right: number; bottom: number; left: number }): { x: number; y: number } {
  return { x: (p.left + w - p.right) / 2, y: (p.top + h - p.bottom) / 2 };
}

/**
 * K11 on the filled page (judge.md): the floating parts the engine keeps marks and bubbles clear of, as selectors.
 * `moveOut` are small controls: a mark beside one moves out from under it. `cover` are panels and bars: a mark or pin
 * under one stays at its point, hidden, and no count bubble shows under it. In the order draft/live-maps.ts reads them.
 */
export const FILL_MOVE_OUT = [
  '#kit-map .kit-mseg[data-rt="layers"]',
  '#kit-map .kit-mseg[data-rt="pic"]',
  '#kit-map .kit-mseg[data-rt="locate"]',
  '#kit-map .kit-mseg[data-rt="zoom"]',
  ".rt-ui > .rt-rail .rt-tools",
  ".rt-map .maplibregl-ctrl-bottom-right",
  ".rt-keyb",
] as const;
export const FILL_COVER = [
  ".sv-hd .sv-logo",
  ".sv-hd .sv-search",
  ".sv-hd .sv-hdr-r",
  ".sv-rail .sv-rbox",
  ".sv-main > .pg-head",
  ".pg-maps > .pg-left",
  ".kit-mapk > .kit-mstat",
  ".kit-mapk > .kit-mleg",
  ".pg-mapcol > p:not(.sv-vh)",
  ".pg-mapcol > .pg-sday",
  ".pg-mapcol > .pg-foot",
  ".rt-ui > .rt-side",
  ".rt-ui > .rt-right",
  ".rt-ui > .rt-cap",
  "#pg-layers",
  ".pg-pinbar",
  ".kit-drawer",
  ".sh-vab",
] as const;

/** The viewer's choices: null where none was made (the list then follows the window's width). */
export interface LayoutPrefs {
  list: boolean | null;
  key: boolean;
}

/** Reads the viewer's choices; a missing, unreadable or blocked store gives the defaults (the page renders without it). */
export function readLayoutPrefs(store: { getItem(k: string): string | null } | null | undefined): LayoutPrefs {
  const out: LayoutPrefs = { list: null, key: false };
  try {
    const raw = store ? store.getItem(LAYOUT_KEY) : null;
    const p = raw ? JSON.parse(raw) : null;
    if (p && typeof p === "object") {
      if (typeof p.list === "boolean") out.list = p.list;
      if (typeof p.key === "boolean") out.key = p.key;
    }
  } catch {
    // no store, blocked, or not JSON: the defaults
  }
  return out;
}

/** Keeps the viewer's choices; a store that throws (a private window, blocked site data) is left alone. */
export function writeLayoutPrefs(store: { setItem(k: string, v: string): void } | null | undefined, p: LayoutPrefs): void {
  try {
    store?.setItem(LAYOUT_KEY, JSON.stringify({ list: p.list, key: p.key }));
  } catch {
    // not kept: the page works the same
  }
}

/**
 * The cluster's groups by what they hold (the pinned Maps tools: Layers, Full screen or Exit full screen, Locate me), read
 * from their structure and their place, never their words, which the shell's Spanish pass rewrites (code review 1). The
 * pinned KitMap draws the picture's group (role=group, pressed buttons with no name of their own) and zoom's (role=group,
 * named buttons), then one button per tool in the pinned order: Layers (a menu), Full screen, Locate me (a dialog, or
 * "false" once asked, as Full screen's). `group`: the segment's role is group; `labelled`: its first button has an
 * aria-label; `popup`: that button's aria-haspopup; `button`: it has one (default true).
 */
export type SegKind = "pic" | "zoom" | "layers" | "full" | "locate" | "other";
export interface SegShape {
  group: boolean;
  labelled: boolean;
  popup: string | null;
  button?: boolean;
}
/** One group's kind from its structure alone: Full screen and an asked Locate me look alike ("full" then). */
export function segKind(s: SegShape): SegKind {
  if (s.button === false) return "other";
  if (s.group) return s.labelled ? "zoom" : "pic";
  if (s.popup === "menu") return "layers";
  if (s.popup === "dialog") return "locate";
  return s.popup === null || s.popup === "false" ? "full" : "other";
}
const TOOL_ORDER: readonly SegKind[] = ["layers", "full", "locate"];
/**
 * Every group's kind, keeping the kind a group was given before (`was`, its data-rt; the draft reorders the groups, so
 * their place is the pinned one only the first time). The first time (none named), the tools are named by their place
 * in the pinned order; a group drawn new later by its structure, an ambiguous one taking the tool kind not yet present.
 */
export function segKinds(segs: readonly SegShape[], was: readonly (string | null)[]): SegKind[] {
  const known = (k: string | null | undefined): k is SegKind => !!k && (["pic", "zoom", "layers", "full", "locate", "other"] as string[]).includes(k);
  const first = !was.some(known);
  let tool = 0;
  const out = segs.map((s, i): SegKind => {
    const k0 = was[i];
    if (known(k0)) return k0;
    const k = segKind(s);
    if (first && !s.group && s.button !== false) return TOOL_ORDER[tool++] ?? "other";
    return k;
  });
  // Later, Full screen and an asked Locate me look alike: a new one that reads "full" while a group already named Full
  // screen is present is Locate me.
  return out.map((k, i) => (!known(was[i]) && !first && k === "full" && was.includes("full") ? "locate" : k));
}

/**
 * The cluster's DOM order (the focus order): on the filled page Layers, Street | Aerial photo, Locate me, zoom, then
 * Full screen (hidden there); otherwise the pinned order (the phone's band reads left to right in it).
 */
export const FILL_SEG_ORDER: readonly SegKind[] = ["layers", "pic", "locate", "zoom", "full", "other"];
export const PINNED_SEG_ORDER: readonly SegKind[] = ["pic", "zoom", "layers", "full", "locate", "other"];
export function segOrder<T>(segs: readonly T[], kindOf: (s: T) => SegKind, fill: boolean): T[] {
  const order = fill ? FILL_SEG_ORDER : PINNED_SEG_ORDER;
  return segs
    .map((s, i) => ({ s, i, k: order.indexOf(kindOf(s)) }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map((x) => x.s);
}
