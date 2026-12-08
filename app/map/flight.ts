/**
 * The aerial photo's flight date, in words (moved out of app/map/aerial.ts on 2026-11-28 for the map toolbar; mount
 * design §6). These helpers hold no address: the static draft's aerial caption uses them without pulling in the image
 * service's address, which stays in aerial.ts. aerial.ts re-exports all of them, so the app and its tests are unchanged.
 *
 * NAIP 2023 is placed within about ±6 m: it can check an outline and its context, never a pitch (plan §5). A missing
 * date reads "unknown" on the screen (invariant 6), never a guess.
 */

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
