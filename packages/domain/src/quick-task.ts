import { type IsoDay, isIsoDay } from "./clocks";

/**
 * Quick add on the Tools page (A21): pure. One line of text becomes a task title, an optional due day and an optional job
 * number. Today is a plain day in the company's time zone; no clock is read here. A date that does not exist (2/30) is an error
 * and never a guessed day. A weekday name means the next date on that weekday strictly after today: on a Friday, "friday" is
 * seven days on, because "today" is its own word.
 */
export interface QuickTask {
  title: string;
  due: IsoDay | null;
  /** "P-1042" (read out of a "#P-1042" token), or null. */
  jobNumber: string | null;
  /** Why a date-shaped phrase was not used, or null. */
  dueError: string | null;
}

const WEEKDAYS: readonly (readonly string[])[] = [
  ["sunday", "sun"],
  ["monday", "mon"],
  ["tuesday", "tue", "tues"],
  ["wednesday", "wed"],
  ["thursday", "thu", "thur", "thurs"],
  ["friday", "fri"],
  ["saturday", "sat"],
];

const pad = (n: number, width: number): string => String(n).padStart(width, "0");

function makeDay(y: number, m: number, d: number): IsoDay | null {
  if (y < 1 || y > 9999 || m < 1 || m > 12 || d < 1) return null;
  const t = new Date(Date.UTC(2000, m - 1, d));
  t.setUTCFullYear(y);
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

function toUtc(day: IsoDay): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(2000, m - 1, d));
  t.setUTCFullYear(y);
  return t;
}

function addDays(day: IsoDay, n: number): IsoDay {
  const t = toUtc(day);
  t.setUTCDate(t.getUTCDate() + n);
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1, 2)}-${pad(t.getUTCDate(), 2)}`;
}

type Read = { due: IsoDay } | { error: true } | null;

/** Read one whole phrase as a day. null: not a date-shaped phrase; { error }: date-shaped but impossible. */
function readPhrase(raw: string, today: IsoDay): Read {
  const s = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (s === "today") return { due: today };
  if (s === "tomorrow") return { due: addDays(today, 1) };
  if (s === "next week") return { due: addDays(today, 7) };
  const dow = WEEKDAYS.findIndex((names) => names.includes(s));
  if (dow >= 0) {
    const ahead = (dow - toUtc(today).getUTCDay() + 7) % 7;
    return { due: addDays(today, ahead === 0 ? 7 : ahead) };
  }
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) {
    const day = makeDay(Number(m[1]), Number(m[2]), Number(m[3]));
    return day ? { due: day } : { error: true };
  }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) {
    const day = makeDay(Number(m[3]), Number(m[1]), Number(m[2]));
    return day ? { due: day } : { error: true };
  }
  m = /^(\d{1,2})\/(\d{1,2})$/.exec(s);
  if (m) {
    // This year, or the next time that month and day come round (2/29 waits for a leap year).
    const year = Number(today.slice(0, 4));
    for (let y = year; y <= year + 8; y += 1) {
      const day = makeDay(y, Number(m[1]), Number(m[2]));
      if (day && day >= today) return { due: day };
    }
    return { error: true };
  }
  return null;
}

/** The separate Due field: empty is no due day and no error; text that is not a date is an error naming it. */
export function parseDue(text: string, today: IsoDay): { due: IsoDay | null; error: string | null } {
  if (!isIsoDay(today)) throw new RangeError(`Not a day: "${String(today)}"`);
  const t = text.trim().replace(/\s+/g, " ");
  if (t === "") return { due: null, error: null };
  const r = readPhrase(t, today);
  if (r && "due" in r) return { due: r.due, error: null };
  return { due: null, error: r ? `“${t}” is not a day that exists.` : `Could not read “${t}” as a date.` };
}

const JOB_TOKEN = /(?<![\w#])#(P-\d+)(?![\w-])/i;
const DUE_PHRASE = new RegExp(
  "(?<![\\w/-])(" +
    [
      "next\\s+week",
      "today",
      "tomorrow",
      ...WEEKDAYS.flat().sort((a, b) => b.length - a.length),
      "\\d{4}-\\d{2}-\\d{2}",
      "\\d{1,2}/\\d{1,2}/\\d{4}",
      "\\d{1,2}/\\d{1,2}",
    ].join("|") +
    ")(?![\\w/-]|\\.\\w)",
  "gi",
);

// "3/4 inch plywood" is a size, not March 4; "sat" in "sat nav" is not a day. The short weekday forms count only as the last word
// or after on, by or due; the full names count anywhere.
// "in" is the unit only when it is not the start of a phrase: "3/4 in the morning" is a day, "1/2 in ply" and "3/4 in." are sizes.
const IN_PHRASE = "in\\b(?!\\s+(?:the|a|an|my|our|your|his|her|their|its|this|that|these|those|next|early|late)\\b)";
const UNIT_AFTER = new RegExp(`^\\s*(?:inch(?:es)?\\b|${IN_PHRASE}|ft\\b|foot\\b|feet\\b|mm\\b|cm\\b|["”″])`, "i");
const SHORT_DAY = new Set(WEEKDAYS.flatMap((names) => names.slice(1)));
const LEAD_IN = /\b(?:on|by|due)\s+$/i;

/** Whether a date-shaped phrase found at `at` in `text` is really a day, by the words around it. */
function readsAsDay(phrase: string, text: string, at: number): boolean {
  const after = text.slice(at + phrase.length);
  if (/^\d{1,2}\/\d{1,2}$/.test(phrase)) return !UNIT_AFTER.test(after);
  if (SHORT_DAY.has(phrase.toLowerCase())) return /^[\s.,;:!?]*$/.test(after) || LEAD_IN.test(text.slice(0, at));
  return true;
}

const tidy = (s: string): string =>
  s
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();

export function parseQuickTask(text: string, today: IsoDay): QuickTask {
  if (!isIsoDay(today)) throw new RangeError(`Not a day: "${String(today)}"`);
  const original = text.trim().replace(/\s+/g, " ");
  let rest = original;
  let jobNumber: string | null = null;
  const job = JOB_TOKEN.exec(rest);
  if (job) {
    jobNumber = (job[1] as string).toUpperCase();
    rest = rest.slice(0, job.index) + " " + rest.slice(job.index + job[0].length);
  }

  // The last date-shaped phrase wins ("Call Pat Friday about 3/4" asks for 3/4); a phrase that reads as nothing stays in the title.
  let due: IsoDay | null = null;
  let dueError: string | null = null;
  const found = [...rest.matchAll(DUE_PHRASE)];
  for (let i = found.length - 1; i >= 0; i -= 1) {
    const hit = found[i] as RegExpMatchArray;
    if (!readsAsDay(hit[0], rest, hit.index as number)) continue;
    const r = readPhrase(hit[0], today);
    if (!r) continue;
    if ("error" in r) {
      dueError = `“${hit[0]}” is not a day that exists.`;
    } else {
      due = r.due;
      rest = rest.slice(0, hit.index) + " " + rest.slice((hit.index as number) + hit[0].length);
    }
    break;
  }

  const title = tidy(rest);
  return { title: title === "" ? original : title, due, jobNumber, dueError };
}
