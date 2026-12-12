// A day typed the way the sheets show it (Nov 30, 2026 or 2026-11-30), as the API's "YYYY-MM-DD". Pure: no clock, no I/O.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A day typed as "Nov 30, 2026" (or "Mon Nov 30, 2026", or 2026-11-30) as the API's "YYYY-MM-DD", or null when it is not a real day. */
export function typedDay(typed: string): string | null {
  const s = String(typed ?? "").trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const m = iso ?? /^(?:[A-Za-z]{3,9},?\s+)?([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (!m) return null;
  const y = iso ? Number(m[1]) : Number(m[3]);
  const mo = iso ? Number(m[2]) - 1 : MONTHS.indexOf(m[1]!.toLowerCase());
  const d = iso ? Number(m[3]) : Number(m[2]);
  if (mo < 0 || mo > 11) return null;
  const dt = new Date(Date.UTC(y, mo, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}
