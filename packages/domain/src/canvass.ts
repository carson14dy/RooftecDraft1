/**
 * Canvassing (MX4; docs/plan/map-storm-expansion.md §3 and §9, decisions 3 and 4, "built as proposed"). Pure code.
 *
 * A canvass status is the company's own note about a building in the shared index: never a lead, never a damage
 * report, never a contact. Leads are still made only through the T7 path (Owner/Admin).
 *  - Do not knock (a no-soliciting sign or the resident's request) is permanent for the company (LP3: "removes the
 *    address for good").
 *  - A door-knock outcome is recorded only by someone with a City peddler licence on file (W6: "licence on file per
 *    canvasser before anyone knocks"). Not visited and Do not knock need no knock, so no licence.
 *  - No owner, phone, email or occupancy field exists anywhere in it (plan §6; LP3's exit line).
 */

export const CANVASS_STATUSES = ["not_visited", "no_answer", "not_interested", "interested", "inspection_booked", "do_not_knock"] as const;
export type CanvassStatus = (typeof CANVASS_STATUSES)[number];

export const CANVASS_STATUS_WORDS: Record<CanvassStatus, string> = {
  not_visited: "Not visited",
  no_answer: "No answer",
  not_interested: "Not interested",
  interested: "Interested",
  inspection_booked: "Inspection booked",
  do_not_knock: "Do not knock",
};

/** The statuses that mean someone knocked on the door (W6). */
export const KNOCK_OUTCOMES: readonly CanvassStatus[] = ["no_answer", "not_interested", "interested", "inspection_booked"];

export function isCanvassStatus(v: unknown): v is CanvassStatus {
  return typeof v === "string" && (CANVASS_STATUSES as readonly string[]).includes(v);
}

export function isKnockOutcome(s: CanvassStatus): boolean {
  return KNOCK_OUTCOMES.includes(s);
}

export type StatusCheck = { ok: true } | { ok: false; code: "do_not_knock_permanent" | "peddler_licence_required"; message: string };

/**
 * Whether a new status may be recorded. `current` is the building's latest status for this company (null when none);
 * `licenceOnFile` is whether the person recording has a current City peddler licence on file.
 */
export function checkStatusChange(current: CanvassStatus | null, next: CanvassStatus, licenceOnFile: boolean): StatusCheck {
  if (current === "do_not_knock") {
    return { ok: false, code: "do_not_knock_permanent", message: "Do not knock is permanent for this building: it stays off every list." };
  }
  if (isKnockOutcome(next) && !licenceOnFile) {
    return {
      ok: false,
      code: "peddler_licence_required",
      message: "A door-knock outcome needs your City peddler licence on file first (W6). An Owner/Admin records it under Canvass.",
    };
  }
  return { ok: true };
}

/** A licence is current on a day when it has no end date or ends on or after that day (both YYYY-MM-DD). */
export function licenceCurrent(expiresOn: string | null, today: string): boolean {
  return expiresOn === null || expiresOn >= today;
}

export const CANVASS_WORDS = {
  notALead: "A canvass status is your company's note about a building: not a lead, not a damage report and not a contact.",
  doNotKnock: "Do not knock is permanent: the building stays off every list for your company.",
  licence: "Anyone who knocks needs a City peddler licence on file first (W6).",
  noContacts: "No owner names, phone numbers or emails are kept here.",
  selection: "A selection is a list of buildings to look at. It never creates leads.",
} as const;

/** Links that open the phone's own maps app at a building, with only its coordinates. Nothing is routed or paid for. */
export function directionsLinks(lat: number, lng: number): { apple: string; google: string } {
  const at = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  return {
    apple: `https://maps.apple.com/?daddr=${at}`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${at}`,
  };
}

export interface CanvassExportRow {
  buildingId: string;
  lat: number;
  lng: number;
  status: CanvassStatus | null;
  statusAt: string | null;
  assignedTo: string | null;
  notes: number;
  lastActivityAt: string | null;
}

function csvCell(value: string | number | null): string {
  if (value === null) return "";
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * The company's canvass rows as CSV, for the company's own use. The index's coordinates may be shared under CC BY 4.0
 * with the credit, which the file's last line carries; no address, owner or contact column exists.
 */
export function canvassCsv(rows: readonly CanvassExportRow[], credit: string): string {
  const header = ["building_id", "latitude", "longitude", "status", "status_words", "status_at", "assigned_to", "notes", "last_activity_at"];
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.buildingId,
        r.lat.toFixed(6),
        r.lng.toFixed(6),
        r.status,
        r.status === null ? "Not visited" : CANVASS_STATUS_WORDS[r.status],
        r.statusAt,
        r.assignedTo,
        r.notes,
        r.lastActivityAt,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  lines.push(csvCell(`Building locations: ${credit}`));
  return `${lines.join("\r\n")}\r\n`;
}
