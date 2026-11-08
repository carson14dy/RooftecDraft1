/**
 * The shared building index in words (MX1; docs/plan/map-storm-expansion.md §4.1, §5 rule 3). Pure code.
 *
 * A dot is an index entry: a structure from USA Structures with the source's own class, size and imagery date. It is
 * never a lead, never a damage claim, and never a verified address: the index holds no address at all until a cleared
 * source or a contractor supplies one. A footprint may be a garage or a duplex; one parcel may hold several structures
 * and one structure several units. The words below say so instead of filling the gap.
 */

export const BUILDING_INDEX_WORDS = {
  notALead: "A dot is a building from a public index, not a lead and not a damage report.",
  noAddress: "No address in the index yet: the free address data for Sioux Falls is the City's, not yet cleared.",
  incomplete: "The building index is incomplete until its coverage is checked; place a pin for anything missing.",
  footprint: "The outline is the source's footprint of the structure, not a roof outline or a measurement.",
} as const;

/** How the source checked the building's class (its VAL_METHOD), as a reader would want it said. */
export function classCheckWords(validation: string | null): string {
  switch (validation) {
    case "Manual":
      return "class checked by hand at the source";
    case "Spatial Intersect":
      return "class taken from an overlapping parcel record";
    case "Automated":
      return "class set automatically";
    case "Unverified":
      return "class not verified";
    default:
      return "how the class was checked is not given";
  }
}

/** The source's use for the building, never more certain than the source: "Single family dwelling (source's class)". */
export function useWords(occupancy: string | null, primaryUse: string | null): string {
  const use = primaryUse ?? occupancy;
  if (!use || use === "Unclassified") return "Use not classified by the source";
  return `${use.replace(/\s*-\s*/g, "-").replace(/^./, (c) => c.toUpperCase())} (source's class)`;
}

/** Square feet as the source measured the footprint, never as roof area. */
export function sizeWords(sqFeet: number | null): string {
  return sqFeet === null ? "Footprint size not given" : `Footprint about ${sqFeet.toLocaleString("en-US")} sq ft (not roof area)`;
}

/** How a company's own property relates to an index building. */
export type PropertyMatch = "linked" | "inside_footprint" | "within_15_m" | "none";

export function matchWords(match: PropertyMatch): string {
  if (match === "linked") return "Your property was started from this building";
  if (match === "inside_footprint") return "Your property's pin sits inside this building's footprint";
  if (match === "within_15_m") return "Your property's pin is within 15 m of this building: check it is the same one";
  return "None of your properties is at this building";
}
