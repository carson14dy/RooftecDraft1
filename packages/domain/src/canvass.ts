/**
 * Canvassing (MX4; docs/plan/map-storm-expansion.md §3 and §9, decisions 3 and 4, "built as proposed"). Pure code.
 *
 * A canvass status is the company's own note about a building in the shared index: never a lead, never a damage
 * report, never a contact. Leads are still made only through the T7 path (Owner/Admin).
 *  - Do not knock (a no-soliciting sign or the resident's request) is permanent for the company (LP3: "removes the
 *    address for good").
 *  - A door-knock outcome is recorded only by someone with a City peddler licence on file (W6: "licence on file per
 *    canvasser before anyone knocks"). Not visited and Do not knock need no knock, so no licence. Do not knock needs
 *    a reason (W20).
 *  - No owner, phone, email or occupancy field exists anywhere in it (plan §6; LP3's exit line).
 */

/**
 * The door results (A42a-1, row W19): a list, each with what it does. It is the same list as the `canvass_result`
 * reference table seeded by migration 152 (tests/unit/canvass.test.ts parses the SQL and keeps the two equal), and the
 * database guard reads the behaviours from the table the way `checkStatusChange` reads them here.
 *  - countsAsKnock: someone knocked on the door.
 *  - needsLicence: recording it needs the recorder's current City peddler licence on file (W6).
 *  - locksBuilding: the building stays off every list for good (LP3).
 *  - offersLead: the result may be offered as the start of a lead. It never creates one.
 * `wordsKey` is the key of the result's words in public/words/en.json and es.json; `words` is the English text.
 */
export interface CanvassResult {
  readonly key: string;
  readonly wordsKey: string;
  readonly words: string;
  readonly countsAsKnock: boolean;
  readonly needsLicence: boolean;
  readonly locksBuilding: boolean;
  readonly offersLead: boolean;
}

export const CANVASS_RESULTS = [
  { key: "not_visited", wordsKey: "app.canvass-result-not-visited", words: "Not visited", countsAsKnock: false, needsLicence: false, locksBuilding: false, offersLead: false },
  { key: "no_answer", wordsKey: "app.canvass-result-no-answer", words: "No answer", countsAsKnock: true, needsLicence: true, locksBuilding: false, offersLead: false },
  { key: "not_interested", wordsKey: "app.canvass-result-not-interested", words: "Not interested", countsAsKnock: true, needsLicence: true, locksBuilding: false, offersLead: false },
  { key: "interested", wordsKey: "app.canvass-result-interested", words: "Interested", countsAsKnock: true, needsLicence: true, locksBuilding: false, offersLead: true },
  { key: "inspection_booked", wordsKey: "app.canvass-result-inspection-booked", words: "Inspection booked", countsAsKnock: true, needsLicence: true, locksBuilding: false, offersLead: true },
  { key: "do_not_knock", wordsKey: "app.canvass-result-do-not-knock", words: "Do not knock", countsAsKnock: false, needsLicence: false, locksBuilding: true, offersLead: false },
  { key: "come_back", wordsKey: "app.canvass-result-come-back", words: "Come back", countsAsKnock: true, needsLicence: true, locksBuilding: false, offersLead: false },
] as const satisfies readonly CanvassResult[];

export type CanvassStatus = (typeof CANVASS_RESULTS)[number]["key"];

export const CANVASS_STATUSES: readonly CanvassStatus[] = CANVASS_RESULTS.map((r) => r.key);

export const CANVASS_STATUS_WORDS: Record<CanvassStatus, string> = Object.fromEntries(CANVASS_RESULTS.map((r) => [r.key, r.words])) as Record<CanvassStatus, string>;

export function canvassResult(status: CanvassStatus): CanvassResult {
  return CANVASS_RESULTS.find((r) => r.key === status)!;
}

/** The statuses that mean someone knocked on the door (W6): the results that count as a knock. */
export const KNOCK_OUTCOMES: readonly CanvassStatus[] = CANVASS_RESULTS.filter((r) => r.countsAsKnock).map((r) => r.key);

export function isCanvassStatus(v: unknown): v is CanvassStatus {
  return typeof v === "string" && (CANVASS_STATUSES as readonly string[]).includes(v);
}

export function isKnockOutcome(s: CanvassStatus): boolean {
  return canvassResult(s).countsAsKnock;
}

/** Why a building was marked Do not knock (W20). Earlier rows have none and read "reason not recorded". */
export const DNK_REASONS = [
  { key: "sign_posted", wordsKey: "app.canvass-dnk-sign-posted", words: "Sign posted" },
  { key: "asked_not_to_return", wordsKey: "app.canvass-dnk-asked-not-to-return", words: "Asked not to return" },
] as const;
export type DnkReason = (typeof DNK_REASONS)[number]["key"];
export const DNK_REASON_NOT_RECORDED = { wordsKey: "app.canvass-dnk-not-recorded", words: "reason not recorded" } as const;

export function isDnkReason(v: unknown): v is DnkReason {
  return DNK_REASONS.some((r) => r.key === v);
}

/** The words for a Do not knock reason; a missing one (an earlier row) reads "reason not recorded". */
export function dnkReasonWords(reason: DnkReason | null): string {
  return reason === null ? DNK_REASON_NOT_RECORDED.words : DNK_REASONS.find((r) => r.key === reason)!.words;
}

export type StatusCheck =
  | { ok: true }
  | { ok: false; code: "do_not_knock_permanent" | "peddler_licence_required" | "dnk_reason_required"; message: string };

/**
 * Whether a new status may be recorded. `current` is the building's latest status for this company (null when none);
 * `licenceOnFile` is whether the person recording has a current City peddler licence on file; `dnkReason` is the reason
 * given with a new Do not knock. It reads the results' behaviours: a locked building takes nothing more, and a result
 * that needs a licence needs one.
 */
export function checkStatusChange(current: CanvassStatus | null, next: CanvassStatus, licenceOnFile: boolean, dnkReason: DnkReason | null = null): StatusCheck {
  if (current !== null && canvassResult(current).locksBuilding) {
    return { ok: false, code: "do_not_knock_permanent", message: "Do not knock is permanent for this building: it stays off every list." };
  }
  if (next === "do_not_knock" && dnkReason === null) {
    return { ok: false, code: "dnk_reason_required", message: "Do not knock needs a reason: Sign posted, or Asked not to return." };
  }
  if (canvassResult(next).needsLicence && !licenceOnFile) {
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
  /** Why, for a Do not knock row; null on an earlier row, which reads "reason not recorded". */
  dnkReason: DnkReason | null;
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
  const header = ["building_id", "latitude", "longitude", "status", "status_words", "dnk_reason", "status_at", "assigned_to", "notes", "last_activity_at"];
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.buildingId,
        r.lat.toFixed(6),
        r.lng.toFixed(6),
        r.status,
        r.status === null ? "Not visited" : CANVASS_STATUS_WORDS[r.status],
        r.status === "do_not_knock" ? dnkReasonWords(r.dnkReason) : null,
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
