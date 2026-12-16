import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { checkWordChange, isPaperwork, makeWords, markersOf, MissingWordError, UNKNOWN_KEY, WORD_MAX, type WordFiles } from "../../app/lib/words";
import { LANGUAGES } from "../../app/lib/people";
import { viewerFrom } from "../../app/lib/viewer";
import { OfficeFrame } from "../../app/shell/Frame";
import { LIVE_LOCAL, officeBag } from "../../app/shell/popups/live";
import { PopupManager, POPUP_IDS } from "../../app/shell/popups/manager";
import { localStore } from "../../app/shell/popups/state";
import { BROWSER_SOURCES, forgetChangedWords, loadWords, walkWords, warnGaps, type WordSources } from "../../app/shell/words";
import rules from "../../app/words/rules.json";
import * as design from "../../fixtures/canvas/registry";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { ACTIONS, can, type Actor } from "../../server/authorize";
import { WORD_FILES, words as serverWords } from "../../server/words";
import { FDoc } from "../support/fake-dom";
import { NO_PEOPLE, viewerRecord } from "../support/viewer-record";
// @ts-expect-error: plain JavaScript module without type declarations
import { designFrom, duplicateKeys, findProblems, problems } from "../../scripts/words-check.mjs";
// @ts-expect-error: plain JavaScript module without type declarations
import { plan } from "../../scripts/ci-changes.mjs";

// A39a (plan 4.1, Stage 3; rows W57, W58, W60; 1.4h): two languages for the whole app. The word files, the one plain
// lookup, the shell's walk in the person's language, the check that fails CI on a missing word, and the offline cache.
// The database parts (append-only changed words, who may change one, history and restore, the member's own language) are
// in tests/integration/a39a-words.test.ts. Synthetic names only.

const files: WordFiles = { en, es };
const W = makeWords(files, rules);
const ROOT = join(__dirname, "..", "..");

describe("the word files and their check (npm run words:check)", () => {
  it("holds no problem: every English key has a Spanish twin, no text is empty, the value markers agree, the design's rows are all there", () => {
    expect(problems()).toEqual([]);
    expect(Object.keys(en)).toEqual(Object.keys(es));
    expect(Object.keys(en).length).toBeGreaterThan(3000);
  });

  it("finds a key spelled twice in a word file (JSON.parse would keep the later row silently), and the real files have none", () => {
    expect(duplicateKeys('{\n "app.you": "You",\n "app.x": "X",\n "app.you": "you"\n}')).toEqual(["app.you"]);
    expect(duplicateKeys('{\n "app.a": "x: \\"app.a\\": y",\n "app.b": "B"\n}')).toEqual([]);
    for (const f of ["en", "es"]) expect(duplicateKeys(readFileSync(join(ROOT, `public/words/${f}.json`), "utf8"))).toEqual([]);
  });

  it("fails on a key without its twin, an empty text, a dropped marker, a stale design row and a word asked for that no file holds", () => {
    const d = { en: { "a.b": "One {1}" }, es: { "a.b": "Uno {1}" }, rules: { open: [], name: [], clock: [] }, sentinels: ["P-1045"], skipped: [] };
    const ok = { en: { "a.b": "One {1}" }, es: { "a.b": "Uno {1}" }, design: d, rules: d.rules, asked: [] };
    expect(findProblems(ok)).toEqual([]);
    const run = (over: object) => findProblems({ ...ok, ...over }).join("\n");
    expect(run({ es: {} })).toContain("the English word a.b has no Spanish twin");
    expect(run({ en: { "a.b": "One {1}", "a.c": "Two" }, es: { "a.b": "Uno {1}" } })).toContain("a.c has no Spanish twin");
    expect(run({ es: { "a.b": "Uno {1}", "a.c": "Dos" } })).toContain("the Spanish word a.c has no English twin");
    expect(run({ es: { "a.b": "  " } })).toContain("es: a.b is empty");
    expect(run({ es: { "a.b": "Uno" } })).toContain("a.b: the two languages carry different value markers");
    expect(run({ es: { "a.b": "Uno {1} {2}" } })).toContain("different value markers");
    expect(run({ en: { "A b": "One {1}", "a.b": "One {1}" }, es: { "A b": "Uno {1}", "a.b": "Uno {1}" } })).toContain('the key "A b" is not');
    expect(run({ es: { "a.b": "Dos {1}" } })).toContain("a.b differs from the design's row");
    expect(run({ en: {}, es: {} })).toContain("the design's row a.b is not in the word file");
    expect(run({ en: { "a.b": "One {1}", "x.y": "Old" }, es: { "a.b": "Uno {1}", "x.y": "Viejo" } })).toContain("x.y is no longer a design row");
    // A word a task adds is an "app." key in both files, and design rows are not required to carry it.
    expect(run({ en: { "a.b": "One {1}", "app.x": "Hi" }, es: { "a.b": "Uno {1}", "app.x": "Hola" } })).toBe("");
    expect(run({ rules: { open: ["a.b"], name: [], clock: [] } })).toContain("differs from the design's row lists");
    expect(run({ en: { "a.b": "One {1}", "app.x": "P-1045 first visit" }, es: { "a.b": "Uno {1}", "app.x": "P-1045 primera visita" } })).toContain("app.x holds a sample name or job number");
    const asked = [{ file: "app/x.tsx", key: "app.nothing" }];
    expect(run({ asked })).toContain("app/x.tsx asks for the word app.nothing");
    expect(run({ asked, en: { "a.b": "One {1}", "app.nothing": "N" } })).toContain("which the word files do not hold in both languages");
  });

  it("reads the design's rows and row lists from the sample registry's source", () => {
    const text = `const CUSTOMERS = [\n  { name: 'Sam Sample' },\n];\nconst WORDS = [\n  ["a.b", "x", "One {1}", "Uno {1}"],\n  ["a.c", "x", "Call Sam Sample", "Llamar a Sam Sample"],\n  ["a.d", "x", "P-1045 visit", "Visita P-1045"],\n  ["a.e", "x", "P-1001 is ours", "P-1001 es nuestro"],\n];\nconst WORD_OPEN = ['a.b'];\nconst WORD_NAME_ROWS = ['n.r'];\nconst WORD_CLOCK_ROWS = ['c.r'], WORD_CLOCK = /x/;\n`;
    expect(designFrom(text)).toMatchObject({
      en: { "a.b": "One {1}", "a.e": "P-1001 is ours" },
      es: { "a.b": "Uno {1}", "a.e": "P-1001 es nuestro" },
      skipped: ["a.c", "a.d"], // a row that holds a sample customer's name or a sample job number is not copied; the company's own P-1001 is not a sample
      rules: { open: ["a.b"], name: ["n.r"], clock: ["c.r"] },
    });
    expect(() => designFrom(text.replace('["a.c", "x",', '["a.b", "x",'))).toThrow(/repeats the word key a.b/);
  });

  it("is run by CI: its own step in the Node check, and the check's own scripts are in package.json", () => {
    expect(JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts["words:check"]).toBe("node scripts/words-check.mjs");
    expect(readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8")).toContain("run: npm run words:check");
  });

  it("every word the code asks for by key (wordFor) is in both files, and no file is left out of the scan", () => {
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const n of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
        if (n.isDirectory()) n.name !== "node_modules" && n.name !== "generated" && n.name !== "legacy" && walk(`${dir}/${n.name}`);
        else if (/\.(ts|tsx)$/.test(n.name)) for (const m of readFileSync(join(ROOT, dir, n.name), "utf8").matchAll(/\bwordFor\(\s*["'`]([^"'`$]+)["'`]/g)) found.push(m[1]!);
      }
    };
    for (const d of ["app", "server"]) walk(d);
    for (const k of found) expect([en[k as keyof typeof en], es[k as keyof typeof es]], k).toSatisfy((v: unknown[]) => v.every((x) => typeof x === "string"));
  });
});

describe("CI routes the new files to the jobs that read them", () => {
  const pr = (...files: string[]) => plan({ event: "pull_request", files });
  it("runs the full Node check (and so words:check) for every word file, the check and its tests, and the other jobs for what they read", () => {
    for (const f of ["public/words/es.json", "public/words/en.json", "app/words/rules.json", "scripts/words-check.mjs", "app/lib/words.ts", "tests/unit/words.test.ts"]) expect(pr(f).checks, f).toBe("full");
    expect(pr("public/words/es.json")).toMatchObject({ e2e: true, database: false });
    expect(pr("public/sw.js").e2e).toBe(true);
    expect(pr("db/migrations/039_word_change.sql")).toMatchObject({ database: true, e2e: true });
    expect(pr("server/words.ts").database).toBe(true);
    expect(pr("tests/integration/a39a-words.test.ts").database).toBe(true);
    expect(pr("app/shell/words.ts").visual).toBe(true);
    // A pull request of documents alone takes the short path, which still runs the words check's neighbours.
    expect(pr("docs/tasks/A39a.md").checks).toBe("docs");
  });
});

describe("the lookup", () => {
  it("returns the word for a key in the person's language, and throws for a key with no word: there is no fallback", () => {
    expect(W.wordFor("registry.pipeline", "en")).toBe("Pipeline");
    expect(W.wordFor("registry.pipeline", "es")).toBe("Proyectos");
    expect(() => W.wordFor("registry.nothing", "es")).toThrow(MissingWordError);
    expect(() => W.wordFor("registry.nothing", "en")).toThrow('No word "registry.nothing" in English.');
    // A word missing from one language only is an error in that language, never English shown to a Spanish reader.
    const half = makeWords({ en: { "x.y": "Only" }, es: {} }, rules);
    expect(half.wordFor("x.y", "en")).toBe("Only");
    expect(() => half.wordFor("x.y", "es")).toThrow(/Español/);
  });

  it("text a person typed comes back exactly as typed, in both languages", () => {
    const typed = ["Gabe Rodriguez", "1408 E Aspen Ridge Pl", "  leading and trailing  ", "Call back after the storm, not before.", "Roof leaks over the Pipeline", "Dashboard of the day", "¿Cuándo vienen?", "Mon-Fri", ""];
    for (const t of typed) for (const l of LANGUAGES) expect(W.translate(t, l), `${l}: ${t}`).toBe(t);
  });

  it("gives unknown as desconocido and not entered as sin dato, and a missing value is never 0", () => {
    expect(W.translate("unknown", "es")).toBe("desconocido");
    expect(W.translate("Unknown", "es")).toBe("Desconocido");
    expect(W.translate("not entered", "es")).toBe("sin dato");
    expect(W.translate("unknown", "en")).toBe("unknown");
    expect(W.wordFor("popups.x-held-at-unknown", "es", [undefined])).toBe("desconocido en desconocido");
    expect(W.wordFor("popups.x-held-at-unknown", "es", [null])).toBe("desconocido en desconocido");
    expect(W.wordFor("popups.x-held-at-unknown", "es", [Number.NaN])).toBe("desconocido en desconocido");
    expect(W.wordFor("popups.x-held-at-unknown", "en", [undefined])).toBe("unknown held at unknown");
    expect(W.wordFor("popups.x-held-at-unknown", "es", [])).not.toMatch(/0/);
    expect(W.wordFor(UNKNOWN_KEY, "es")).toBe("desconocido");
    expect(W.wordFor("popups.x-held-at-unknown", "es", [0])).toBe("0 en desconocido"); // a real zero stays a zero
    // The rows' Spanish for unknown and not entered, over every row that holds either word, never carries a digit the English lacks.
    for (const [k, t] of Object.entries(en)) if (/unknown|not entered/.test(t)) expect(/\d/.test(es[k as keyof typeof es]) === /\d/.test(t), k).toBe(true);
  });

  it("keeps money, numbers and job numbers the same in both languages", () => {
    for (const v of ["$12,500.00", "−$1,200.00", "P-1001", "1,250 sq ft", "3.00/12", "12%", "$0.00", "(555) 010-0100"]) {
      for (const l of LANGUAGES) expect(W.translate(v, l), v).toBe(v);
      expect(W.wordFor("popups.x-held-at-unknown", "es", [v])).toBe(`${v} en desconocido`);
      expect(W.wordFor("popups.x-held-at-unknown", "en", [v])).toBe(`${v} held at unknown`);
    }
    expect(W.translate("10 held at unknown", "es")).toBe("10 en desconocido");
  });

  it("is the design's own lookup: every row's English turns into its Spanish, every pattern row fills the same, dates and joins follow", () => {
    const registry = design as unknown as { word: (t: string, l: string) => string; WORDS: [string, string, string, string][] };
    const exact = new Set<string>();
    const skipped = new Set(designFrom(readFileSync(join(ROOT, "fixtures/canvas/registry.ts"), "utf8")).skipped as string[]);
    expect(skipped.size, "the rows left out for holding a sample name or job number").toBe(10);
    let rows = 0;
    for (const [key, , english, spanish] of registry.WORDS) {
      if (skipped.has(key)) {
        expect(en[key as keyof typeof en], key).toBeUndefined();
        continue;
      }
      if (/\{\d#?\}/.test(english)) {
        const fill = (t: string) => t.replace(/\{(\d)#\}/g, "$1$1").replace(/\{(\d)\}/g, "unknown");
        expect(W.translate(fill(english), "es"), english).toBe(registry.word(fill(english), "Español"));
      } else if (!exact.has(english)) {
        exact.add(english);
        expect(W.translate(english, "es"), english).toBe(spanish === english ? english : registry.word(english, "Español"));
      }
      rows++;
    }
    expect(rows).toBeGreaterThan(3000);
    for (const t of ["Fri 4:52 pm", "Gabe, Fri Nov 6", "Saturday, Nov 14", "Mon Nov 16, 9:00 am to 11:00 am", "Today", "today", "Pipeline · Maps", "pipeline", "Nov 13 hail path"]) {
      expect(W.translate(t, "es"), t).toBe(registry.word(t, "Español"));
      expect(W.translate(t, "en"), t).toBe(registry.word(t, "English"));
    }
  });

  it("is the same lookup on the server (the files are read as part of the build)", () => {
    expect(WORD_FILES.en).toEqual(en);
    expect(serverWords().wordFor("registry.pipeline", "es")).toBe("Proyectos");
    expect(serverWords({ es: { "registry.pipeline": "Trabajos" } }).wordFor("registry.pipeline", "es")).toBe("Trabajos");
  });
});

describe("a changed word", () => {
  const changed = makeWords(files, rules, { es: { "registry.pipeline": "Trabajos", "popups.x-held-at-unknown": "{1} sin dato" }, en: { "registry.maps": "Charts" } });

  it("shows for every reader of that language, through the key and through the shell's text, and in no other language", () => {
    expect(changed.wordFor("registry.pipeline", "es")).toBe("Trabajos");
    expect(changed.translate("Pipeline", "es")).toBe("Trabajos");
    expect(changed.translate("pipeline", "es")).toBe("trabajos");
    expect(changed.translate("3 held at unknown", "es")).toBe("3 sin dato");
    expect(changed.translate("Maps", "en")).toBe("Charts");
    expect(changed.translate("Pipeline", "en")).toBe("Pipeline");
    expect(changed.translate("Maps", "es")).toBe("Mapas");
    expect(W.translate("Pipeline", "es")).toBe("Proyectos"); // the file's word, until a change exists
  });

  it("is checked: a marker dropped or added, an empty text, a bare number, paperwork, an unknown key and a long text are refused", () => {
    const c = (key: string, language: string, text: string) => checkWordChange(files, key, language, text);
    expect(c("registry.pipeline", "es", "  Trabajos  ")).toEqual({ ok: true, text: "Trabajos" });
    expect(c("popups.x-held-at-unknown", "es", "{1} sin dato")).toEqual({ ok: true, text: "{1} sin dato" });
    expect(c("popups.x-held-at-unknown", "es", "sin dato")).toMatchObject({ ok: false, code: "markers" });
    expect(c("popups.x-held-at-unknown", "es", "{1} {2} sin dato")).toMatchObject({ ok: false, code: "markers" });
    expect(c("registry.pipeline", "es", "Trabajos {1}")).toMatchObject({ ok: false, code: "markers" });
    expect(c("registry.pipeline", "es", "")).toMatchObject({ ok: false, code: "empty" });
    expect(c("registry.pipeline", "es", " \t ")).toMatchObject({ ok: false, code: "empty" });
    expect(c("registry.unknown-2", "es", "0")).toMatchObject({ ok: false, code: "number" });
    expect(c("registry.not-entered", "es", "$0.00")).toMatchObject({ ok: false, code: "number" });
    expect(c("registry.pipeline", "es", "x".repeat(WORD_MAX + 1))).toMatchObject({ ok: false, code: "too_long" });
    expect(c("registry.pipeline", "es", "x".repeat(WORD_MAX))).toMatchObject({ ok: true });
    expect(c("registry.pipeline", "es", "two\nlines")).toMatchObject({ ok: false, code: "invalid" });
    expect(c("registry.nothing", "es", "x")).toMatchObject({ ok: false, code: "unknown_key" });
    expect(c("registry.pipeline", "fr", "x")).toMatchObject({ ok: false, code: "invalid" });
    expect(c("registry.pipeline", "es", 4 as unknown as string)).toMatchObject({ ok: false, code: "invalid" });
    expect(markersOf("{1#} of {2}, {1}")).toEqual(["{1}", "{1}", "{2}"]);
  });

  it("cannot touch paperwork wording: every key of the paper block is refused, and none of the others is", () => {
    const paper = Object.keys(en).filter(isPaperwork);
    expect(paper.length).toBeGreaterThan(20);
    for (const k of paper) expect(checkWordChange(files, k, "es", "x"), k).toMatchObject({ ok: false, code: "paperwork" });
    expect(isPaperwork("registry.pipeline")).toBe(false);
    expect(isPaperwork("docbar.back")).toBe(false);
  });

  it("is the Owner/Admin's alone: the action that changes a word is one only Owner/Admin has", () => {
    const actor = (role: Actor["role"], grants = false): Actor => ({ userId: "u", companyId: "c", membershipId: "m", role, readinessGrant: grants, internalCostGrant: grants, historyConfirmGrant: grants });
    expect(can(actor("owner_admin"), "company.configure")).toBe(true);
    for (const g of [false, true]) {
      expect(can(actor("estimator", g), "company.configure")).toBe(false);
      expect(can(actor("crew", g), "company.configure")).toBe(false);
    }
    // Every member reads the company's changed words and sets their own language.
    for (const r of ["owner_admin", "estimator", "crew"] as const) expect(can(actor(r), "company.read")).toBe(true);
    expect(ACTIONS).not.toContain("words.manage");
  });
});

describe("the migration and routes", () => {
  const sql = readFileSync(join(ROOT, "db/migrations/039_word_change.sql"), "utf8");
  it("makes the changed words append-only with the house pattern: tenant row security, Owner/Admin guard, audit, no update, no delete, no truncate", () => {
    expect(sql).toMatch(/create table word_change/);
    expect(sql).toMatch(/force row level security/);
    expect(sql).toMatch(/grant select, insert on word_change to rooftec_app/);
    expect(sql).not.toMatch(/grant[^;]*(update|delete)[^;]*word_change/);
    expect(sql).toMatch(/before update or delete on word_change[^;]*append_only/);
    expect(sql).toMatch(/before truncate on word_change[^;]*append_only/);
    expect(sql).toMatch(/array\['owner_admin'\]::member_role\[\]/);
    expect(sql).toMatch(/after insert on word_change[^;]*audit_row/);
    expect(sql).toMatch(/refuse_link_writes/);
    expect(sql).toMatch(/key !~ '\^paper\[\.\]'/);
    for (const col of ["key", "language", "text", "note", "created_by", "created_at"]) expect(sql, col).toMatch(new RegExp(`\\n  ${col} `));
  });
  it("is the only migration this task adds, numbered after A14's 038 (later tasks add theirs after it)", () => {
    const all = readdirSync(join(ROOT, "db/migrations")).filter((f) => f.endsWith(".sql")).sort();
    expect(all.indexOf("039_word_change.sql")).toBe(all.indexOf("038_permission_store.sql") + 1);
    expect(all.filter((f) => /word_change/.test(f))).toEqual(["039_word_change.sql"]);
    expect(all.indexOf("039_word_change.sql")).toBeGreaterThan(all.indexOf("038_permission_store.sql"));
  });
});

// ---------- the shell in the person's language ----------

/** The real office frame, drawn as the layout draws it, for one viewer and one open popup. */
function frameHtml(language: "en" | "es", role: "owner_admin" | "estimator", popup: string | null, offline: boolean): string {
  const v = viewerFrom(viewerRecord({ userId: "u1", name: "Pat Example", role, companyName: "Example Roofing", language }));
  const m = new PopupManager(localStore());
  if (popup) m.open(popup, null);
  const bag = officeBag(m, {
    viewer: v, pathname: "/", side: { open: true, touched: false, toggle: () => undefined }, narrow: false, act: NO_PEOPLE, offline,
    keys: true, onKeys: () => undefined, query: "", onQuery: () => undefined, local: LIVE_LOCAL, onLocal: () => undefined, now: new Date("2026-11-25T15:00:00-06:00"),
  });
  return renderToStaticMarkup(createElement(OfficeFrame, { bag, children: null }));
}

/** What the synthetic viewer typed or was named: values, not fixed words. */
const TYPED = new Set(["Example Roofing", "Team 1", "Pat Example", "PE", "ER", "Example", "Pat Example, Estimator", "Pat Example, Owner"]);

describe("the shell reads in Español (the sweep)", () => {
  it("shows a member with Español no English fixed word: the real frame, every popup, both roles, online and offline", () => {
    const left = new Map<string, string>();
    for (const role of ["owner_admin", "estimator"] as const)
      for (const offline of [false, true])
        for (const popup of [null, ...POPUP_IDS]) {
          const doc = new FDoc(frameHtml("es", role, popup, offline));
          for (const t of walkWords(doc as unknown as Document, W, "es")) if (!TYPED.has(t)) left.set(t, `${role} ${popup} ${offline ? "offline" : "online"}`);
        }
    expect([...left.entries()]).toEqual([]);
  });

  it("covers every fixed word of every block of the shell's markup (generated from the pinned design): a literal with no row is named here with its reason", () => {
    // The only literals with no row. Each is a value or a label the design keeps in both languages on purpose.
    const KEPT = new Set([
      "Language / Idioma", // the language switch's own label, in both languages by design (data-sh-nw)
      "12 am", "6 am", "9:00 am", "10:00 am", // clock times: the calendar's axis, numbers with am or pm
      "This changed since you opened it. Carson DeYoung edited it at 10:09 am.", "The app sends this email for DeYoung Contracting.", // the design's sample company and owner: the rows are left out of the files (F33)
      "Owner on record: ", "Storm day: ", // the start of a line whose row holds the whole line with its value
    ]);
    const dir = join(ROOT, "app/ui/generated/_shell");
    const left: string[] = [];
    let seen = 0;
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".tsx"))) {
      const src = readFileSync(join(dir, f), "utf8");
      const lits = [...src.matchAll(/(?:^|>|\n)\{("(?:[^"\\]|\\.)*")\}/g), ...src.matchAll(/\b(?:aria-label|title|placeholder|alt|data-tip)=\{("(?:[^"\\]|\\.)*")\}/g)].map((m) => JSON.parse(m[1]!) as string);
      for (const s of lits) {
        if (!/[A-Za-z]{2}/.test(s)) continue;
        seen++;
        if (KEPT.has(s) || W.has(s) || W.translate(s, "es") !== s) continue; // a row, or a date, join or value the lookup turns
        left.push(`${f}: ${s}`);
      }
    }
    expect(seen).toBeGreaterThan(500);
    expect(left).toEqual([]);
  });

  it("turns the person's own language on the profile menu: English and Español, the person's own checked", () => {
    const html = frameHtml("es", "owner_admin", "P-07", false);
    expect(html).toMatch(/<button[^>]*aria-checked="false"[^>]*lang="en"|<button[^>]*lang="en"[^>]*aria-checked="false"/);
    expect(html).toMatch(/<button[^>]*aria-checked="true"[^>]*lang="es"|<button[^>]*lang="es"[^>]*aria-checked="true"/);
    expect(frameHtml("en", "owner_admin", "P-07", false)).toMatch(/lang="en"[^>]*aria-checked="true"|aria-checked="true"[^>]*lang="en"/);
  });

  it("turns the markup into Spanish and back, and leaves typed text alone", () => {
    const doc = new FDoc(frameHtml("en", "owner_admin", null, false));
    const before = doc.texts().join("|");
    walkWords(doc as unknown as Document, W, "es");
    const after = doc.texts();
    expect(after.join("|")).not.toBe(before);
    expect(after).toContain("Panel");
    expect(after).toContain("Example Roofing");
    expect(after).toContain("Team 1");
    // Back to English: the design's own words again, nothing left over from the Spanish walk.
    walkWords(doc as unknown as Document, W, "en");
    expect(doc.texts().join("|")).toBe(before);
    // A second walk in the same language writes nothing.
    walkWords(doc as unknown as Document, W, "es");
    const once = doc.texts().join("|");
    walkWords(doc as unknown as Document, W, "es");
    expect(doc.texts().join("|")).toBe(once);
  });

  it("changes nothing in English: the frame's text and attributes are what the design drew", () => {
    const html = frameHtml("en", "owner_admin", "P-07", false);
    const doc = new FDoc(html);
    const text = doc.texts().join("|");
    const attrs = (d: FDoc) => [...d.body.descendants()].flatMap((n) => (n instanceof Object && "attrs" in n ? [...(n as { attrs: Map<string, string> }).attrs.entries()].map(([k, v]) => `${k}=${v}`) : [])).join("|");
    const attrsBefore = attrs(doc);
    expect(walkWords(doc as unknown as Document, W, "en")).toEqual([]);
    expect(doc.texts().join("|")).toBe(text);
    expect(attrs(doc)).toBe(attrsBefore);
  });

  it("shows a changed English word to English readers, and a changed Spanish word to Spanish readers", () => {
    const changed = makeWords(files, rules, { en: { "registry.dashboard": "Home" }, es: { "registry.dashboard": "Inicio" } });
    const doc = new FDoc(frameHtml("en", "owner_admin", null, false));
    walkWords(doc as unknown as Document, changed, "en");
    expect(doc.texts()).toContain("Home");
    const doc2 = new FDoc(frameHtml("es", "owner_admin", null, false));
    walkWords(doc2 as unknown as Document, changed, "es");
    expect(doc2.texts()).toContain("Inicio");
    expect(doc2.texts()).not.toContain("Panel");
  });

  it("loads both word files and the changed words, and the page keeps its drawn words when none loads", async () => {
    const s: WordSources = { files: async () => files, changes: async () => ({ es: { "registry.pipeline": "Trabajos" } }) };
    const w = await loadWords("c-1", s);
    expect(w.translate("Pipeline", "es")).toBe("Trabajos");
    expect(w.files.en["registry.pipeline"]).toBe("Pipeline");
    await expect(loadWords("c-1", { files: async () => Promise.reject(new Error("offline")), changes: s.changes })).rejects.toThrow("offline");
    expect(typeof BROWSER_SOURCES.files).toBe("function");
  });
});

// ---------- the service worker: both word files and the changed words load offline ----------

describe("the service worker keeps both word files and the changed words for offline use (public/sw.js)", () => {
  type Handler = (e: { request: { url: string; method: string; mode: string }; respondWith(p: Promise<unknown>): void; waitUntil(p: Promise<unknown>): void }) => void;

  function boot(network: Record<string, string> | null) {
    const stores = new Map<string, Map<string, unknown>>();
    const handlers: Record<string, Handler> = {};
    const respond = (body: string) => ({ ok: true, status: 200, text: async () => body, clone() { return this; } });
    const cache = (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name)!;
      const key = (r: unknown) => new URL(typeof r === "string" ? r : (r as { url: string }).url, "https://app.test").pathname;
      return {
        put: async (r: unknown, v: unknown) => void m.set(key(r), v),
        match: async (r: unknown) => m.get(key(r)),
        add: async (r: unknown) => {
          const x = await fetchFn(typeof r === "string" ? r : (r as { url: string }).url);
          if (!x.ok) throw new Error("not ok");
          m.set(key(r), x);
        },
      };
    };
    let online = network;
    const fetchFn = async (r: unknown): Promise<{ ok: boolean; text(): Promise<string>; clone(): unknown }> => {
      const path = new URL(typeof r === "string" ? r : (r as { url: string }).url, "https://app.test").pathname;
      if (!online || !(path in online)) throw new Error("network down");
      return respond(online[path]!);
    };
    const self = {
      location: { origin: "https://app.test" },
      skipWaiting: async () => undefined,
      clients: { claim: async () => undefined },
      addEventListener: (name: string, h: Handler) => void (handlers[name] = h),
    };
    const context = vm.createContext({ self, caches: { open: async (n: string) => cache(n), keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n) }, fetch: fetchFn, URL, Response: class { static error() { return "error"; } constructor(public body: string, public init: unknown) {} }, setTimeout, Promise, Error });
    vm.runInContext(readFileSync(join(ROOT, "public/sw.js"), "utf8"), context);
    return {
      setOnline(n: Record<string, string> | null) { online = n; },
      stores,
      async install() { let p: Promise<unknown> = Promise.resolve(); handlers.install!({ request: { url: "", method: "GET", mode: "" }, respondWith() {}, waitUntil: (x) => void (p = x) }); await p; },
      async get(path: string) {
        let out: Promise<{ text(): Promise<string> } | string> | null = null;
        handlers.fetch!({ request: { url: "https://app.test" + path, method: "GET", mode: "cors" }, respondWith: (x) => void (out = x as typeof out), waitUntil() {} });
        return out ? await out : "not handled";
      },
    };
  }

  const FILES = { "/words/en.json": '{"a":"One"}', "/words/es.json": '{"a":"Uno"}' };
  const NET = { "/words/en.json": '{"a":"One"}', "/words/es.json": '{"a":"Uno"}', "/api/words": '{"changes":{"es":{"a":"Una"}}}' };

  it("saves both word files when it installs and answers them with no connection afterwards", async () => {
    const sw = boot(NET);
    await sw.install();
    expect(sw.stores.get("rooftec-shell-v3")!.has("/words/es.json")).toBe(true);
    sw.setOnline(null);
    for (const [path, body] of Object.entries(FILES)) expect(await (await sw.get(path) as unknown as { text(): Promise<string> }).text(), path).toBe(body);
  });

  it("saves the files on a first online visit when the install had no connection, then serves them offline", async () => {
    const sw = boot(null);
    await sw.install();
    sw.setOnline(NET);
    for (const path of Object.keys(FILES)) await sw.get(path);
    sw.setOnline(null);
    for (const [path, body] of Object.entries(FILES)) expect(await (await sw.get(path) as unknown as { text(): Promise<string> }).text(), path).toBe(body);
  });

  it("never caches the company's changed words or any other API answer in the shared cache", async () => {
    const sw = boot(NET);
    await sw.install();
    expect(await sw.get("/api/words")).toBe("not handled");
    expect([...sw.stores.get("rooftec-shell-v3")!.keys()].sort()).toEqual(["/words/en.json", "/words/es.json"]);
    expect(await sw.get("/api/projects")).toBe("not handled");
    expect(await sw.get("/api/me")).toBe("not handled");
    expect(await sw.get("/api/words/history")).toBe("not handled");
  });
});

describe("the company's changed words on the device, and the one cache name", () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { m, s: { get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => void m.delete(k), getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } };
  };
  it("is forgotten at sign-out, for every company", () => {
    const { m, s } = mem();
    m.set("rooftec.words.c-1", "{}");
    m.set("rooftec.words.c-2", "{}");
    m.set("other", "keep");
    forgetChangedWords(s);
    expect([...m.keys()]).toEqual(["other"]);
    forgetChangedWords(null); // no storage: nothing to do
  });
  it("the crew page's cache name is the service worker's", () => {
    const sw = readFileSync(join(ROOT, "public/sw.js"), "utf8").match(/const SHELL = "([^"]+)"/)![1];
    const offline = readFileSync(join(ROOT, "app/lib/offline.ts"), "utf8").match(/SHELL_CACHE = "([^"]+)"/)![1];
    expect(offline).toBe(sw);
  });
  it("names a missing word once in development, and never in production", () => {
    const seen: string[] = [];
    expect(warnGaps(["Zzz gap"], true, (m) => seen.push(m))).toEqual(["Zzz gap"]);
    expect(warnGaps(["Zzz gap"], true, (m) => seen.push(m))).toEqual([]);
    expect(warnGaps(["Yyy gap"], false, (m) => seen.push(m))).toEqual([]);
    expect(seen).toEqual(['words: no Spanish word for "Zzz gap"']);
  });
  it("refuses to turn unknown or not entered into a zero word", () => {
    for (const t of ["cero", "O", "0", "None"]) expect(checkWordChange(files, "registry.unknown-2", "es", t).ok, t).toBe(false);
    expect(checkWordChange(files, "registry.not-entered", "es", "sin registrar").ok).toBe(true);
  });
});
