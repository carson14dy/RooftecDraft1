// The shell's search (A20b): the results list (P-01) reads the real API (GET /api/search, built by server/search.ts) as the
// person types, and the "Search in" filter (P-02) picks the groups asked for. The call is injected so
// tests/unit/search-shell.test.ts runs it with fakes (the pattern of ./notices.ts). A read waits ~200 ms after the last
// key, and a newer one cancels the older. A group with no row is not shown, and no sample row is ever drawn here: the sample
// build feeds the same popup values (./popups/search.ts) from the design registry's own sample search (app/sample/office.tsx).
//
// A row holds only an id, a title, a subtitle and a link: the server leaves out every amount and every name the person may not see.
import { useEffect, useRef, useState } from "react";

import { api } from "../lib/api";

/** One row as GET /api/search answers (the fixed contract). */
export interface SearchHit {
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

export interface SearchAnswer {
  groups: { key: string; rows: SearchHit[] }[];
}

/** One row as the popup draws it (the design's own row: icon, the title in parts, the meta line, the link). */
export interface SearchRow {
  title: string;
  meta: string;
  href: string;
  icon: string;
  /** The title cut at the matched text, the match bold (the design's shBold). The live build works it out from the query. */
  parts?: { t: string; b?: boolean; p?: boolean }[];
  /** The sample build's own handler for a row (the design closes the popup and, for "New lead", opens the sheet). */
  go?: (e?: { preventDefault?: () => void }) => void;
}

export interface SearchGroup {
  /** The group's word (a key of public/words, as the design writes it: "Jobs"). */
  label: string;
  rows: SearchRow[];
}

export interface SearchState {
  /** The (trimmed) query the groups answer; "" before any read. */
  q: string;
  groups: SearchGroup[];
  /** The read for `q` has come back (or failed): only then may "Nothing matches" be drawn. */
  done: boolean;
}

export const NO_SEARCH: SearchState = { q: "", groups: [], done: true };

/**
 * The "Search in" places the frame offers, in the design's order, with the server's group key and the design's icon. The design's
 * sixth place, Messages (between Addresses and Notes, key "messages", icon shg-message), is not offered: the server has no source
 * for it (server/search.ts, `run: none`), so it comes back here with the messages engine (an open item of A50b B2).
 */
export const SEARCH_KINDS = [
  { label: "Jobs", key: "jobs", icon: "shg-index" },
  { label: "Customers", key: "customers", icon: "shg-person" },
  { label: "Addresses", key: "addresses", icon: "shg-pin" },
  { label: "Notes", key: "notes", icon: "shg-note" },
  { label: "Documents", key: "documents", icon: "shg-doc" },
] as const;

export const MIN_QUERY = 2;
export const DEBOUNCE_MS = 200;
const PATH = "/api/search";

/** The places on (the filter's own record: a place set to false is left out). */
export const kindsOn = (searchIn: Readonly<Record<string, boolean>>): string[] => SEARCH_KINDS.filter((k) => searchIn[k.label] !== false).map((k) => k.label);

/** The request address: `in=` only when a place is left out. */
export function searchPath(q: string, kinds: readonly string[]): string {
  const keys = SEARCH_KINDS.filter((k) => kinds.includes(k.label)).map((k) => k.key);
  const all = keys.length === SEARCH_KINDS.length;
  return `${PATH}?q=${encodeURIComponent(q)}${all ? "" : `&in=${keys.join(",")}`}`;
}

/** The design's shBold: the first match of the query in the title, bold. */
export function boldParts(title: string, q: string): { t: string; b?: boolean; p?: boolean }[] {
  const t = String(title);
  const i = q ? t.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return [{ t, p: true }];
  return [
    { t: t.slice(0, i), p: true },
    { t: t.slice(i, i + q.length), b: true },
    { t: t.slice(i + q.length), p: true },
  ].filter((x) => x.t);
}

/** The groups from the API's answer, in the answer's order; a group with no row, or one the app does not know, is left out. */
export function searchGroups(answer: SearchAnswer, q: string): SearchGroup[] {
  const out: SearchGroup[] = [];
  for (const g of Array.isArray(answer?.groups) ? answer.groups : []) {
    const kind = SEARCH_KINDS.find((k) => k.key === g?.key);
    const rows = Array.isArray(g?.rows) ? g.rows : [];
    if (!kind || rows.length === 0) continue;
    out.push({ label: kind.label, rows: rows.map((r) => ({ title: r.title, meta: r.subtitle ?? "", href: r.href, icon: kind.icon, parts: boldParts(r.title, q) })) });
  }
  return out;
}

export interface SearchLoopDeps {
  call: (path: string, signal: AbortSignal) => Promise<unknown>;
  onState: (s: SearchState) => void;
  delay?: number;
}

/**
 * The read itself: `ask` waits, then reads; a newer `ask` (or `stop`) cancels the older, and an answer that arrives after
 * that is dropped. While a read is in flight the groups last answered stay (done is false, so "Nothing matches" waits); a query
 * under two letters answers at once with nothing, and so does a failed read.
 */
export function makeSearchLoop(d: SearchLoopDeps) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ctl: AbortController | undefined;
  const stop = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    ctl?.abort();
    ctl = undefined;
  };
  // The groups last answered: kept on screen while the next answer is in flight, so the list does not blank on every key.
  let shown: SearchGroup[] = [];
  const ask = (query: string, kinds: readonly string[]) => {
    stop();
    const q = query.trim();
    if (q.length < MIN_QUERY || kinds.length === 0) {
      shown = [];
      d.onState({ q, groups: [], done: true });
      return;
    }
    d.onState({ q, groups: shown, done: false });
    const mine = new AbortController();
    ctl = mine;
    timer = setTimeout(() => {
      timer = undefined;
      d.call(searchPath(q, kinds), mine.signal).then(
        (answer) => {
          if (mine.signal.aborted) return;
          shown = searchGroups(answer as SearchAnswer, q);
          d.onState({ q, groups: shown, done: true });
        },
        () => {
          if (mine.signal.aborted) return;
          shown = [];
          d.onState({ q, groups: [], done: true });
        },
      );
    }, d.delay ?? DEBOUNCE_MS);
  };
  return { ask, stop };
}

/**
 * The office layout's hook: the results for what is typed and the places left on, and the row the arrow keys are on
 * (-1 is none; it goes back to none with every new answer). Offline reads nothing.
 */
export function useSearch(who: { userId: string; companyId: string }, query: string, kinds: readonly string[], offline: boolean) {
  const [state, setState] = useState<SearchState>(NO_SEARCH);
  const [hi, setHi] = useState(-1);
  const loop = useRef<ReturnType<typeof makeSearchLoop> | null>(null);
  const { userId, companyId } = who;
  const kindsKey = kinds.join(",");
  useEffect(() => {
    const l = makeSearchLoop({
      call: (path, signal) => api("GET", path, undefined, signal),
      onState: (s) => {
        setState(s);
        setHi(-1);
      },
    });
    loop.current = l;
    return () => l.stop();
  }, [userId, companyId]);
  useEffect(() => {
    if (offline) loop.current?.stop();
    else loop.current?.ask(query, kindsKey ? kindsKey.split(",") : []);
  }, [query, kindsKey, offline, userId, companyId]);
  return { state, hi, setHi };
}
