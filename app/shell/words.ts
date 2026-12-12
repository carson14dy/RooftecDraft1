// The shell in the person's language (A39a; plan 1.4h, rows W57, W58, W60). The office frame, its popups and the kit read
// in the language of the signed-in member: English text is turned into Español by the one plain lookup (app/lib/words.ts)
// over the word files, with the company's changed words first. Page content keeps its own text: a name, an address, a note,
// a message or a reason has no row and stays as it was typed. Nothing is translated by a service, and no English rendering
// changes: with English and no changed English word, nothing here touches the page.
//
// The words come from /words/en.json and /words/es.json (static files the service worker keeps for offline use) and
// /api/words (the company's changed words, kept the same way). A subtree marked data-sh-nw keeps its words (the language
// names themselves).
import { useEffect, useRef, useState } from "react";

import rules from "../words/rules.json";
import type { Language } from "../lib/people";
import { makeWords, type WordChanges, type WordFiles, type Words } from "../lib/words";

const ATTRS = ["aria-label", "placeholder", "title", "data-tip", "alt"] as const;
/**
 * The parts of the page that read in the person's language: the design's own list (the frame, the kit, the popups) and, for
 * the screens already on main (A39a part 2), a page that marks its root `data-sh-words` (the old screens' shell and the crew phone).
 */
export const WORD_ROOTS = "header.sv-hd, nav#sv-side, .sv-foot, .kit-fr, .kit-mapk, aside.sv-rail, [data-sh-pop], .sh-toasts, .sh-modal, .kit-perm, .sh-vab, [data-sh-words]";

export interface WordSources {
  files: () => Promise<WordFiles>;
  changes: (companyId: string) => Promise<WordChanges>;
}

const KEPT = "rooftec.words.";
const store = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** Forgets every company's saved changed words on this device (sign-out). */
export function forgetChangedWords(s: Pick<Storage, "length" | "key" | "removeItem"> | null = store()): void {
  try {
    if (!s) return;
    for (const k of Array.from({ length: s.length }, (_, i) => s.key(i)))
      if (k?.startsWith(KEPT)) s.removeItem(k);
  } catch {
    // storage refused: nothing was kept
  }
}

/** The words as the browser reads them: the two files, then the company's changes (none when there is no answer). */
export const BROWSER_SOURCES: WordSources = {
  async files() {
    const get = async (lang: Language) => {
      const r = await fetch(`/words/${lang}.json`);
      if (!r.ok) throw new Error(`the ${lang} word file did not load (${r.status})`);
      return (await r.json()) as Record<string, string>;
    };
    const [en, es] = await Promise.all([get("en"), get("es")]);
    return { en, es };
  },
  // The company's changed words are kept on this device under the company's own key, so a phone shared between people
  // never reads another company's words, and sign-out forgets them. Offline, the kept copy answers.
  async changes(companyId) {
    const s = store();
    try {
      const r = await fetch("/api/words", { credentials: "same-origin" });
      if (!r.ok) throw new Error("no answer");
      const changes = ((await r.json()) as { changes?: WordChanges }).changes ?? {};
      try {
        s?.setItem(KEPT + companyId, JSON.stringify(changes));
      } catch {
        // storage full or refused: the page still has them for now
      }
      return changes;
    } catch {
      try {
        return JSON.parse(s?.getItem(KEPT + companyId) ?? "{}") as WordChanges;
      } catch {
        return {};
      }
    }
  },
};

/** Loads the lookup: both word files (both, so each is on the phone for offline use) and the changed words. */
export async function loadWords(companyId: string, sources: WordSources = BROWSER_SOURCES): Promise<Words> {
  const [files, changes] = await Promise.all([sources.files(), sources.changes(companyId)]);
  return makeWords(files, rules, changes);
}

interface Seen {
  /** The text as the design wrote it (English). */
  en: string;
  /** The text this walk wrote. */
  shown: string;
}
const seenText = new WeakMap<Text, Seen>();
const seenAttr = new WeakMap<Element, Record<string, Seen>>();

const hasChange = (c: WordChanges, l: Language) => Object.keys(c[l] ?? {}).length > 0;

/**
 * One walk over the frame's text and the attributes people read, in the language. Idempotent: a second walk finds the
 * words already in place and writes nothing, so it can run after every change to the page. Returns the English text that
 * has no row, which only matters in Español (the sweep reads it).
 */
export function walkWords(doc: Document, words: Words, language: Language): string[] {
  const out = new Set<string>();
  const es = language === "es";
  const roots = [...doc.querySelectorAll(WORD_ROOTS)];
  const top = roots.filter((r, i) => !roots.some((o, j) => j !== i && o.contains(r)));
  const refresh = (n: Text) => {
    const s = seenText.get(n);
    if (!s || n.nodeValue !== s.shown) seenText.set(n, { en: n.nodeValue ?? "", shown: n.nodeValue ?? "" });
    return seenText.get(n)!;
  };
  for (const root of top) {
    const w = doc.createTreeWalker(root, 4 /* text */ | 1 /* element */, {
      acceptNode: (n) => (n.nodeType === 1 && ((n as Element).hasAttribute("data-sh-nw") || /^(SCRIPT|STYLE|TEXTAREA|svg)$/i.test((n as Element).tagName)) ? 2 /* reject */ : 1),
    });
    const done = new Set<Text>();
    for (let n: Node | null = w.currentNode; n; n = w.nextNode()) {
      if (n.nodeType === 3) {
        const t = n as Text;
        if (done.has(t)) continue;
        const s = refresh(t);
        if (!s.en.trim()) continue;
        const v = words.translate(s.en, language);
        if (es && v === s.en && /[A-Za-z]{2}/.test(v) && !words.has(s.en)) out.add(v.trim());
        if (t.nodeValue !== v) t.nodeValue = v;
        s.shown = v;
        continue;
      }
      if (n.nodeType !== 1) continue;
      const el = n as Element;
      // A line built from fixed text and values ({{x}} renders as span.sc-interp) is looked up whole when a row covers the whole line.
      // The same for a line React splits around a value ("Quote " and "3" and " of " and "5"): the text pieces side by side are looked up as one line.
      // A value marked data-sh-nw (typed text: a name, an address, a next action) is never part of such a line, or a row like "{1} · Quote" would turn it.
      const ks = [...el.childNodes];
      if (ks.length > 1 && (ks.some((k) => k.nodeType === 1) || ks.filter((k) => k.nodeType === 3).length > 1) && ks.every((k) => k.nodeType === 3 || k.nodeType === 8 || (k.nodeType === 1 && !(k as Element).hasAttribute("data-sh-nw") && (k as Element).classList.contains("sc-interp") && [...k.childNodes].every((c) => c.nodeType === 3)))) {
        const ts: Text[] = [];
        for (const k of ks) {
          if (k.nodeType === 3) ts.push(k as Text);
          else if (k.nodeType === 1) ts.push(...([...k.childNodes] as Text[]));
        }
        const en = ts.map((t) => refresh(t).en).join("");
        if (en.trim() && words.has(en)) {
          const v = words.translate(en, language);
          ts.forEach((t, i) => {
            const x = i ? "" : v;
            if (t.nodeValue !== x) t.nodeValue = x;
            seenText.set(t, { en: seenText.get(t)!.en, shown: x });
            done.add(t);
          });
        }
      }
      const attrs = seenAttr.get(el) ?? {};
      seenAttr.set(el, attrs);
      for (const a of ATTRS) {
        const cur = el.getAttribute(a);
        if (cur === null) continue;
        const o = attrs[a];
        const rec = !o || cur !== o.shown ? { en: cur, shown: cur } : o;
        const v = words.translate(rec.en, language);
        if (es && v === rec.en && /[A-Za-z]{2}/.test(v) && !words.has(rec.en)) out.add(v.trim());
        if (cur !== v) el.setAttribute(a, v);
        attrs[a] = { en: rec.en, shown: v };
      }
    }
  }
  return [...out];
}

const warned = new Set<string>();
/** In development, names each English text that has no row once (a gap in the word files); silent in production. */
export function warnGaps(gaps: readonly string[], dev: boolean = import.meta.env?.DEV === true, log: (m: string) => void = (m) => console.warn(m)): string[] {
  const fresh = dev ? gaps.filter((g) => !warned.has(g)) : [];
  for (const g of fresh) {
    warned.add(g);
    log(`words: no Spanish word for "${g}"`);
  }
  return fresh;
}

/**
 * The office layout's hook: keeps the frame in the person's language. Español always; English only when the company has
 * changed an English word (nothing else changes English, so English draws exactly as designed).
 */
export function useShellWords(language: Language, companyId: string, sources: WordSources = BROWSER_SOURCES): void {
  const [words, setWords] = useState<Words | null>(null);
  const [changes, setChanges] = useState<WordChanges>({});
  // Whether the page has been walked in a language other than plain English, so a change back to English walks it once more.
  const walked = useRef(false);
  useEffect(() => {
    let live = true;
    loadWords(companyId, sources).then(
      (w) => {
        if (!live) return;
        setWords(w);
        setChanges(w.changes);
      },
      () => undefined, // no words yet (offline before the first visit): the page stays as drawn; the next load tries again
    );
    return () => {
      live = false;
    };
  }, [sources, language, companyId]);
  useEffect(() => {
    document.documentElement.lang = language;
    if (!words) return;
    if (language === "en" && !hasChange(changes, "en")) {
      // Plain English draws as designed and needs no walk, except back from Español: one walk puts the English text back.
      if (walked.current) {
        walked.current = false;
        walkWords(document, words, "en");
      }
      return;
    }
    walked.current = true;
    let queued = false;
    const run = () => {
      queued = false;
      warnGaps(walkWords(document, words, language));
    };
    run();
    const watch = new MutationObserver(() => {
      if (!queued) {
        queued = true;
        queueMicrotask(run);
      }
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
    return () => watch.disconnect();
  }, [words, changes, language]);
}
