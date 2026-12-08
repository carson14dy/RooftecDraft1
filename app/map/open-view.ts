/**
 * Where the Maps page opens (Carson, 2026-11-30; constants.md MAP-1): at the pin a link names, else around the device's
 * location, else around the company's, at the zoom Google Maps uses for "your location". Only when the company's own
 * building is not in the pack does it open over the city. A device outside the stored area counts as unavailable: the
 * map's bounds would clamp it to an edge. Pure code; no position is kept anywhere.
 */
import { OPEN_ZOOM } from "./zoom-bands";

type Position = [number, number];
type Box = [number, number, number, number];

export type OpenView = { center: Position; zoom: number; from: "link" | "device" | "company" | "city" };

export function openView(o: { link: { at: Position } | null; device: Position | null; company: Position | null; area: Box; city: { center: Position; zoom: number } }): OpenView {
  if (o.link) return { center: o.link.at, zoom: OPEN_ZOOM, from: "link" };
  const d = o.device, a = o.area;
  if (d && Number.isFinite(d[0]) && Number.isFinite(d[1]) && d[0] >= a[0] && d[0] <= a[2] && d[1] >= a[1] && d[1] <= a[3]) return { center: d, zoom: OPEN_ZOOM, from: "device" };
  if (o.company) return { center: o.company, zoom: OPEN_ZOOM, from: "company" };
  return { center: o.city.center, zoom: o.city.zoom, from: "city" };
}
