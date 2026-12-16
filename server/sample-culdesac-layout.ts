import { createHash } from "node:crypto";

/**
 * Sample Court (docs/briefs/sample2-culdesac.md): the pure layout of the twelve sample homes. Scene metres from the fixture manifest
 * (x east, y north, from where the street leaves the avenue) become map points, each home becomes a house-sized rectangle, and each lot gets
 * its fictional address, its stage and its building id. No I/O: server/sample-job.ts does the writing.
 */

/** The cul-de-sac's mouth, scene (0, 0): west Missoula, inside the block the brief checked (no City address point, no structure, no parcel join). */
export const ANCHOR = { lat: 46.89825, lng: -114.081 } as const;
const METRES_PER_DEGREE = 111_320;
const FEET_PER_METRE = 3.280839895;

/** A scene position in metres (x east, y north) as a map point; longitude is scaled by the cosine of the anchor's latitude. */
export function scenePoint(x: number, y: number): { lat: number; lng: number } {
  const lat = ANCHOR.lat + y / METRES_PER_DEGREE;
  const lng = ANCHOR.lng + x / (METRES_PER_DEGREE * Math.cos((ANCHOR.lat * Math.PI) / 180));
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

export const STREET = "Sample Ct";
export const CITY = { city: "Missoula", state: "MT", postalCode: "59808" } as const;
export const LOT_COUNT = 12;
/** The lot that is the main full-replacement job (the manifest's sampleHouse). */
export const MAIN_LOT = 7;

/** Lot n is `1nn Sample Ct`: 101 to 112. */
export const lotAddressLine = (lot: number): string => `${100 + lot} ${STREET}`;
export const lotAddress = (lot: number): string => `${lotAddressLine(lot)}, ${CITY.city}, ${CITY.state} ${CITY.postalCode}`;

export type LotStage =
  | "new_lead"
  | "inspection_booked"
  | "inspected"
  | "measured"
  | "main_job"
  | "quoted"
  | "signed"
  | "in_production"
  | "come_back"
  | "completed";

/** The stage each lot shows (docs/briefs/sample2-court-projects.md: lots 1 to 6 are projects up to quoted; lot 6, the 1963 terracotta roof, is inspected because the engine has no tile system to price: it reads "quoted" only if that changes, see sample-job.ts). */
export const LOT_STAGES: Readonly<Record<number, LotStage>> = {
  1: "new_lead",
  2: "inspection_booked",
  3: "inspected",
  4: "measured",
  5: "quoted",
  6: "inspected",
  7: "main_job",
  8: "quoted",
  9: "signed",
  10: "in_production",
  11: "come_back",
  12: "completed",
};

/** House rectangle in metres: frontage (along the street) by depth (front to back), by the manifest's style. */
const HOUSE_METRES: Readonly<Record<string, { frontage: number; depth: number }>> = {
  ranch: { frontage: 18, depth: 11 },
  "two-story": { frontage: 12, depth: 10 },
  "split-level": { frontage: 15, depth: 10 },
  "raised ranch": { frontage: 14, depth: 9 },
};
export const houseSize = (style: string): { frontage: number; depth: number } => HOUSE_METRES[style] ?? { frontage: 14, depth: 10 };

/**
 * The home's footprint: a rectangle around the lot point, its front facing `facingDegrees` (a compass bearing, 0 north, 90 east). Returns a closed
 * GeoJSON Polygon ring in WGS 84 and its area in square feet.
 */
export function footprintOf(style: string, sceneX: number, sceneY: number, facingDegrees: number): { polygon: { type: "Polygon"; coordinates: number[][][] }; areaSqft: number } {
  const { frontage, depth } = houseSize(style);
  const f = (facingDegrees * Math.PI) / 180;
  // unit vectors in scene metres: toward the front (east = sin, north = cos) and along the frontage (a quarter turn clockwise)
  const front = { x: Math.sin(f), y: Math.cos(f) };
  const side = { x: Math.cos(f), y: -Math.sin(f) };
  const corner = (s: number, d: number) => {
    const p = scenePoint(sceneX + side.x * s * (frontage / 2) + front.x * d * (depth / 2), sceneY + side.y * s * (frontage / 2) + front.y * d * (depth / 2));
    return [Number(p.lng.toFixed(7)), Number(p.lat.toFixed(7))];
  };
  const ring = [corner(-1, -1), corner(-1, 1), corner(1, 1), corner(1, -1)];
  ring.push(ring[0]!);
  return { polygon: { type: "Polygon", coordinates: [ring] }, areaSqft: Math.round(frontage * depth * FEET_PER_METRE * FEET_PER_METRE) };
}

/** A fixed UUID for a name (sha-1 laid out as a version-5 UUID): the same lot always has the same source id, so a second Add finds its building. */
export function uuidFor(name: string): string {
  const h = createHash("sha1").update(`rooftec-sample:${name}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0")}${h.slice(18, 20)}-${h.slice(20, 32)}`;
}
/** A lot's building source id. Each company has its own sample buildings (migration 311), so the company is part of the name; with none, the company-free id. */
export const lotSourceId = (lot: number, companyId?: string): string => uuidFor(companyId ? `sample-court-lot-${lot}:${companyId}` : `sample-court-lot-${lot}`);
/** A photo's id from its job and file, so a second upload of the same render is the same photo. */
export const photoIdFor = (projectId: string, file: string): string => uuidFor(`photo:${projectId}:${file}`);

/** Fictional people: "<First> Sample", a 406-555-01xx phone (0121 to 0132; 0142 and 0143 belong to the main job's Sam and Sasha) and an @example.com email. */
const FIRST_NAMES = ["Alex", "Blair", "Casey", "Drew", "Ellis", "Frankie", "Sam", "Harper", "Indy", "Jordan", "Kai", "Lee"] as const;
export function lotPerson(lot: number): { name: string; phone: string; email: string } {
  const first = FIRST_NAMES[lot - 1]!;
  return { name: `${first} Sample`, phone: `406-555-01${String(20 + lot).padStart(2, "0")}`, email: `${first.toLowerCase()}.sample@example.com` };
}
