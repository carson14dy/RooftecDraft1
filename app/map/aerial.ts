import type { LayerSpecification, RasterSourceSpecification, StyleSpecification } from "maplibre-gl";

/**
 * The aerial view (Carson, 2026-11-08): USDA NAIP 2023 photos from the federal image service the plan names
 * (plan §5 and §23: "Use Constraints: None", credit to USDA). No key, no account, no cost.
 *
 * View only (Dec. 3): the photo sits under the street names and house numbers, nothing is traced, measured or stored
 * from it, and the app keeps no copy. Before anyone relies on it, the screen shows the flight date for the place in
 * view and asks for a check that the pin sits on the right building (Dec. 3: capture date and building match before
 * aerial viewing). NAIP is 0.6 m per pixel and placed within about ±6 m: it can check an outline and its context,
 * never a pitch (plan §5).
 */
export const NAIP_SERVICE = "https://imagery.geoplatform.gov/iipp/rest/services/NAIP/NAIP2023_CONUS/ImageServer";
export const AERIAL_LAYER_ID = "aerial-naip-2023";
/** The only fields asked of the photo catalog: each photo's name (which carries its flight date) and resolution. */
export const PHOTO_FIELDS = ["name", "resolution"] as const;

export const AERIAL_SOURCE: RasterSourceSpecification = {
  type: "raster",
  // 512-pixel images on 256-pixel tiles: NAIP's 0.6 m pixels at zoom 17 on a high-density screen.
  tiles: [`${NAIP_SERVICE}/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=jpgpng&f=image`],
  tileSize: 256,
  maxzoom: 17,
  attribution: "Aerial photo: USDA NAIP 2023",
};

/** Hidden until the viewer picks Aerial. */
export const AERIAL_LAYER: LayerSpecification = {
  id: AERIAL_LAYER_ID,
  type: "raster",
  source: AERIAL_LAYER_ID,
  layout: { visibility: "none" },
};

/**
 * The style with the aerial photo added over every drawn shape (land, roads, buildings) and under the labels that
 * follow them, so the roofs show and street names and house numbers stay on top. Liberty keeps its one-way arrows
 * among the road lines; they go under the photo with the roads.
 */
export function withAerial(style: StyleSpecification): StyleSpecification {
  const layers = [...style.layers];
  const lastShape = layers.findLastIndex((l) => l.type !== "symbol");
  layers.splice(lastShape + 1, 0, AERIAL_LAYER);
  return { ...style, sources: { ...style.sources, [AERIAL_LAYER_ID]: AERIAL_SOURCE }, layers };
}

/** The catalog query for the photos under one point: full-resolution photos only (category 1), named fields only. */
export function photoQueryUrl(at: { lat: number; lng: number }): string {
  const q = new URLSearchParams({
    where: "category=1",
    geometry: `${at.lng},${at.lat}`,
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: PHOTO_FIELDS.join(","),
    returnGeometry: "false",
    f: "json",
  });
  return `${NAIP_SERVICE}/query?${q}`;
}

export interface PhotoFlight {
  /** The flight date(s) under the point, as YYYY-MM-DD, earliest first. */
  dates: string[];
  /** Metres per pixel, when the photos say. */
  metresPerPixel: number | null;
}

/**
 * NAIP names each photo for its quarter quad, UTM zone, resolution in centimetres and flight date, then a processing
 * date: m_4309627_sw_14_060_20230919_20231127 was flown 2023-09-19 at 0.6 m. A name that does not read that way gives
 * no date; the screen then says the date is unknown (invariant 6), never a guess.
 */
export function readPhotoName(name: string): { date: string; metresPerPixel: number } | null {
  const m = /^m_\d{7}_[a-z]{2}_\d{2}_(\d{3})_(\d{4})(\d{2})(\d{2})(?:_|$)/.exec(name);
  if (!m) return null;
  const [, cm, y, mo, d] = m;
  const date = `${y}-${mo}-${d}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  return { date, metresPerPixel: Number(cm) / 100 };
}

/** The flight dates in a catalog answer; null when the answer names no readable photo. */
export function readPhotoAnswer(body: unknown): PhotoFlight | null {
  const features = (body as { features?: Array<{ attributes?: { name?: unknown } }> })?.features;
  if (!Array.isArray(features)) return null;
  const photos = features.flatMap((f) => (typeof f.attributes?.name === "string" ? [readPhotoName(f.attributes.name)] : [])).filter((p) => p !== null);
  if (photos.length === 0) return null;
  const dates = [...new Set(photos.map((p) => p.date))].sort();
  const sizes = [...new Set(photos.map((p) => p.metresPerPixel))];
  return { dates, metresPerPixel: sizes.length === 1 ? (sizes[0] ?? null) : null };
}

const LONG_DATE = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
const longDate = (date: string) => LONG_DATE.format(new Date(`${date}T00:00:00Z`));

/** "September 19, 2023", or "September 18, 2023 to September 19, 2023" where the view spans two flights. */
export function flightWords(flight: PhotoFlight): string {
  const first = flight.dates[0] ?? "";
  const last = flight.dates.at(-1) ?? first;
  return first === last ? longDate(first) : `${longDate(first)} to ${longDate(last)}`;
}
