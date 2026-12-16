// The Lead page's visit sheets (sample 4): Book the visit, Reschedule it and Cancel it. Pure: no I/O of its own (a save is a function of an injected `fetch`, ./writes.ts).
// The design has no sheet for these three (the generated page's buttons are drawn, their sheets are not), so the sheet is hand written (./VisitSheet.tsx) from the kit's
// own dialog classes. The day and time the person picks are read in the JOB's time zone (a Missoula job is Mountain), never the browser's and never assumed Central, and
// the field's label names that zone. The writes, their gate and the server's revision check are ./writes.ts (bookVisit, rescheduleVisit, cancelVisit).
import type { WarningView } from "../../../lib/acknowledge";
import type { LeadHead } from "./bag";
import { stamp } from "./bag";
import { currentVisit, type Outcome, type Stale } from "./sheets";
import { t, tp } from "./words";
import { bookVisit, cancelVisit, type Done, type Fetch, type Gate, isStale, rescheduleVisit } from "./writes";

export type VisitMode = "book" | "resched" | "cancel";
export interface VisitSheet {
  mode: VisitMode | null;
  F: { when: string; reason: string };
  E: { when?: string; reason?: string };
  msg: string;
  busy: boolean;
  stale: Stale | null;
  /** The server's warnings for this save (a visit that arrived is cancelled or moved), and the fingerprints already acknowledged. */
  warnings: WarningView[];
  ack: string[];
}
export const NO_VISIT: VisitSheet = { mode: null, F: { when: "", reason: "" }, E: {}, msg: "", busy: false, stale: null, warnings: [], ack: [] };
/** What a visit save did: the shared outcomes, or the warnings the server asked to be acknowledged first (nothing was written). */
export type VisitOutcome = Outcome | { kind: "warnings"; warnings: WarningView[] };

const validZone = (z: string): string => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: z });
    return z;
  } catch {
    return "America/Chicago";
  }
};

/** The zone's plain name ("Mountain"). */
export function zoneWord(zone: string): string {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: validZone(zone), timeZoneName: "long" }).formatToParts(new Date("2026-01-15T12:00:00Z")).find((x) => x.type === "timeZoneName")?.value ?? "";
  return p.replace(/ (Standard|Daylight) Time$/, "");
}

/** The zone's offset from UTC, in milliseconds, at an instant. */
function offsetAt(ms: number, zone: string): number {
  const p = new Map(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.get("year")), Number(p.get("month")) - 1, Number(p.get("day")), Number(p.get("hour")), Number(p.get("minute")), Number(p.get("second")));
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/**
 * A typed day and time ("2026-12-16T10:00" or "2026-12-16 10:00") as the instant it names on the wall clocks of `zone`, in ISO form; null when it is not a day and time or the
 * clocks of that zone never showed it (the hour skipped when the clocks go forward).
 */
export function wallToIso(text: string, zone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec((text ?? "").trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const back = new Date(wall);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d || h > 23 || mi > 59) return null;
  const z = validZone(zone);
  let at = wall - offsetAt(wall, z);
  at = wall - offsetAt(at, z);
  return offsetAt(at, z) + at === wall ? new Date(at).toISOString() : null;
}

export const visitFields = (): VisitSheet["F"] => ({ when: "", reason: "" });

/** The sheet's title and the words of its buttons. */
export function visitWords(mode: VisitMode, busy: boolean): { title: string; go: string; offline: string } {
  return mode === "book"
    ? { title: t("Book a visit"), go: busy ? t("Booking…") : t("Book visit"), offline: t("Booking the visit needs a connection. Nothing was saved.") }
    : mode === "resched"
      ? { title: t("Reschedule the visit"), go: busy ? t("Rescheduling…") : t("Reschedule"), offline: t("Rescheduling the visit needs a connection. Nothing was saved.") }
      : { title: t("Cancel the visit"), go: busy ? t("Cancelling…") : t("Cancel the visit"), offline: t("Cancelling the visit needs a connection. Nothing was saved.") };
}

/** Validate what is typed (nothing is sent when it is wrong), then send the sheet's one write on the latest data. */
export async function saveVisit(s: VisitSheet, h: LeadHead, f: Fetch, g: Gate, zone: string, acknowledge: readonly string[] = []): Promise<VisitOutcome> {
  const mode = s.mode;
  if (!mode) return { kind: "refused", message: "" };
  const E: VisitSheet["E"] = {};
  const v = currentVisit(h);
  const at = mode === "cancel" ? null : wallToIso(s.F.when, zone);
  if (mode !== "cancel" && !at) E.when = s.F.when.trim() ? t("That day and time does not exist. Choose another.") : t("Choose the day and time of the visit.");
  if (mode === "cancel" && !s.F.reason.trim()) E.reason = t("Say why the visit is cancelled.");
  if (mode === "cancel" && s.F.reason.trim().length > 500) E.reason = t("The reason is too long.");
  if (Object.keys(E).length) return { kind: "errors", E: E as Record<string, string>, msg: "" };
  if (mode !== "book" && !v) return { kind: "refused", message: t("There is no visit to change. Reload the page.") };
  if (mode !== "book" && v && v.state === "cancelled") return { kind: "refused", message: t("There is no visit to change. Reload the page.") };
  let r: Done;
  let done: string;
  if (mode === "book") {
    r = await bookVisit(f, g, h.id, { startsAt: at! });
    done = tp("Visit booked: {1}", stamp(at!, zone));
  } else if (mode === "resched") {
    r = await rescheduleVisit(f, g, { id: v!.id, revision: v!.revision }, { startsAt: at! }, acknowledge);
    done = tp("Visit moved to {1}", stamp(at!, zone));
  } else {
    r = await cancelVisit(f, g, { id: v!.id, revision: v!.revision }, s.F.reason, acknowledge);
    done = t("Visit cancelled.");
  }
  if (r.ok) return { kind: "ok", done };
  if (!r.ok && r.warnings?.length) return { kind: "warnings", warnings: r.warnings };
  if (isStale(r)) return { kind: "stale", stale: { changedBy: r.details?.changedBy ?? null, changedAt: r.details?.changedAt ?? null } };
  return { kind: "refused", message: r.message };
}
