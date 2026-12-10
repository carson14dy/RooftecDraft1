// Roof pitch text reader. Pure: no I/O, no clock.
// TypeScript copy of parse_pitch (and pitch_to_slope, deg_to_slope, slope_to_pitch) from
//   carson14dy/blender-suite, property-model-pipeline/propmodel/units.py, commit ac02c0b04daa8698e44712b9004dada4b8224325b.
// First-party code by DeYoung Technologies (Carson, 2026-12-10: "it's my file so you can copy code"); no bpy.
// The copy and the original drift independently. Differences: bad text returns null instead of raising, and a number must be finite.

const NUM = "[+-]?(?:\\d+\\.?\\d*|\\.\\d+)";
const NUM_RE = new RegExp(`^${NUM}$`);
const RATIO_RE = new RegExp(`^(${NUM})(?:/|:|in)(${NUM})$`);
const DEG_RE = new RegExp(`^(${NUM})(?:deg|°)$`);

/** "6/12" style rise per 12 to a rise/run slope. */
export const pitchToSlope = (risePer12: number): number => risePer12 / 12;
/** A rise/run slope to rise per 12. */
export const slopeToPitch = (slope: number): number => slope * 12;
export const degToSlope = (deg: number): number => Math.tan((deg * Math.PI) / 180);

/** Accepts 6, "6", "6/12", "6:12", "26.6deg", "26.6°" and returns the rise/run slope, or null for anything else. */
export function parsePitch(value: unknown): number | null {
  let slope: number | null = null;
  if (typeof value === "number") slope = pitchToSlope(value);
  else if (typeof value === "string") {
    const s = value.trim().toLowerCase().replace(/\s+/g, "");
    let m: RegExpExecArray | null;
    if ((m = DEG_RE.exec(s))) slope = degToSlope(Number(m[1]));
    else if ((m = RATIO_RE.exec(s))) slope = Number(m[2]) === 0 ? null : Number(m[1]) / Number(m[2]);
    else if (NUM_RE.test(s)) slope = pitchToSlope(Number(s));
  }
  return slope !== null && Number.isFinite(slope) ? slope : null;
}

/** Drops a trailing uncertainty such as " ± 0.05" or " +/- 0.15". */
export function stripPitchUncertainty(text: string): string {
  return text.replace(/\s*(?:±|\+\/-)\s*[\d.]+\s*$/, "").trim();
}

/** Pitch text such as "5.95/12 ± 0.05" as rise per 12 (rounded to 2 decimals), or null when it cannot be read. */
export function pitchTextToIn12(text: unknown): number | null {
  const slope = parsePitch(typeof text === "string" ? stripPitchUncertainty(text) : text);
  return slope === null ? null : Math.round(slopeToPitch(slope) * 100) / 100;
}
