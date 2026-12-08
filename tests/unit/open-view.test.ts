// Where the map opens (Carson, 2026-11-30): around the device's location, else the company's, at the zoom Google Maps
// uses for "your location" (constants.md MAP-1). A pure rule (app/map/open-view.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { openView } from "../../app/map/open-view";
import { OPEN_ZOOM } from "../../app/map/zoom-bands";

const AREA: [number, number, number, number] = [-97.05, 43.35, -96.45, 43.75];
const CITY = { center: [-96.73, 43.545] as [number, number], zoom: 11.4 };
const COMPANY: [number, number] = [-96.82, 43.53];
const DEVICE: [number, number] = [-96.78, 43.56];
const base = { link: null, device: null, company: COMPANY, area: AREA, city: CITY };

describe("the opening view", () => {
  it("opens on the device when it is inside the stored area, at the opening zoom", () => {
    expect(openView({ ...base, device: DEVICE })).toEqual({ center: DEVICE, zoom: OPEN_ZOOM, from: "device" });
  });

  it("opens on the company with no device position, at the same zoom", () => {
    expect(openView(base)).toEqual({ center: COMPANY, zoom: OPEN_ZOOM, from: "company" });
  });

  it("treats a device outside the stored area as unavailable (the map's bounds would clamp it to an edge)", () => {
    expect(openView({ ...base, device: [-93.27, 44.98] })).toEqual({ center: COMPANY, zoom: OPEN_ZOOM, from: "company" });
    expect(openView({ ...base, device: [Number.NaN, 43.5] })).toMatchObject({ from: "company" });
  });

  it("lets a link to a pin beat the device and the company", () => {
    const link = { at: [-96.7, 43.6] as [number, number] };
    expect(openView({ ...base, link, device: DEVICE })).toEqual({ center: link.at, zoom: OPEN_ZOOM, from: "link" });
  });

  it("falls back to the city view only when the company's place is not packed", () => {
    expect(openView({ ...base, company: null })).toEqual({ center: CITY.center, zoom: CITY.zoom, from: "city" });
    expect(openView({ ...base, company: null, device: DEVICE })).toMatchObject({ from: "device" });
  });

  it("uses the zoom constants.md MAP-1 writes", () => {
    const md = readFileSync(join(process.cwd(), "docs/spec/constants.md"), "utf8");
    const row = md.split("\n").find((l) => l.startsWith("| MAP-1 |"));
    expect(row, "MAP-1 row").toBeDefined();
    const value = (row as string).split("|")[3] as string;
    expect(Number(/(?<![A-Za-z0-9.-])(\d+(?:\.\d+)?)/.exec(value)?.[1])).toBe(OPEN_ZOOM);
    expect(OPEN_ZOOM).toBe(15);
  });
});
