// The Pipeline's lead work list and the board's opportunity cards (A27b), as pure functions. Opportunity leads are the open inquiries of
// GET /api/inquiries (A19); a lead job is a job in a Leads step of GET /api/pipeline. No sample text: a missing fact reads "unknown" or
// "not recorded", never a made-up value and never zero (invariant 6).
import type { ReactNode } from "react";

import { typedText } from "../../ui/runtime";
import type { PipelineRow } from "../../../server/pipeline";
import { whenText } from "../dashboard/bag";

/** One open inquiry as GET /api/inquiries sends it (the fields this page reads). */
export interface InquiryIn {
  id: string;
  addressLine: string | null;
  city: string | null;
  sourceKind: string;
  inquiryReceivedAt: string;
  /** Business minutes since it arrived; null when they cannot be worked out. */
  waitBusinessMinutes: number | null;
  revision?: number;
}

/** A wait over this many business minutes is flagged (the design's red timer). */
export const WAIT_FLAG_MINUTES = 30;
const SOURCE: Record<string, string> = { storm_opportunity: "Storm", website_form: "Website form", booking_request: "Booking" };
export const sourceLabel = (kind: string): string => SOURCE[kind] ?? "unknown";

/** "Waiting 12 min", "Waiting 1 h 5 min"; a wait that is not known reads "unknown", never 0. */
export function waitText(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes < 0) return "unknown";
  const m = Math.round(minutes);
  return m < 60 ? `Waiting ${m} min` : `Waiting ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}
export const waitRed = (minutes: number | null): boolean => minutes !== null && Number.isFinite(minutes) && minutes > WAIT_FLAG_MINUTES;

export const NO_PERSON_AVATAR = "background:#F1F4F7;color:#3B4A5A";

/** The keys the lead table's row and the board's opportunity card both read, for one inquiry. `file` is set only for a viewer who may file (lead.create). */
export function oppRow(q: InquiryIn, file: ((e: unknown) => void) | null): Record<string, unknown> {
  const lead = q.addressLine ? q.addressLine : "No address yet";
  const where = q.city ?? "";
  // The address and the city were typed: they stay as typed in Español. "No address yet" is the app's word.
  const red = waitRed(q.waitBusinessMinutes);
  const timer = q.waitBusinessMinutes !== null && Number.isFinite(q.waitBusinessMinutes) && q.waitBusinessMinutes >= 0;
  return {
    isOpp: true, isJob: false, id: "", lead: q.addressLine ? typedText(q.addressLine) : lead, where: where ? typedText(where) : "", source: sourceLabel(q.sourceKind),
    wait: waitText(q.waitBusinessMinutes), timer, noTimer: !timer, red, waitCls: "pg-wt" + (red ? " is-red" : ""),
    last: "Not recorded", visit: "Not recorded", acc: "Needs a person", ini: "?", avs: NO_PERSON_AVATAR,
    act: false, canText: false, canFile: !!file, fileAria: `File as a lead: ${lead}${where ? `, ${where}` : ""}`, file: file ?? (() => {}),
  };
}

/** "Fri Dec 11, 4:00 pm" in the company's zone; "" when it is not a time. */
export function visitText(iso: string | null | undefined, zone?: string): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return "";
  try {
    const f = (o: Intl.DateTimeFormatOptions) => at.toLocaleString("en-US", { timeZone: zone ?? "America/Chicago", ...o });
    return `${f({ weekday: "short", month: "short", day: "numeric" })}, ${f({ hour: "numeric", minute: "2-digit" }).toLowerCase()}`;
  } catch {
    return "";
  }
}

/** One job in a Leads step (legacy jobLead): its last contact and next visit come from the call log and the appointments; its source and first-reply wait have no source on the row, so they read unknown. */
export function jobLeadRow(r: PipelineRow, p: { now: Date | null; zone?: string; go: string; lead: ReactNode; acc: string; ini: string; avs: string }): Record<string, unknown> {
  const last = r.lastContactAt && p.now ? whenText(r.lastContactAt, p.now, p.zone) : "";
  return {
    isOpp: false, isJob: true, id: r.jobNumber, lead: p.lead, go: p.go, source: "unknown", wait: "unknown", timer: false, noTimer: true, red: false, waitCls: "pg-wt",
    last: r.lastContactAt === null ? "None logged" : last || "unknown", visit: r.nextVisitAt === null ? "None booked" : visitText(r.nextVisitAt, p.zone) || "unknown",
    acc: p.acc, ini: p.ini, avs: p.avs, canFile: false, act: false, canText: false,
  };
}
