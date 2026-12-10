// Maps (A41b) MapHost: the portal target, the wiring into MapView (mocked), the credit lines, failure, cleanup. Node environment: the DOM is faked.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const seen: any[] = [];
vi.mock("../../app/components/MapView", () => ({
  MapView: (p: any) => {
    seen.push(p);
    return createElement("i", { "data-mapview": "1" });
  },
}));

import { findHostBox, HostBody, HostCredits, mapViewProps, MapHost, watchForFailure } from "../../app/pages/maps/MapHost";
import type { MapHostProps, StormReportRow } from "../../app/pages/maps/types";

const report: StormReportRow = { id: "r1", source: "spc", kind: "hail", occurredAt: "2026-06-01T20:00:00Z", magnitude: 1.75, unit: "in", fScale: null, lat: 43.5, lon: -96.7, endLat: null, endLon: null, place: "Sioux Falls", county: null, state: "SD", office: null, preliminary: false, stormDay: "2026-06-01" };
const credits = [
  { id: "a", title: "A", credit: "Buildings: Microsoft, ODbL." },
  { id: "b", title: "B", credit: "Storm reports: NOAA SPC, public domain." },
];
function base(over: Partial<MapHostProps> = {}): MapHostProps {
  return {
    onBuilding: vi.fn(), selectedBuildingId: null,
    layers: { dots: true, props: true, colour: false, reports: true, radar: true },
    aerial: false, reports: [report], onReport: vi.fn(), focus: null, credits, onFail: vi.fn(), ...over,
  };
}

describe("MapHost", () => {
  it("finds the board's box, or null when it is absent", () => {
    const el = {} as HTMLElement;
    expect(findHostBox({ getElementById: (id: string) => (id === "kit-map" ? el : null) })).toBe(el);
    expect(findHostBox({ getElementById: () => null })).toBeNull();
  });

  it("draws nothing before mount (server and first client render match)", () => {
    expect(renderToStaticMarkup(createElement(MapHost, base()))).toBe("");
  });

  it("a building tap gives the page the building id; a report tap its id; no point is ever picked", () => {
    const p = base();
    const v = mapViewProps(p);
    v.buildings!.onSelect({ id: "b-uuid", lat: 1, lng: 2 });
    expect(p.onBuilding).toHaveBeenCalledWith({ id: "b-uuid", lat: 1, lng: 2 });
    v.storms!.onSelectReport!("r1");
    expect(p.onReport).toHaveBeenCalledWith("r1");
    expect(v.picking).toBe(false);
    expect(v.storms!.reports).toEqual([expect.objectContaining({ id: "r1", kind: "hail", lon: -96.7 })]);
  });

  it("layers off draw nothing for reports, radar and points", () => {
    const pts = [{ id: "w", lat: 1, lng: 2, label: "1 Main", draft: false }];
    const on = mapViewProps({ ...base(), points: pts, radar: { north: 1, west: 1, rows: 1, cols: 1, di: 1, dj: 1, values: [1] } });
    expect(on.points).toHaveLength(1);
    expect(on.storms!.radar).not.toBeNull();
    const off = mapViewProps({ ...base({ layers: { dots: true, props: false, colour: false, reports: false, radar: false } }), points: pts, radar: on.storms!.radar });
    expect(off.points).toEqual([]);
    expect(off.storms!.reports).toEqual([]);
    expect(off.storms!.radar).toBeNull();
  });

  it("canvass and onView reach MapView only when given", () => {
    const none = mapViewProps(base());
    expect("canvass" in none).toBe(false);
    expect("onView" in none).toBe(false);
    const canvass = { b1: "knocked" };
    const onView = vi.fn();
    const given = mapViewProps({ ...base(), canvass, onView });
    expect(given.canvass).toBe(canvass);
    expect(given.onView).toBe(onView);
  });

  it("renders MapView and the credit lines word for word, linked to /maps/credits, opaque and absolute", () => {
    seen.length = 0;
    const html = renderToStaticMarkup(createElement(HostBody, base()));
    expect(seen).toHaveLength(1);
    for (const c of credits) expect(html).toContain(c.credit);
    expect(html).toContain('href="/maps/credits"');
    expect(html).toContain("position:absolute");
    expect(html).toContain("inset:0");
    expect(html).toContain("background:var(--well)");
    expect(html).not.toMatch(/tel:|sms:|mailto:/);
    expect(renderToStaticMarkup(createElement(HostCredits, { credits: [] }))).toBe("");
  });

  it("the credit strip is one block: each distinct line once, joined with a dot, MapView's own control hidden", () => {
    const dup = [...credits, { id: "c", title: "A again", credit: credits[0]!.credit }];
    const html = renderToStaticMarkup(createElement(HostCredits, { credits: dup }));
    expect(html.split(credits[0]!.credit)).toHaveLength(2);
    expect(html).toContain(" · ");
    expect((html.match(/<a /g) ?? []).length).toBe(1);
    expect(renderToStaticMarkup(createElement(HostBody, base()))).toContain(".maplibregl-ctrl-attrib{display:none}");
  });

  it("a MapView failure panel calls onFail once (device or style)", () => {
    let text = "The map could not start on this device. Type the pin's coordinates instead.";
    let down = false;
    const box = { querySelector: (s: string) => (s === ".map-down" ? (down ? {} : null) : { textContent: text }) } as any;
    let fire: () => void = () => {};
    const disconnect = vi.fn();
    const onFail = vi.fn();
    const stop = watchForFailure(box, onFail, (cb) => ({ observe: () => (fire = cb), disconnect }));
    expect(onFail).not.toHaveBeenCalled();
    down = true;
    fire();
    fire();
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onFail).toHaveBeenCalledWith("device");
    stop();
    expect(disconnect).toHaveBeenCalled();
    text = "The map did not load.";
    const again = vi.fn();
    watchForFailure(box, again, () => ({ observe() {}, disconnect() {} }));
    expect(again).toHaveBeenCalledWith("style");
  });

  it("unmount (the stop function) disconnects the watcher and silences it", () => {
    let down = false;
    const box = { querySelector: () => (down ? {} : null) } as any;
    let fire: () => void = () => {};
    const disconnect = vi.fn();
    const onFail = vi.fn();
    const stop = watchForFailure(box, onFail, (cb) => ({ observe: () => (fire = cb), disconnect }));
    stop();
    down = true;
    fire();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(onFail).not.toHaveBeenCalled();
  });
});
