import type { CityDeps, Feature } from "../../server/city-data";
import { MONTANA_SOURCES, type NamedSource } from "../../server/public-sources";

/**
 * A15c: a recorded, invented copy of the City's two layers, for tests only. Nothing here is a row of the real layers: every permit number starts
 * "SYN-", every parcel id starts "SYN-P", every owner and contractor name is invented and says SYNTHETIC, and every address is on an invented street
 * ("Example", "Sample", "Test" or "Synthetic"). tests/unit/city-no-real-rows.test.ts checks all of this. No test calls the City: the fetch below
 * answers only the addresses in SYNTHETIC_LAYERS and throws for any other.
 */

export const SYNTHETIC_PERMITS_URL = "https://synthetic.invalid/city/permits/FeatureServer/0";
export const SYNTHETIC_PARCELS_URL = "https://synthetic.invalid/city/parcels/FeatureServer/0";
export const SYNTHETIC_LAYERS = { permits: SYNTHETIC_PERMITS_URL, parcels: SYNTHETIC_PARCELS_URL } as const;

const DAY = 86_400_000;
/** 2015-01-06 00:00 UTC (a date-only value) and 2021-06-15 17:30 UTC (a time of day). */
export const DATE_ONLY_EPOCH = Date.UTC(2015, 0, 6);
export const TIMED_EPOCH = Date.UTC(2021, 5, 15, 17, 30);

export const permitNumber = (n: number) => `SYN-B-${String(n).padStart(5, "0")}`;

/**
 * A permit feature in the shape of the real layer: the field NAMES are the City's own (docs/research/city-permits.md, MR-01: OBJECTID, PERMITNUMBER,
 * PERMITTYPE, PERMITSTATUS, WORKCLASS, APPLYDATE, ISSUEDATE, FINALIZEDATE, VALUATION, DwellingUnits, MAINADDRESS, contractor_name), which are schema;
 * every value is invented. `n` makes the number.
 */
export function permitFeature(n: number, over: Record<string, unknown> = {}): Feature {
  return {
    attributes: {
      OBJECTID: n,
      PERMITNUMBER: permitNumber(n),
      PERMITTYPE: "Residential Building",
      WORKCLASS: n % 3 === 0 ? "Reshingle" : n % 3 === 1 ? "Repair" : "Remodel",
      PERMITSTATUS: "Finaled",
      MAINADDRESS: `${100 + (n % 400)} Synthetic Ave`,
      APPLYDATE: DATE_ONLY_EPOCH + (n % 700) * DAY,
      ISSUEDATE: DATE_ONLY_EPOCH + (n % 700) * DAY + DAY,
      FINALIZEDATE: TIMED_EPOCH + (n % 700) * DAY,
      VALUATION: 4000 + n,
      DwellingUnits: 1,
      contractor_name: "SYNTHETIC ROOFING COMPANY (invented)",
      SYNTHETIC_EXTRA_FIELD: `extra-${n}`,
      CONTACT_PHONE: "000-000-0000",
      ...over,
    },
    geometry: { x: -96.7 + (n % 50) * 0.0001, y: 43.55 + (n % 50) * 0.0001 },
  };
}

const ring = (x: number, y: number): number[][] => [[x, y], [x, y + 0.0002], [x + 0.0002, y + 0.0002], [x + 0.0002, y], [x, y]];

/** A parcel feature in the real layer's shape (Property/MapServer/1, MR-22): keyed by TAG, with the owner fields; invented values. */
export function parcelFeature(n: number, over: Record<string, unknown> = {}): Feature {
  return {
    attributes: {
      OBJECTID: n,
      TAG: `SYN-P${String(n).padStart(5, "0")}`,
      COUNTYID: `ZZ-${n}`,
      COUNTY: "Synthetic",
      LEGAL: `LOT ${n} BLOCK 1 SYNTHETIC ADDITION`,
      FORM_SIGNEDBY: "SYNTHETIC STAFF NAME",
      FORM_COMMENTS: "synthetic comment",
      OWNNAME1: `SYNTHETIC OWNER ONE ${n}`,
      OWNNAME2: `SYNTHETIC OWNER TWO ${n}`,
      OWNADDRESS: `${n} Example Mailing Rd`,
      OWNCITY: "Samplecity",
      OWNSTATE: "ZZ",
      OWNZIP: "00000",
      OWNZIP2: "0000",
      OWNEROCCSTATUS: n % 2 === 0 ? "Owner Occupied" : "Not Owner Occupied",
      OWNER_EMAIL: "owner@example.invalid",
      ...over,
    },
    geometry: { rings: [ring(-96.7 + (n % 50) * 0.001, 43.55)] },
  };
}

export const syntheticPermits = (count: number): Feature[] => Array.from({ length: count }, (_, i) => permitFeature(i + 1));
export const syntheticParcels = (count: number): Feature[] => Array.from({ length: count }, (_, i) => parcelFeature(i + 1));

export interface RecordedLayers {
  deps: CityDeps;
  /** Every request the app made, in order. */
  requests: string[];
  permits: Feature[];
  parcels: Feature[];
  /** Page requests that answer before the next one fails with a 503, once; then it answers again. Null: none fails. */
  failAfterQueries: number | null;
  /** While true every request fails as an outage. */
  outage: boolean;
  /** The layer's last edit date, epoch milliseconds. */
  lastEdit: number;
}

/** A fetch that answers from invented layers, the way an ArcGIS feature service pages: resultOffset, resultRecordCount, exceededTransferLimit. */
export function recordedLayers(permits: Feature[], parcels: Feature[]): RecordedLayers {
  const state: RecordedLayers = {
    requests: [],
    permits,
    parcels,
    failAfterQueries: null,
    outage: false,
    lastEdit: Date.UTC(2026, 10, 20),
    deps: { region: "us-sd-sioux-falls", layers: SYNTHETIC_LAYERS, fetch: undefined as unknown as typeof fetch },
  };
  state.deps.fetch = (async (input: unknown) => {
    const url = String(input);
    state.requests.push(url);
    const layer = url.startsWith(SYNTHETIC_PERMITS_URL) ? "permits" : url.startsWith(SYNTHETIC_PARCELS_URL) ? "parcels" : null;
    if (!layer) throw new Error(`a test reached outside the recorded layers: ${url}`);
    if (state.outage) throw new Error("synthetic outage");
    const u = new URL(url);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (!u.pathname.endsWith("/query")) return json({ name: layer, editingInfo: { lastEditDate: state.lastEdit } });
    if (state.failAfterQueries === 0) {
      state.failAfterQueries = null;
      return new Response("unavailable", { status: 503 });
    }
    if (state.failAfterQueries !== null) state.failAfterQueries -= 1;
    // A15d: the lookup for one permit asks by its number or by the street number of an address (named fields only).
    const where = u.searchParams.get("where") ?? "";
    const byNumber = /^PERMITNUMBER = '(.*)'$/.exec(where)?.[1]?.replace(/''/g, "'");
    const byHouse = /^UPPER\(MAINADDRESS\) LIKE '([A-Z0-9-]+) %' AND UPPER\(MAINADDRESS\) LIKE '%([A-Z0-9]+)%'$/.exec(where)?.slice(1);
    if (layer === "permits" && (byNumber !== undefined || byHouse !== undefined)) {
      if (u.searchParams.get("outFields") === "*") throw new Error("the lookup asks for named fields only");
      const hit = state.permits.filter((f) => (byNumber !== undefined ? f.attributes!.PERMITNUMBER === byNumber : ((a) => a.startsWith(`${byHouse![0]} `) && a.includes(byHouse![1]!))(String(f.attributes!.MAINADDRESS ?? "").toUpperCase())));
      const cap = Math.min(Number(u.searchParams.get("resultRecordCount") ?? 1000), 1000);
      return json({ features: hit.slice(0, cap), exceededTransferLimit: hit.length > cap });
    }
    // In OBJECTID order, from the first row after `OBJECTID > n` when the request names one (the app never pages by offset).
    const after = /^OBJECTID > (\d+)$/.exec(u.searchParams.get("where") ?? "")?.[1];
    const all = (layer === "permits" ? state.permits : state.parcels)
      .filter((f) => after === undefined || Number(f.attributes!.OBJECTID) > Number(after))
      .sort((x, y) => Number(x.attributes!.OBJECTID) - Number(y.attributes!.OBJECTID));
    const count = Math.min(Number(u.searchParams.get("resultRecordCount") ?? 1000), 1000);
    return json({ features: all.slice(0, count), exceededTransferLimit: count < all.length });
  }) as typeof fetch;
  return state;
}

// ---------- A60d: invented Missoula layers, shaped like the two Montana services (named fields only) ----------

export const SYNTHETIC_MT_PERMITS_URL = "https://synthetic.invalid/mt/permits/FeatureServer/0";
export const SYNTHETIC_MT_PARCELS_URL = "https://synthetic.invalid/mt/parcels/MapServer/1";

/** A Missoula permit feature: the service's field names, invented values. The extra fields are ones the app never names; they must never be stored. */
export function missoulaPermitFeature(n: number, over: Record<string, unknown> = {}): Feature {
  return {
    attributes: {
      OBJECTID: n,
      RecordID: permitNumber(n),
      B1_PER_TYPE: "Roofing",
      RecordStatus: "Final",
      RecordStatusDate: TIMED_EPOCH + (n % 700) * DAY,
      ApplicationDate: DATE_ONLY_EPOCH + (n % 700) * DAY,
      Address: `${100 + (n % 400)} Synthetic Ave`,
      DescriptionOfWork: "SYNTHETIC free text, call 000-000-0000",
      ContactEmail: "someone@example.invalid",
      ...over,
    },
    geometry: { x: -113.99 + (n % 50) * 0.0001, y: 46.87 + (n % 50) * 0.0001 },
  };
}

/** A Montana parcel feature: the service's field names, invented values; its mailing fields are ones the app never names. `at` places the outline. */
export function missoulaParcelFeature(n: number, over: Record<string, unknown> = {}, at: { x: number; y: number } = { x: -113.99 + (n % 50) * 0.001, y: 46.87 }): Feature {
  return {
    attributes: {
      OBJECTID: n,
      PARCELID: `SYN-MT-P${String(n).padStart(5, "0")}`,
      CountyName: "Synthetic",
      AddressLine1: `${n} Example Rd`,
      CityStateZip: "Samplecity ZZ 00000",
      OwnerName: `SYNTHETIC MT OWNER ${n}`,
      OwnerAddress1: `${n} Example Mailing Rd`,
      CareOfTaxpayer: "SYNTHETIC CARE OF",
      ...over,
    },
    geometry: { rings: [ring(at.x, at.y)] },
  };
}

/** A Missoula permit source that asks the invented address instead of the real one (and no service filter), for a test that serves it itself. */
export const missoulaPermitSource = (url: string, where?: string): NamedSource => ({ ...MONTANA_SOURCES["us-mt-missoula"].permits, url, where });
export const missoulaParcelSource = (url: string): NamedSource => ({ ...MONTANA_SOURCES["us-mt-missoula"].parcels, url });

export interface MissoulaLayers {
  deps: CityDeps;
  /** Every request the app made to the invented Missoula services, in order. */
  requests: string[];
  permits: Feature[];
  parcels: Feature[];
}

/**
 * The Sioux Falls recorded layers plus two invented Montana services, served the way ArcGIS does: the service filter and the OBJECTID keyset are
 * read from `where`, the box from `geometry`, and a request that names no fields, or "*", throws. The Montana sources keep their real fields and
 * mappers; only the addresses are invented.
 */
export function withMissoula(sf: RecordedLayers, permits: Feature[], parcels: Feature[]): MissoulaLayers {
  const state: MissoulaLayers = { deps: sf.deps, requests: [], permits, parcels };
  const sfFetch = sf.deps.fetch;
  sf.deps.regions = {
    "us-mt-missoula": {
      permits: missoulaPermitSource(SYNTHETIC_MT_PERMITS_URL, MONTANA_SOURCES["us-mt-missoula"].permits.where),
      parcels: missoulaParcelSource(SYNTHETIC_MT_PARCELS_URL),
    },
  };
  sf.deps.fetch = (async (input: unknown, init?: unknown) => {
    const url = String(input);
    const layer = url.startsWith(SYNTHETIC_MT_PERMITS_URL) ? "permits" : url.startsWith(SYNTHETIC_MT_PARCELS_URL) ? "parcels" : null;
    if (!layer) return sfFetch(input as never, init as never);
    state.requests.push(url);
    const u = new URL(url);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (!u.pathname.endsWith("/query")) return json({ name: layer });
    const fields = u.searchParams.get("outFields") ?? "";
    if (!fields || fields === "*") throw new Error("a Montana source asks for named fields only");
    const where = u.searchParams.get("where") ?? "";
    const after = /OBJECTID > (\d+)/.exec(where)?.[1];
    const roofingOnly = /B1_PER_TYPE = 'Roofing'/.test(where);
    const box = u.searchParams.get("geometry")?.split(",").map(Number);
    const hit = (layer === "permits" ? state.permits : state.parcels)
      .filter((f) => after === undefined || Number(f.attributes!.OBJECTID) > Number(after))
      .filter((f) => !roofingOnly || f.attributes!.B1_PER_TYPE === "Roofing")
      .filter((f) => {
        if (!box) return true;
        const [x, y] = f.geometry!.rings![0]![0]!;
        return x! >= box[0]! && x! <= box[2]! && y! >= box[1]! && y! <= box[3]!;
      })
      .sort((p, q) => Number(p.attributes!.OBJECTID) - Number(q.attributes!.OBJECTID));
    const count = Math.min(Number(u.searchParams.get("resultRecordCount") ?? 1000), 1000);
    return json({ features: hit.slice(0, count), exceededTransferLimit: count < hit.length });
  }) as typeof fetch;
  return state;
}
