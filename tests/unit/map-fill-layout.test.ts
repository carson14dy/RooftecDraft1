// The Maps page with the map filling the page (Carson, 2026-11-29, decision register part G; the judged layout A of
// 2026-11-30 with its grafts, Proposed): app/map/fill-layout.ts's rules pinned to the judge's table at 1440 x 900,
// 1280 x 720 and 1024 x 768, the right-hand side (card and key card), the map's padding, the viewer's remembered
// choices with a blocked store, the cluster's focus order, the keep-clear lists (K11), the filled page's own buttons
// (names, states, no new icon) and the stylesheet's scope (every filled-page rule under html.pg-fill, nothing in the
// phone's MT5 blocks).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  CARD_MIN_SHARE, CHIP_H, COARSE_HIT_PAD, GAP, KEY_MIN_W, LAYERS_RIGHT, FILL_COVER, FILL_MIN_HEIGHT, FILL_MIN_WIDTH, FILL_MOVE_OUT, FILL_QUERY, FILL_SEG_ORDER, fillLayout, fillPadding, fitExtra, HIDE_THE_LIST, KEY_MAX_SHARE, keyFloor, LAYOUT_KEY, listOpen, MAP_KEY,
  paddedCentre, padRects, panelWidth, PINNED_SEG_ORDER, readLayoutPrefs, rightSide, segKind, segKinds, segOrder, SHOW_THE_LIST, writeLayoutPrefs,
} from "../../app/map/fill-layout";
import { keyButton, listHandle, listSwitch } from "../../draft/live-maps-view";

const CSS = readFileSync(new URL("../../draft/live-maps.css", import.meta.url), "utf8");

describe("the filled page's layout rules (judge.md's exact spec)", () => {
  it("lays out 1440 x 900 with the list open", () => {
    const g = fillLayout({ vw: 1440, vh: 900, navRight: 180, open: true, creditsH: 36 });
    expect(g.left).toBe(186);
    expect(g.map).toEqual({ left: 186, top: 0, right: 1440, bottom: 900 });
    expect(g.band).toEqual({ left: 198, top: 72, width: 346 });
    expect(g.list).toEqual({ left: 198, top: 124, right: 544, bottom: 888 });
    expect(g.railLeft).toBe(556);
    expect(g.railTop).toBe(72);
    expect(g.layers).toEqual({ right: 1367, top: 72, bottom: 116 });
    expect(g.zoom).toEqual({ left: 1379, right: 1423, bottom: 852 });
    expect(g.key).toEqual({ left: 968, right: 1328, bottom: 852 });
    expect(g.creditsLeft).toBe(556);
  });

  it("lays out 1280 x 720 with the list open", () => {
    const g = fillLayout({ vw: 1280, vh: 720, navRight: 180, open: true, creditsH: 36 });
    expect([g.band.left, g.band.left + (g.band.width ?? 0)]).toEqual([198, 518]);
    expect(g.list?.bottom).toBe(708);
    expect(g.railLeft).toBe(530);
    expect(g.layers.right).toBe(1207);
    expect([g.zoom.left, g.zoom.right]).toEqual([1219, 1263]);
    expect([g.key.left, g.key.right]).toEqual([808, 1168]);
    expect(g.creditsLeft).toBe(530);
  });

  it("lays out 1024 x 768 folded, the rail under the pill, and open", () => {
    const f = fillLayout({ vw: 1024, vh: 768, navRight: 180, open: false, creditsH: 36 });
    expect(f.list).toBeNull();
    expect(f.band.width).toBeNull();
    expect([f.railLeft, f.railTop]).toEqual([198, 132]);
    expect(f.layers.right).toBe(951);
    expect([f.zoom.left, f.zoom.right]).toEqual([963, 1007]);
    expect([f.key.left, f.key.right]).toEqual([552, 912]);
    expect(f.creditsLeft).toBe(198);
    const o = fillLayout({ vw: 1024, vh: 768, navRight: 180, open: true, creditsH: 36 });
    // The list never narrower than 320 px (UX review 13): the rows keep their address on one line.
    expect(o.pw).toBe(320);
    // Too narrow for the bottom row (214 px): the key card stacks above Locate me, right of the rail (adversarial A1).
    expect([o.stack, o.key.left, o.key.right]).toEqual([true, 1024 - 73 - 360, 1024 - 73]);
  });

  it("follows Hide sidebar, taller credit lines, the band's height and an open property drawer", () => {
    const g = fillLayout({ vw: 1440, vh: 900, navRight: 60, open: true, creditsH: 52, bandH: 70, zoomH: 94, drawerW: 371 });
    expect(g.left).toBe(66);
    expect(g.list?.top).toBe(142);
    expect(g.bottomRow).toBe(900 - 52 - 12);
    expect(g.locateBottom).toBe(900 - 52 - 12 - 94 - 8);
    expect(g.layers.right).toBe(1440 - 73 - 371);
    expect(g.zoom.right).toBe(1440 - 17 - 371);
    // The key card narrows to what is left between the picture tile's room and the drawer.
    expect(g.keyW).toBe(1440 - 66 - 370 - 112 - 371 - 168);
  });

  it("starts the floating parts under a measured top (the view-as bar), and the folded rail under the pill's measured foot", () => {
    // Code review 5 / UX review 7: a finger's pill is 60 px tall; the rail starts 8 px under it, not at a fixed 132.
    expect(fillLayout({ vw: 1024, vh: 768, navRight: 180, open: false, bandH: 60 }).railTop).toBe(72 + 60 + 8);
    // UX review 2: the view-as bar floats at the top; everything else starts under it.
    const g = fillLayout({ vw: 1440, vh: 900, navRight: 180, open: true, top: 124 });
    expect([g.band.top, g.list?.top, g.railTop, g.layers.top, g.layers.bottom]).toEqual([124, 176, 124, 124, 168]);
    expect(fillLayout({ vw: 1440, vh: 900, navRight: 180, open: true, top: 40 }).band.top).toBe(72);
  });

  it("fills only windows tall enough for the right-hand column under the app rail (code review 6)", () => {
    // The app rail (72 + 206), Locate me (44), zoom (86) and the credit lines (48) with their gaps: about 520 px.
    expect(FILL_MIN_HEIGHT).toBeGreaterThanOrEqual(72 + 206 + 8 + 44 + 8 + 86 + 12 + 48 + 12);
    expect(FILL_QUERY).toBe(`(min-width: ${FILL_MIN_WIDTH}px) and (min-height: ${FILL_MIN_HEIGHT}px)`);
  });

  it("fills only windows wide enough for the shell's header on one row (logo, a 320 px search, the 344 px group)", () => {
    // The header's padding (12 + 16), the logo's 168 px and three 12 px gaps: about 884 px.
    expect(FILL_MIN_WIDTH).toBeGreaterThanOrEqual(12 + 168 + 12 + 320 + 12 + 344 + 16);
    expect(FILL_MIN_WIDTH).toBeLessThanOrEqual(1024);
  });

  it("sizes the list panel as clamp(320px, 24vw, 360px), and opens it by default at 1200 px and wider", () => {
    expect([panelWidth(800), panelWidth(1024), panelWidth(1280), panelWidth(1440), panelWidth(2560)]).toEqual([320, 320, 320, 346, 360]);
    expect([listOpen(null, 1199), listOpen(null, 1200), listOpen(undefined, 1440)]).toEqual([false, true, true]);
    // The viewer's own choice wins at any width.
    expect([listOpen(true, 900), listOpen(false, 1600)]).toEqual([true, false]);
  });
});

describe("the key card always has room (adversarial check A1, A2, 2026-11-30)", () => {
  it("stacks the key card left of the right-hand column, above Locate me, where the bottom row is too narrow", () => {
    // 900 x 600 with the list opened: 370 px of map right of the list, so the bottom row (picture tile, key card, zoom)
    // gave the key card 90 px and its status lines climbed above the window.
    const g = fillLayout({ vw: 900, vh: 600, navRight: 180, open: true, creditsH: 60, railW: 36 });
    expect(g.stack).toBe(true);
    expect(g.key.right).toBe(900 - LAYERS_RIGHT);
    expect(g.key.left).toBe(186 + 344 + 36 + GAP);
    expect(g.keyW).toBe(249);
    expect(g.keyW).toBeGreaterThanOrEqual(KEY_MIN_W);
    expect(g.key.bottom).toBe(g.locateBottom - CHIP_H - GAP);
    // The aerial caption keeps its place above the picture tile, now as wide as the map left of Locate me.
    expect(g.capRight).toBe(112);
    // A tall caption (120 px): the key card stops above it.
    const c = fillLayout({ vw: 900, vh: 600, navRight: 180, open: true, creditsH: 60, railW: 36, capH: 120 });
    expect(c.key.bottom).toBe(c.bottomRow - CHIP_H - 8 - 120 - GAP);
    // 1100 x 800 with the list open: the bottom row still holds a 290 px key card.
    const r = fillLayout({ vw: 1100, vh: 800, navRight: 180, open: true });
    expect([r.stack, r.keyW, r.key.bottom, r.capRight]).toEqual([false, 290, r.bottomRow, 112 + 290 + GAP]);
  });

  it("never gives the key card under 240 px, nor lets it meet the rail, the picture tile, Locate me, zoom or Layers, in any filled window", () => {
    type B = { l: number; t: number; r: number; b: number };
    const meet = (a: B, b: B) => Math.min(a.r, b.r) > Math.max(a.l, b.l) && Math.min(a.b, b.b) > Math.max(a.t, b.t);
    const bad: string[] = [];
    for (const vw of [900, 930, 960, 1000, 1024, 1060, 1100, 1199, 1200, 1280, 1366, 1440, 1920, 2560])
      for (const vh of [560, 600, 768, 900])
        for (const open of [true, false])
          for (const navRight of [180, 60])
            for (const [railW, creditsH, capH] of [[36, 36, 0], [44, 60, 0], [36, 80, 76]] as const) {
              const g = fillLayout({ vw, vh, navRight, open, railW, creditsH, capH });
              const tag = `${vw}x${vh} ${open ? "open" : "folded"} nav ${navRight} rail ${railW} credits ${creditsH} caption ${capH}`;
              const key = { l: g.key.left, t: g.layers.bottom + GAP, r: g.key.right, b: g.key.bottom };
              const rail = { l: g.railLeft, t: g.railTop, r: g.railLeft + railW, b: vh };
              const pic = { l: g.railLeft, t: g.bottomRow - CHIP_H, r: g.railLeft + 157, b: g.bottomRow };
              const cap = capH ? { l: g.railLeft, t: g.bottomRow - CHIP_H - 8 - capH, r: vw - g.capRight, b: g.bottomRow - CHIP_H - 8 } : null;
              const locate = { l: vw - 17 - 86, t: g.locateBottom - CHIP_H, r: vw - 17, b: g.locateBottom };
              const zoom = { l: g.zoom.left, t: g.bottomRow - 86, r: g.zoom.right, b: g.bottomRow };
              const layers = { l: g.layers.right - 64, t: g.layers.top, r: g.layers.right, b: g.layers.bottom };
              if (!(g.keyW >= 240)) bad.push(`${tag}: key card ${g.keyW} px`);
              if (key.b - key.t < 150) bad.push(`${tag}: key card ${key.b - key.t} px tall`);
              for (const [n, b] of Object.entries({ rail, pic, cap, locate, zoom, layers })) if (b && meet(key, b)) bad.push(`${tag}: key card meets ${n}`);
              if (cap && (meet(cap, locate) || meet(cap, zoom) || cap.r - cap.l < 150)) bad.push(`${tag}: the caption meets the right-hand column or is narrower than the picture tile`);
            }
    expect(bad).toEqual([]);
  });

  it("caps the open key card at its own foot in the stack", () => {
    // The stack's foot at 322: half the map's height (300) above it, never above Layers' foot.
    expect(rightSide({ mapH: 600, creditsH: 60, keyNatural: 900, keyBottom: 322 }).keyTop).toBe(116);
    expect(rightSide({ mapH: 900, creditsH: 36, keyNatural: 900, keyBottom: 700 }).keyTop).toBe(700 - 450);
    // A card above it: the card's room stops a gap above the key card's whole height.
    expect(rightSide({ mapH: 900, creditsH: 36, keyNatural: 100, keyBottom: 700, cardH: 600 })).toEqual({ cardMax: 700 - 116 - 12 - 100, keyTop: 116 + 472 + 12 });
  });

  it("lets a fit leave out an open key card that would leave the fit no room", () => {
    // 900 px with the list open: the stacked key card starts 12 px right of the rail.
    const pad = { top: 60, right: 80, bottom: 120, left: 388 };
    expect(fitExtra({ pad, mapW: 714, layersBottom: 116, keyLeft: 392 })).toEqual({ top: 68, right: 24, bottom: 24, left: 24 });
  });
});

describe("the right-hand side: the card and the key card (judge's graft from layout C)", () => {
  it("keeps the key card under Layers' foot with no card, and the open card at most half the map's height (UX review 4)", () => {
    expect(rightSide({ mapH: 900, creditsH: 36, keyNatural: 64 })).toEqual({ cardMax: 660, keyTop: 900 - 36 - 12 - 450 });
    expect(rightSide({ mapH: 400, creditsH: 36, keyNatural: 64, floor: 120 }).keyTop).toBe(152);
    expect(rightSide({ mapH: 300, creditsH: 36, keyNatural: 64, floor: 120 }).keyTop).toBe(120);
    expect(KEY_MAX_SHARE).toBe(0.5);
  });
  it("floors the key card under the folded pill where the pill reaches over it (code review 4, UX review 7)", () => {
    expect(keyFloor({ layersBottom: 116, keyLeft: 428, pill: { right: 560, bottom: 124 } })).toBe(136);
    expect(keyFloor({ layersBottom: 116, keyLeft: 600, pill: { right: 560, bottom: 124 } })).toBe(116);
    expect(keyFloor({ layersBottom: 116, keyLeft: 428, pill: null })).toBe(116);
  });
  it("lets a short card stand whole above the key card, which starts under it", () => {
    expect(rightSide({ mapH: 720, creditsH: 36, keyNatural: 120, cardH: 200 })).toEqual({ cardMax: 424, keyTop: 116 + 200 + 12 });
    // A short card: the key card still stops at half the map's height.
    expect(rightSide({ mapH: 720, creditsH: 36, keyNatural: 120, cardH: 100 })).toEqual({ cardMax: 424, keyTop: 720 - 36 - 12 - 360 });
  });
  it("keeps at least 45% of the map's height for a card even when the open key card is tall; the key card then scrolls", () => {
    const r = rightSide({ mapH: 720, creditsH: 36, keyNatural: 600, cardH: 500 });
    expect(r.cardMax).toBe(Math.round(CARD_MIN_SHARE * 720));
    expect(r.keyTop).toBe(116 + r.cardMax + 12);
  });
});

describe("the map's padding on the filled page", () => {
  it("keeps the centre and the fits right of the rail and above the bottom row", () => {
    expect(fillPadding({ railRight: 406, creditsH: 36 })).toEqual({ top: 60, right: 80, bottom: 96, left: 414 });
    expect(fillPadding({ railRight: 406, creditsH: 36, rightX: 371 }).right).toBe(451);
    expect(paddedCentre(1254, 900, { top: 60, right: 80, bottom: 96, left: 414 })).toEqual({ x: 794, y: 432 });
  });
  it("keeps a fit clear of Layers and of the open key card (UX review 3)", () => {
    const pad = { top: 60, right: 80, bottom: 96, left: 414 };
    // Folded key card: the 24 px each way as before, and Layers' foot on top.
    expect(fitExtra({ pad, mapW: 1254, layersBottom: 116, keyLeft: null })).toEqual({ top: 68, right: 24, bottom: 24, left: 24 });
    // Open key card at x 782 of the map: the fit stops 12 px left of it.
    expect(fitExtra({ pad, mapW: 1254, layersBottom: 116, keyLeft: 782 })).toEqual({ top: 68, right: 1254 - 782 + 12 - 80, bottom: 24, left: 24 });
  });
});

describe("the viewer's remembered choices (this browser only, never relied on)", () => {
  const store = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };
  it("reads none as the defaults, and keeps and reads back a choice", () => {
    const s = store();
    expect(readLayoutPrefs(s)).toEqual({ list: null, key: false });
    writeLayoutPrefs(s, { list: false, key: true });
    expect(s.m.get(LAYOUT_KEY)).toBe('{"list":false,"key":true}');
    expect(readLayoutPrefs(s)).toEqual({ list: false, key: true });
  });
  it("renders the defaults with a store that throws, is missing or holds something else", () => {
    const boom = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(readLayoutPrefs(boom)).toEqual({ list: null, key: false });
    expect(() => writeLayoutPrefs(boom, { list: true, key: true })).not.toThrow();
    expect(readLayoutPrefs(null)).toEqual({ list: null, key: false });
    expect(readLayoutPrefs({ getItem: () => "not json" })).toEqual({ list: null, key: false });
    expect(readLayoutPrefs({ getItem: () => '{"list":"yes","key":1}' })).toEqual({ list: null, key: false });
  });
});

describe("the cluster's groups and their focus order", () => {
  it("names each group by its structure, in any language (code review 1: the Spanish pass rewrites every word)", () => {
    // The pinned KitMap: two role=group segments (the picture's pressed buttons; zoom's named ones), then one button per
    // tool: Layers opens a menu, Locate me a dialog (or "false" once asked), Full screen no popup.
    expect(segKind({ group: true, labelled: false, popup: null })).toBe("pic");
    expect(segKind({ group: true, labelled: true, popup: null })).toBe("zoom");
    expect(segKind({ group: false, labelled: false, popup: "menu" })).toBe("layers");
    expect(segKind({ group: false, labelled: false, popup: "dialog" })).toBe("locate");
    expect(segKind({ group: false, labelled: false, popup: null })).toBe("full");
    expect(segKind({ group: false, labelled: false, popup: "false" })).toBe("full");
    expect(segKind({ group: false, labelled: false, popup: null, button: false })).toBe("other");
  });
  it("names the tools by their pinned place the first time, and keeps each group's name after the draft reorders them", () => {
    const pic = { group: true, labelled: false, popup: null }, zoom = { group: true, labelled: true, popup: null };
    // Full screen and an asked Locate me both read aria-haspopup="false" (measured in the built page).
    const layers = { group: false, labelled: false, popup: "menu" }, full = { group: false, labelled: false, popup: "false" }, asked = { group: false, labelled: false, popup: "false" };
    expect(segKinds([pic, zoom, layers, full, asked], [null, null, null, null, null])).toEqual(["pic", "zoom", "layers", "full", "locate"]);
    // Reordered (Layers, picture, Locate me, zoom, Full screen): the names stay.
    expect(segKinds([layers, pic, asked, zoom, full], ["layers", "pic", "locate", "zoom", "full"])).toEqual(["layers", "pic", "locate", "zoom", "full"]);
    // One group drawn new later: Locate me, asked, beside a named Full screen.
    expect(segKinds([layers, pic, asked, zoom, full], ["layers", "pic", null, "zoom", "full"])).toEqual(["layers", "pic", "locate", "zoom", "full"]);
    expect(segKinds([layers, pic, { ...asked, popup: "dialog" }, zoom, full], ["layers", "pic", null, "zoom", "full"])[2]).toBe("locate");
  });
  it("puts Layers, the picture, Locate me and zoom in that order on the filled page, and back in the pinned order off it", () => {
    const pinned = ["pic", "zoom", "layers", "full", "locate"] as const;
    const filled = segOrder([...pinned], (k) => k, true);
    expect(filled).toEqual(["layers", "pic", "locate", "zoom", "full"]);
    expect(segOrder(filled, (k) => k, false)).toEqual([...pinned]);
    expect(FILL_SEG_ORDER.slice(0, 4)).toEqual(["layers", "pic", "locate", "zoom"]);
    expect(PINNED_SEG_ORDER.slice(0, 5)).toEqual([...pinned]);
  });
});

describe("K11 on the filled page: what marks move out from, and what covers them", () => {
  it("moves marks out from the small floating controls", () => {
    expect([...FILL_MOVE_OUT]).toEqual([
      '#kit-map .kit-mseg[data-rt="layers"]', '#kit-map .kit-mseg[data-rt="pic"]', '#kit-map .kit-mseg[data-rt="locate"]', '#kit-map .kit-mseg[data-rt="zoom"]',
      ".rt-ui > .rt-rail .rt-tools", ".rt-map .maplibregl-ctrl-bottom-right", ".rt-keyb",
    ]);
  });
  it("hides marks under every floating bar and panel (cover)", () => {
    expect([...FILL_COVER]).toEqual([
      ".sv-hd .sv-logo", ".sv-hd .sv-search", ".sv-hd .sv-hdr-r", ".sv-rail .sv-rbox", ".sv-main > .pg-head", ".pg-maps > .pg-left",
      ".kit-mapk > .kit-mstat", ".kit-mapk > .kit-mleg", ".pg-mapcol > p:not(.sv-vh)", ".pg-mapcol > .pg-sday", ".pg-mapcol > .pg-foot",
      ".rt-ui > .rt-side", ".rt-ui > .rt-right", ".rt-ui > .rt-cap", "#pg-layers", ".pg-pinbar", ".kit-drawer", ".sh-vab",
    ]);
    // A finger's 44 px target: every rectangle grows by COARSE_HIT_PAD (UX review 8).
    expect(COARSE_HIT_PAD).toBe(6);
    expect(padRects([{ left: 10, top: 20, right: 30, bottom: 40 }], 6)).toEqual([{ left: 4, top: 14, right: 36, bottom: 46 }]);
    // No part is both.
    expect(FILL_MOVE_OUT.filter((q) => (FILL_COVER as readonly string[]).includes(q))).toEqual([]);
  });
});

describe("the filled page's own buttons (draft/live-maps-view.ts)", () => {
  const bag = (f: Record<string, unknown>) => ({ rtFill: { open: true, key: false, tab: "props", listTog() {}, keyTog() {}, show() {}, keyIds: "rt-keyleg rt-keyfoot", ...f } });
  it("names the handle by what it does, with its state, and draws the kit's chevron (no new icon, not the sidebar's)", () => {
    const open = renderToStaticMarkup(createElement("div", null, listHandle(bag({ open: true }))));
    expect(open).toContain(`aria-label="${HIDE_THE_LIST}"`);
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain('aria-controls="rt-list"');
    expect(open).toContain('<button type="button"');
    // UX review 10: not the shell's "Hide sidebar" glyph (two look-alike buttons doing different things), but the
    // kit's chevron that Map key uses too.
    expect(open).not.toContain('d="M6.5 5h11a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z"');
    expect(open).toContain('href="#kitg-right"');
    const shut = renderToStaticMarkup(createElement("div", null, listHandle(bag({ open: false }))));
    expect(shut).toContain(`aria-label="${SHOW_THE_LIST}"`);
    expect(shut).toContain('aria-expanded="false"');
  });
  it("shows the pill's Properties | Storms switch only while the list is folded, the current list pressed", () => {
    expect(renderToStaticMarkup(createElement("div", null, listSwitch(bag({ open: true }))))).toBe("<div></div>");
    const html = renderToStaticMarkup(createElement("div", null, listSwitch(bag({ open: false, tab: "storms" }))));
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Map lists"');
    expect(html).toMatch(/aria-pressed="false"[^>]*>Properties</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Storms</);
  });
  it("names Map key with its state and what it opens, with the kit's chevron", () => {
    const html = renderToStaticMarkup(createElement("div", null, keyButton(bag({ key: true }))));
    expect(html).toContain(`<span>${MAP_KEY}</span>`);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-controls="rt-keyleg rt-keyfoot"');
    expect(html).toContain('href="#kitg-right"');
    expect(renderToStaticMarkup(createElement("div", null, keyButton({ rtFill: null })))).toBe("<div></div>");
  });
});

describe("the stylesheet's scope (draft/live-maps.css)", () => {
  const section = CSS.slice(CSS.indexOf("/* ---- The filled page"));
  // The rules (selectors before each "{") of the filled page's section, with comments and @media lines taken out.
  const selectors = section
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("{")
    .slice(0, -1)
    .map((s) => s.split("}").pop()!.trim())
    .filter((s) => s && !s.startsWith("@"))
    .flatMap((s) => s.split(",").map((x) => x.trim()));

  it("puts every filled-page rule under html.pg-fill, so no other board and no phone layout is touched", () => {
    expect(section.length).toBeGreaterThan(1000);
    const own = new Set([".rt-fillhost", ".rt-lhandle", ".rt-lswitch", ".rt-keyb"]);
    const loose = selectors.filter((s) => !s.startsWith("html.pg-fill") && !own.has(s));
    expect(loose).toEqual([]);
    expect(selectors.length).toBeGreaterThan(60);
  });
  it("keeps the draft's own controls hidden off the filled page", () => {
    expect(section).toMatch(/\.rt-lhandle, \.rt-lswitch, \.rt-keyb \{ display: none \}/);
  });
  it("leaves the phone's MT5 blocks without a filled-page rule", () => {
    const before = CSS.slice(0, CSS.indexOf("/* ---- The filled page"));
    expect(before).not.toMatch(/pg-fill|pg-fold|pg-keyon/);
    // And the filled page's section opens no phone query of its own.
    expect(section).not.toMatch(/@media \(max-width: 600px\)/);
  });
  it("gives a finger 44 px chips, handle, switch, New lead and Map key", () => {
    const coarse = section.slice(section.indexOf("@media (pointer: coarse)"));
    expect(coarse).toMatch(/kit-mseg > \.kit-mbtn \{ min-width: 44px; min-height: 44px \}/);
    expect(coarse).toMatch(/\.rt-lhandle \{ width: 44px; height: 44px \}/);
    expect(coarse).toMatch(/\.rt-lsw, html\.pg-fill \.sv-main > \.pg-head #pg-newlead, html\.pg-fill \.pg-maps\.rt-live \.rt-keyb \{ min-height: 44px \}/);
  });
  it("gives Full credits a 24 px target (44 px by finger), keeps the drawer under the view-as bar, backs the logo and lets the nav scroll", () => {
    expect(section).toContain("html.pg-fill .pg-maps .rt-map .maplibregl-ctrl-attrib a { display: inline-block; min-height: 24px; line-height: 24px }");
    expect(section.slice(section.indexOf("@media (pointer: coarse)"))).toContain("html.pg-fill .pg-maps .rt-map .maplibregl-ctrl-attrib a { min-height: 44px; line-height: 44px }");
    // A property drawer stands in the list's place (adversarial A2), the band and the list hidden under it.
    expect(section).toMatch(/html\.pg-fill \.kit-drawer \{ left: calc\(var\(--rt-L, 186px\) \+ 12px\); right: auto; top: var\(--rt-top, 72px\); bottom: 12px; width: var\(--rt-pw, 346px\);/);
    expect(section).toMatch(/html\.pg-fill\.pg-drawer \.sv-main > \.pg-head, html\.pg-fill\.pg-drawer \.pg-maps\.rt-live > \.pg-left \{ visibility: hidden \}/);
    expect(section).toMatch(/html\.pg-fill body:has\(\.sv-sidecol\.is-col\) \.sv-hd \.sv-logo \{[^}]*background: var\(--white\)/);
    expect(section).toMatch(/html\.pg-fill\.pg-sidescroll \.sv-sidecol \{[^}]*overflow-y: auto/);
    expect(section).toMatch(/html\.pg-fill \.sh-vab \{ position: fixed;/);
  });
  it("never lets the key card rise above its top: its parts shrink and scroll, and it aligns safely (adversarial A1)", () => {
    expect(section).toMatch(/html\.pg-fill \.pg-maps\.rt-live > \.pg-mapcol \{[^}]*justify-content: safe flex-end;[^}]*padding: var\(--rt-keytop, 116px\) var\(--rt-keyr, 112px\) var\(--rt-keypb, 48px\) 0;/);
    expect(section).toMatch(/html\.pg-fill \.pg-maps\.rt-live \.kit-mapk > \.kit-mstat, html\.pg-fill \.pg-maps\.rt-live \.pg-mapcol > p:not\(\.sv-vh\), html\.pg-fill \.pg-maps\.rt-live \.pg-mapcol > \.pg-foot \{ flex: 0 1 auto; min-height: 20px; overflow-y: auto; overscroll-behavior: contain \}/);
    expect(section).toMatch(/\.kit-mcap\.rt-cap \{ left: var\(--rt-off, 370px\); right: var\(--rt-capr, 484px\);/);
  });
  it("hides Full screen only on the filled page, and keeps the credit lines right of the list (R4)", () => {
    expect(section).toContain('html.pg-fill #kit-map > .kit-mtools > .kit-mseg[data-rt="full"] { display: none }');
    expect(section).toMatch(/html\.pg-fill \.pg-maps \.rt-map \.maplibregl-ctrl-bottom-right \{ right: var\(--rt-crx, 0px\); max-width: calc\(100% - var\(--rt-off, 370px\) - var\(--rt-crx, 0px\)\) \}/);
  });
});
