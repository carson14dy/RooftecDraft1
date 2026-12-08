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

// The flight-date helpers hold no address, so they live in flight.ts, where the static draft can use them without this
// file's image-service address (2026-11-28). They are re-exported here so the app and its tests are unchanged.
export { flightWords, readPhotoAnswer, readPhotoName, type PhotoFlight } from "./flight";
