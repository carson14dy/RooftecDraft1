import { CITY_CREDIT } from "./permit-tag";

/**
 * A41 Maps, T1: the map's layer sources as plain data (docs/briefs/a41-maps.md, "The layer-source seam").
 * Shape from storm-atlas e969d5e / Storm Atlas 6a338b0 data/property-map-sources.txt and data/map-credits.txt (layer list with credits);
 * it is a shape, not copied code.
 *
 * Pure: no I/O and no server types. The server wraps these descriptors with who may read them (server/map/layers.ts).
 * Every source names its fields (never "*"), and a layer carries no owner name, mailing address or contractor name: those stay
 * behind the City views by role (A15c). Each credit line equals the map's own credit line (app/map/credits.ts) where the two overlap.
 */

export type MapLayerKind = "points" | "outlines" | "storm" | "reference";
export type MapLayerStatus = "live" | "not imported";
/** The permission action that reads the source. The server checks it with can(). */
export type MapLayerRights = "property.read" | "storm.read" | "city.read";

export interface MapLayerSource {
  id: string;
  title: string;
  kind: MapLayerKind;
  /** The fields the source is asked for, by name. Never "*". */
  fields: readonly string[];
  /** The credit line its licence asks for, word for word. */
  credit: string;
  rights: MapLayerRights;
  status: MapLayerStatus;
}

export const MAP_STORM_COMBINED_CREDIT = "Source: NOAA/NWS Storm Prediction Center; NOAA MRMS. Not endorsed by NOAA.";
export const MAP_COMPANY_CREDIT = "Your company's own records. No outside source.";
export const STORM_ATLAS_PLACEHOLDER_CREDIT = "Storm Atlas data import: not imported. Credit line set when the data is imported (open item).";

/** The order the layers list in. */
export const MAP_LAYER_SOURCES: readonly MapLayerSource[] = [
  {
    id: "basemap",
    title: "Street map",
    kind: "reference",
    fields: ["rendered tiles"],
    credit: "OpenFreeMap · © OpenMapTiles.org · © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright)",
    rights: "property.read",
    status: "live",
  },
  {
    id: "aerial",
    title: "Aerial photo (display only)",
    kind: "reference",
    fields: ["name", "resolution"],
    credit: "Aerial photo: USDA NAIP 2023",
    rights: "property.read",
    status: "live",
  },
  {
    id: "buildings",
    title: "Buildings",
    kind: "outlines",
    fields: ["id", "residential", "occupancy", "primary_use", "secondary_use", "sq_feet", "image_date", "location", "footprint"],
    credit: "Buildings: USA Structures, ORNL / FEMA (CC BY 4.0)",
    rights: "property.read",
    status: "live",
  },
  {
    id: "storm-reports",
    title: "Storm reports",
    kind: "storm",
    fields: ["id", "source", "kind", "occurred_at", "magnitude", "unit", "f_scale", "location", "end_location", "place", "county", "state", "office", "preliminary"],
    credit: "Storm reports: NOAA/NWS SPC",
    rights: "storm.read",
    status: "live",
  },
  {
    id: "storm-radar",
    title: "Radar hail estimates",
    kind: "storm",
    fields: ["valid_at", "storm_day", "file_key", "north", "west", "rows", "cols", "di", "dj", "values_mm", "max_mm", "fetched_at"],
    credit: "Radar hail: derived from NOAA MRMS. Not endorsed by NOAA.",
    rights: "storm.read",
    status: "live",
  },
  {
    id: "city-permits",
    title: "City building permits",
    kind: "points",
    fields: [
      "permit_number", "object_id", "permit_type", "work_class", "status", "address", "valuation", "dwelling_units",
      "applied_ms", "issued_ms", "finalized_ms", "lat", "lon", "description", "data_as_of", "source_line",
    ],
    credit: CITY_CREDIT,
    rights: "city.read",
    status: "live",
  },
  {
    id: "city-parcels",
    title: "City parcels",
    kind: "outlines",
    fields: ["object_id", "parcel_id", "address", "outline", "data_as_of", "source_line"],
    credit: CITY_CREDIT,
    rights: "city.read",
    status: "live",
  },
  {
    id: "properties",
    title: "Properties and jobs",
    kind: "points",
    fields: ["id", "address_line", "unit", "city", "state", "postal_code", "lat", "lng", "location_source", "location_label", "open_projects"],
    credit: MAP_COMPANY_CREDIT,
    rights: "property.read",
    status: "live",
  },
  {
    id: "storm-atlas",
    title: "Storm Atlas hail footprints",
    kind: "storm",
    fields: ["storm_day", "hail_size", "lat", "lon"],
    credit: STORM_ATLAS_PLACEHOLDER_CREDIT,
    rights: "storm.read",
    status: "not imported",
  },
];
