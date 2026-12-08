// The words: the one plain lookup the shell, the screens, the server and the tests share (A39a; plan 1.4h, rows W57, W58, W60).
// No import beyond a type, no I/O, no storage: the caller hands it the two word files (public/words/en.json and es.json),
// the design's row lists (app/words/rules.json) and the company's changed words. Nothing is translated at run time by any
// service; a word is a row somebody wrote, and a missing one is an error, never a quiet English fallback.
//
// Two ways in:
//   * wordFor(key, language, values?)   a word asked for by its key. A key with no word throws MissingWordError.
//   * translate(text, language)         the shell's English text turned into the person's language: a row's English text is
//                                       found and its word returned; text with no row (a name, an address, a note, a
//                                       message, a reason) comes back exactly as it was typed. This is the design's own
//                                       lookup (fixtures/canvas/registry.ts, word()), ported: tests/unit/words.test.ts holds
//                                       the two to the same answers on every row.
// A changed word (the company's, in Settings, Words) wins over the file's word for its key and language.
import type { Language } from "./people";

/** One word file: key to text. */
export type WordFile = Readonly<Record<string, string>>;
/** The three row lists the design's lookup reads, by key: rows whose {1} takes any word, short-name rows, clock-time rows. */
export interface WordRules {
  readonly open: readonly string[];
  readonly name: readonly string[];
  readonly clock: readonly string[];
}
/** The company's changed words: the latest text for a key, by language. */
export type WordChanges = Partial<Record<Language, Readonly<Record<string, string>>>>;
export interface WordFiles {
  readonly en: WordFile;
  readonly es: WordFile;
}

/** The word that stands for a value nobody entered. Unknown is never 0 (invariant 6). */
export const UNKNOWN_KEY = "registry.unknown-2";
/** Longest changed word, in characters. */
export const WORD_MAX = 500;
/** Paperwork wording is a stored version with a fingerprint (data-model.md), not a word: its keys cannot be changed here. */
export const PAPERWORK = /^paper\./;

export class MissingWordError extends Error {
  readonly key: string;
  readonly language: Language;
  constructor(key: string, language: Language) {
    super(`No word "${key}" in ${language === "es" ? "Español" : "English"}.`);
    this.name = "MissingWordError";
    this.key = key;
    this.language = language;
  }
}

/** The value markers of a text as a sorted list: "{1}" and "{1#}" are the same marker. */
export function markersOf(text: string): string[] {
  return [...text.matchAll(/\{(\d)#?\}/g)].map((m) => `{${m[1]}}`).sort();
}

export const isPaperwork = (key: string): boolean => PAPERWORK.test(key);

const CONTROL = /[\u0000-\u001f\u007f]/;

export type WordCheck = { ok: true; text: string } | { ok: false; code: "unknown_key" | "paperwork" | "empty" | "too_long" | "markers" | "number" | "invalid"; message: string };

/**
 * A changed word, checked against the file's own word for that key and language: the key is a word of the file, not
 * paperwork; the text is not empty; it keeps every value marker the file's word has (and adds none); it is not a bare
 * number where the file's word is a word (so "unknown" can never read 0); it is one line of at most 500 characters.
 */
export function checkWordChange(files: WordFiles, key: unknown, language: unknown, text: unknown): WordCheck {
  if (typeof key !== "string" || (language !== "en" && language !== "es") || typeof text !== "string") return { ok: false, code: "invalid", message: "Send a key, a language and the text." };
  const base = files[language][key];
  if (base === undefined) return { ok: false, code: "unknown_key", message: "That is not a word the app uses." };
  if (isPaperwork(key)) return { ok: false, code: "paperwork", message: "Paperwork wording is changed as a new paperwork version, not here." };
  const t = text.trim();
  if (!t) return { ok: false, code: "empty", message: "A word cannot be empty." };
  if ([...t].length > WORD_MAX) return { ok: false, code: "too_long", message: `A word is ${WORD_MAX} characters or fewer.` };
  if (CONTROL.test(t)) return { ok: false, code: "invalid", message: "A word is one line of ordinary text." };
  const want = markersOf(base).join(""), got = markersOf(t).join("");
  if (want !== got) return { ok: false, code: "markers", message: `Keep the value marker${want.length > 3 ? "s" : ""} ${markersOf(base).join(" ") || "(none)"} exactly as in the original.` };
  if (/^[\s\d$€£%.,:;+\-−–()/]+$/.test(t) && !/^[\s\d$€£%.,:;+\-−–()/]+$/.test(base)) return { ok: false, code: "number", message: "A word cannot be changed to a number." };
  if (/^(0|cero|zero|o|nada|none)$/i.test(t) && /\b(unknown|not entered)\b/i.test(files.en[key] ?? "")) return { ok: false, code: "number", message: "Unknown and not entered are never read as zero." };
  return { ok: true, text: t };
}

// ---- The design's lookup (registry.ts: WORD_DAYS, WORD_DATE, WORD_INDEX, word, wordMatch), kept in step by words.test.ts ----
const WORD_CLOCK = /^\d{1,2}(?::\d{2}(?: [ap]m)?| [ap]m)$/;
const WORD_DAYS: Readonly<Record<string, string>> = {
  Today: "Hoy", today: "hoy", Monday: "lunes", Tuesday: "martes", Wednesday: "miércoles", Thursday: "jueves", Friday: "viernes", Saturday: "sábado", Sunday: "domingo",
  Mon: "lun", Tue: "mar", Wed: "mié", Thu: "jue", Fri: "vie", Sat: "sáb", Sun: "dom",
  January: "enero", February: "febrero", March: "marzo", April: "abril", June: "junio", July: "julio", August: "agosto", September: "septiembre", October: "octubre", November: "noviembre", December: "diciembre",
  Jan: "ene", Feb: "feb", Mar: "mar", Apr: "abr", May: "may", Jun: "jun", Jul: "jul", Aug: "ago", Sep: "sept", Oct: "oct", Nov: "nov", Dec: "dic",
};
// A date value: an optional "Name, " (one or two words) and then only today, day and month names, numbers, times, am, pm, "to" and commas.
const WORD_DATE = /^(?:\p{Lu}\p{L}+(?: \p{Lu}\p{L}+)?, )?(?=.*\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|[Tt]oday))(?:[Tt]oday\b|(?:Mon|Tues?|Wed(?:nes)?|Thu(?:rs)?|Fri|Sat(?:ur)?|Sun)(?:day)?\b|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|January|February|March|April|June|July|August|September|October|November|December)\b|\d{1,4}(?::\d{2})?|[ap]m\b|to\b|[ ,])+$/u;

interface Pattern {
  key: string;
  open: boolean;
  clock: boolean;
  name: boolean;
  n: number;
  re: RegExp;
}
interface Index {
  exact: Map<string, string>;
  pats: Pattern[];
}

function buildIndex(en: WordFile, rules: WordRules): Index {
  const exact = new Map<string, string>();
  const pats: Pattern[] = [];
  const open = new Set(rules.open), name = new Set(rules.name), clock = new Set(rules.clock);
  for (const [key, text] of Object.entries(en)) {
    if (/\{\d#?\}/.test(text)) {
      pats.push({
        key,
        open: open.has(key),
        clock: clock.has(key),
        name: name.has(key),
        n: text.replace(/\{\d#?\}/g, "").length,
        // {1} holds any value, {1#} a number; patterns with more fixed text are tried first.
        re: new RegExp("^" + text.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\d(#?)\}/g, (_x, h: string) => (h ? "(\\d[\\d.,]*)" : "(.+?)")) + "$"),
      });
    } else if (!exact.has(text)) exact.set(text, key);
  }
  pats.sort((x, y) => y.n - x.n);
  return { exact, pats };
}

export interface Words {
  /** A word by key, in a language, with its value markers filled when values are given. Throws MissingWordError. */
  wordFor(key: string, language: Language, values?: readonly unknown[]): string;
  /** The shell's English text in the person's language; text with no row is returned as typed. */
  translate(text: string, language: Language): string;
  /** A row covers the whole text (exact, or a pattern), its first letter in either case. */
  has(text: string): boolean;
  readonly files: WordFiles;
  /** The changed words this lookup was built with. */
  readonly changes: WordChanges;
}

/** The lookup over two word files, the design's row lists and the company's changed words. Build it once per set of words. */
export function makeWords(files: WordFiles, rules: WordRules, changes: WordChanges = {}): Words {
  const index = buildIndex(files.en, rules);
  const text = (key: string, language: Language): string | undefined => changes[language]?.[key] ?? files[language][key];

  const match = (q: Pattern, c: string): RegExpMatchArray | null => {
    const g = c.match(q.re);
    return (
      g &&
      (!q.name || (/^[^,:;·.]+$/.test(g[1]!) && g[1]!.split(" ").length <= 3 && !/(^| )(is|are|was|were)$/.test(g[1]!))) &&
      (!q.clock || g.slice(1).every((v) => WORD_CLOCK.test(v))) &&
      (!q.open || g.slice(1).every((v) => /^\{\d#?\}$/.test(v) || has(v) || WORD_DATE.test(v) || WORD_CLOCK.test(v) || v.split(" ").every((x) => x === "and" || /^[\p{Lu}\d$−]/u.test(x))))
        ? g
        : null
    );
  };
  function has(t: string): boolean {
    const c = String(t).trim(), up = c.charAt(0).toUpperCase() + c.slice(1);
    return [c, up].some((x) => index.exact.has(x) || index.pats.some((q) => match(q, x)));
  }

  const translate = (raw: string, language: Language): string => {
    const t = String(raw), m = t.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    if (!m[2]) return t;
    const es = language === "es";
    const pick = (key: string): string => text(key, language) ?? files[language][key]!;
    const dates = (x: string): string =>
      es && WORD_DATE.test(x)
        ? x
            .replace(/\b(Today|today|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|June|July|August|September|October|November|December|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?= \d)/g, (w) => WORD_DAYS[w] || w)
            .replace(/ to /g, " a ")
        : x;
    const one = (c: string): string => {
      if (!c) return c;
      const exact = index.exact.get(c);
      if (exact) return pick(exact);
      const up = c.charAt(0).toUpperCase() + c.slice(1);
      const upKey = up !== c ? index.exact.get(up) : undefined;
      if (upKey) {
        const v = pick(upKey);
        return v.charAt(0).toLowerCase() + v.slice(1);
      }
      for (const q of index.pats) {
        const g = match(q, c);
        if (g) return pick(q.key).replace(/\{(\d)#?\}/g, (_x, i: string) => one(g[+i] || ""));
      }
      if (c.indexOf(" · ") > 0) return c.split(" · ").map(one).join(" · ");
      return dates(c);
    };
    return m[1] + one(m[2]) + m[3];
  };

  const wordFor = (key: string, language: Language, values?: readonly unknown[]): string => {
    const t = text(key, language);
    if (t === undefined) throw new MissingWordError(key, language);
    if (!values) return t;
    // A value nobody entered reads as the word for unknown in this language, never as 0 (invariant 6).
    return t.replace(/\{(\d)#?\}/g, (_x, i: string) => {
      const v = values[+i - 1];
      if (v === undefined || v === null || (typeof v === "number" && !Number.isFinite(v))) {
        const u = text(UNKNOWN_KEY, language);
        if (u === undefined) throw new MissingWordError(UNKNOWN_KEY, language);
        return u;
      }
      return String(v); // typed text, money, numbers and job numbers go in exactly as they are, in both languages
    });
  };

  return { wordFor, translate, has, files, changes };
}
