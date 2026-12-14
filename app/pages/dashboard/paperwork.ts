// The Dashboard's Approvals card, Paperwork dates card and clock banner (A26), from GET /api/home/approvals and /api/home/paperwork.
// Pure: no I/O, no sample data. Shapes follow the design logic (app/sample/dashboard-design.ts, once app/ui/legacy/Artboard-brj7.logic.ts; pgAp, the date rows, pgClockBanner), copied and not imported.
// A group the server left out is not shown (the person may not act on it); an empty one shows the design's empty text; a read that failed or is
// still running never says "Nothing waits" or "No legal clock is running" (an unknown is not none). Every time is in the company's zone.
import type { Bag } from "../../ui/runtime";
import type { ApprovalRow, ApprovalsBody, DraftRow } from "../../../server/approvals";
import type { PaperworkBody, PaperworkRow } from "../../../server/paperwork-dates";

/** A card's data: still loading, cannot be read (error), refused (403), or the API's answer. */
type Data<T> = "loading" | "unavailable" | "denied" | T;

const parts = (at: Date, timeZone: string, o: Intl.DateTimeFormatOptions) => new Map(new Intl.DateTimeFormat("en-US", { timeZone, ...o }).formatToParts(at).map((x) => [x.type, x.value]));
const time = (at: Date, tz: string) => { const t = parts(at, tz, { hour: "numeric", minute: "2-digit", hour12: true }); return `${t.get("hour")}:${t.get("minute")} ${(t.get("dayPeriod") ?? "").toLowerCase()}`; };
const weekdayOf = (at: Date, tz: string) => parts(at, tz, { weekday: "short" }).get("weekday") ?? "";
const dayWords = (at: Date, tz: string) => { const d = parts(at, tz, { weekday: "short", month: "short", day: "numeric" }); return `${d.get("weekday")} ${d.get("month")} ${d.get("day")}`; };
/** A stored local day (YYYY-MM-DD) as a date: its own weekday and month, whatever zone the reader is in. */
const dayAt = (day: string) => new Date(`${day}T12:00:00Z`);
const dayText = (day: string) => dayWords(dayAt(day), "UTC");
const valid = (iso: string | null | undefined) => (iso && !Number.isNaN(new Date(iso).getTime()) ? new Date(iso) : null);

const PENDING = (text: string): Bag => ({ head: "", hasHead: false, rows: [], empty: true, emptyText: text });
const pgRow = (r: Bag): Bag => Object.assign({ amount: "", what: "", status: "", ov: "", who: "" }, r, { aria: [r.kind, r.job, r.what, r.status, r.who].filter(Boolean).join(", ") + ". " + r.go });

function preparedLine(r: ApprovalRow, now: Date | null, tz: string): string {
  const at = valid(r.preparedAt);
  const iso = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
  const when = at && now ? `${iso(at) === iso(now) ? "today" : dayWords(at, tz)}, ${time(at, tz)}` : "";
  return `from ${r.preparedBy.name ?? "unknown"}${when ? `, ${when}` : ""}`;
}
const kindOf = (r: ApprovalRow) => `${r.isChangeOrder ? "Change order" : "Quote"} v${r.versionNumber}`;

function approvalRow(r: ApprovalRow, now: Date | null, tz: string): Bag {
  return pgRow({ kind: kindOf(r), job: r.jobNumber, who: preparedLine(r, now, tz), go: "Review", href: r.href });
}
function draftRow(r: DraftRow, now: Date | null, tz: string): Bag {
  const status = r.withdrawn ? "Withdrawn" : r.status === "returned" ? (r.returnNote ? `Returned: ${r.returnNote}` : "Returned") : "Draft, waiting for approval";
  return pgRow({ kind: kindOf(r), job: r.jobNumber, status, who: preparedLine(r, now, tz), go: "Open", href: r.href });
}
const group = (head: string, rows: Bag[], emptyText: string): Bag => ({ head: `${head} · ${rows.length}`, hasHead: true, rows, empty: !rows.length, emptyText });

/** pgAp: Approvals (quote versions, and change orders for who may approve them) and Drafts, each only when the server sent it. */
export function approvalsKeys(a: Data<ApprovalsBody> | undefined, now: Date | null, timeZone: string): Bag {
  const title = "Waiting on you";
  if (a === undefined || a === "loading") return { pgAp: { title, sub: "Approvals and your own drafts", groups: [PENDING("Loading what waits on you…")] } };
  if (typeof a === "string") return { pgAp: { title, sub: "Approvals and your own drafts", groups: [PENDING("What waits on you cannot be shown right now. That is not the same as nothing.")] } };
  const groups: Bag[] = [];
  if (a.approvals || a.changeOrders) {
    // Change orders first, as the design lists them; each row names its kind.
    groups.push(group("Approvals", [...(a.changeOrders ?? []), ...(a.approvals ?? [])].map((r) => approvalRow(r, now, timeZone)), "Nothing waits on your approval."));
  }
  if (a.drafts) groups.push(group("Drafts", a.drafts.map((r) => draftRow(r, now, timeZone)), "No draft waits on you."));
  return { pgAp: { title, sub: a.drafts && !(a.approvals || a.changeOrders) ? "Your own drafts" : "Approvals and your own drafts", groups } };
}

/** One paperwork row's date as a person reads it: an instant with its time, a day alone, or "unknown". */
function whenOf(r: PaperworkRow, tz: string): string {
  const at = valid(r.dueAt);
  if (r.kind === "ftc" && r.dueDay) return `${dayText(r.dueDay)}, 11:59 pm`;
  if (at) return `${dayWords(at, tz)}, ${time(at, tz)}`;
  if (r.dueDay) return dayText(r.dueDay);
  return "unknown";
}

/** pgDates: the rows in the server's order (soonest first, unknown last). Empty only after a read that worked. */
export function paperworkKeys(p: Data<PaperworkBody> | undefined, timeZone: string): Bag {
  if (p === undefined || p === "loading" || typeof p === "string") {
    const text = p === undefined || p === "loading" ? "Loading the paperwork dates…" : "The paperwork dates cannot be shown right now. That is not the same as none.";
    return { pgDates: { empty: false, rows: [{ key: 0, job: "", what: text, when: "", note: "", chip: null, href: undefined, aria: text }] } };
  }
  const rows = p.rows.map((r, key) => {
    const when = whenOf(r, timeZone);
    const note = r.unknownReason ?? (r.provisional ? "provisional" : "");
    return { key, job: r.jobNumber, what: r.label, when, note, chip: null, href: r.href, aria: [r.jobNumber, r.label, when, note].filter(Boolean).join(", ") + ". Open the source card" };
  });
  return { pgDates: { rows, empty: !rows.length } };
}

/**
 * pgClockBanner: while a legal clock (SD or FTC) is running, the job whose SD or FTC ends soonest, with that job's two real ends in the company's zone
 * (" Mon 2:10 pm · " and " Tue 11:59 pm", the design's separators). A window that is not in the list has ended; one with no date says "unknown".
 * With no dated SD or FTC row, the first unknown one names its job ("unknown" in the runs). No running clock, or no read yet: no banner.
 */
export function bannerKeys(p: Data<PaperworkBody> | undefined, timeZone: string): Bag {
  const off = { pgClockBanner: null, pgBannerSd: "", pgBannerFtc: "" };
  if (p === undefined || typeof p === "string") return off;
  const legal = p.rows.filter((r) => r.kind === "sd_signing" || r.kind === "ftc");
  // The soonest dated row; with none dated, the first unknown one (the list puts unknowns last, in job order): an unknown end is still a running clock.
  const first = legal.find((r) => r.dueDay !== null) ?? legal[0];
  if (!first) return off;
  const same = legal.filter((r) => r.jobId === first.jobId);
  const sd = same.find((r) => r.kind === "sd_signing"), ftc = same.find((r) => r.kind === "ftc");
  const sdAt = valid(sd?.dueAt);
  const sdText = !sd ? "ended" : sdAt ? `${weekdayOf(sdAt, timeZone)} ${time(sdAt, timeZone)}` : sd.dueDay ? weekdayOf(dayAt(sd.dueDay), "UTC") : "unknown";
  const ftcText = !ftc ? "ended" : ftc.dueDay ? `${weekdayOf(dayAt(ftc.dueDay), "UTC")} 11:59 pm` : "unknown";
  return { pgClockBanner: { job: first.jobNumber, href: first.href }, pgBannerSd: ` ${sdText} · `, pgBannerFtc: ` ${ftcText}` };
}
