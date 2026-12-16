// The word files and their check (A39a; plan 1.4h, rows W57, W58, W60).
//
//   node scripts/words-check.mjs          the check CI runs (npm run words:check)
//   node scripts/words-check.mjs --sync   rewrite the design's rows in the word files from the sample registry
//
// One word file per language, English and Español, one flat map of key to text each: public/words/en.json and
// public/words/es.json (public/, so the browser fetches them and the service worker keeps them for offline use).
// The design's own rows (about 3,100: the shell, the kit and every drawn screen) come from the sample registry
// (fixtures/canvas/registry.ts), which the port tool writes from the pinned design and which must stay byte-faithful, so
// the rows are copied from it by --sync and never moved. A word a task adds itself is a key beginning "app." in both files;
// --sync leaves those alone. app/words/rules.json holds the three row lists the design's lookup reads (open rows, name
// rows, clock rows), copied the same way.
//
// The check fails when: a key has no twin in the other language; a text is empty; the two languages' texts carry different
// value markers ({1}, {2}); a key spelled twice in one file; a key is spelled outside the key format; a design row is missing, changed or no longer in the
// design (a row that holds a sample name or job number is left out of the files on purpose, see sampleSentinels); a changed rules list; or code asks for a word by key (wordFor("..."), the one lookup) that no file holds. There
// is no fallback anywhere: a missing word is an error here and a thrown error at run time.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FILES = { en: "public/words/en.json", es: "public/words/es.json", rules: "app/words/rules.json" };
export const KEY = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
export const APP_PREFIX = "app.";

const markers = (t) => [...t.matchAll(/\{(\d)#?\}/g)].map((m) => `{${m[1]}}`).sort().join("");

/**
 * The sample names and job numbers the production build must not hold (tests/unit/client-bundle.test.ts reads the same
 * list): every sample customer's name, every sample job number but the company's own development job P-1001, and the
 * plan's three named sentinels. The word files are fetched by the browser and bundled into the server, so a design row
 * that translates a sample notice ("P-1045 first visit 11:00 am") is not copied into them: no screen the app draws can
 * hold it, and the task that builds the screen adds the row for its real text, as a pattern ("{1} first visit {2}").
 */
export function sampleSentinels(registryText) {
  const at = registryText.indexOf("const CUSTOMERS = [");
  const block = at < 0 ? "" : registryText.slice(at, registryText.indexOf("];", at));
  const names = [...block.matchAll(/name: '([^']+)'/g)].map((m) => m[1]).filter((n) => n !== "DeYoung Contracting");
  const jobs = (registryText.match(/P-10\d\d/g) ?? []).filter((id) => id !== "P-1001");
  // The sample company's and the sample owner's full names are served to anyone who loads a word file (F33: no typed company name).
  return [...new Set(["Lindgren", "P-1039", "Larkspur", "DeYoung", ...names, ...jobs])];
}

/** The design's rows and row lists, read from the sample registry's source. Rows that hold a sample name are listed in `skipped`. */
export function designFrom(registryText) {
  const array = (name) => {
    const a = registryText.indexOf(`const ${name} = [`);
    if (a < 0) throw new Error(`fixtures/canvas/registry.ts has no ${name}`);
    const b = registryText.indexOf("];", a);
    return new Function(`return ${registryText.slice(a + `const ${name} = `.length, b + 1)}`)();
  };
  const line = (name) => {
    const m = registryText.match(new RegExp(`${name} = (\\[[^\\]]*\\])`));
    if (!m) throw new Error(`fixtures/canvas/registry.ts has no ${name}`);
    return new Function(`return ${m[1]}`)();
  };
  const rows = array("WORDS");
  const sentinels = sampleSentinels(registryText);
  const en = {}, es = {}, seen = new Set(), skipped = [];
  for (const [key, , english, spanish] of rows) {
    if (seen.has(key)) throw new Error(`the design repeats the word key ${key}`);
    seen.add(key);
    if (sentinels.some((w) => english.includes(w) || spanish.includes(w))) {
      skipped.push(key);
      continue;
    }
    en[key] = english;
    es[key] = spanish;
  }
  return { en, es, skipped, sentinels, rules: { open: array("WORD_OPEN"), name: line("WORD_NAME_ROWS"), clock: line("WORD_CLOCK_ROWS") } };
}

const read = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const write = (p, v) => writeFileSync(join(ROOT, p), JSON.stringify(v, null, 1) + "\n");

/** The keys a word file's text spells twice. JSON.parse keeps the last one silently, so a repeated key must be found in the text itself (the files hold one "key": "text" row per line). */
export function duplicateKeys(text) {
  const seen = new Set(), twice = new Set();
  for (const m of text.matchAll(/^\s*("(?:[^"\\]|\\.)*")\s*:/gm)) {
    const k = JSON.parse(m[1]);
    if (seen.has(k)) twice.add(k);
    seen.add(k);
  }
  return [...twice];
}

/** Every file under the folders whose text asks for a word by key: wordFor("key"). */
function keysAsked() {
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(join(ROOT, dir))) {
      const rel = `${dir}/${name}`;
      if (name === "node_modules" || name === "generated" || name === "legacy") continue;
      if (statSync(join(ROOT, rel)).isDirectory()) walk(rel);
      else if (/\.(ts|tsx|js|mjs)$/.test(name)) {
        for (const m of readFileSync(join(ROOT, rel), "utf8").matchAll(/\bwordFor\(\s*["'`]([^"'`$]+)["'`]/g)) found.push({ file: rel, key: m[1] });
      }
    }
  };
  for (const dir of ["app", "server", "packages"]) if (existsSync(join(ROOT, dir))) walk(dir);
  return found;
}

/** The problems in word files, as sentences. Pure: `design` is designFrom's answer, `asked` the keys code asks for ({ file, key }). */
export function findProblems({ en, es, design, rules, asked }) {
  const out = [];
  const files = { en, es };
  for (const k of Object.keys(en)) if (!(k in es)) out.push(`the English word ${k} has no Spanish twin`);
  for (const k of Object.keys(es)) if (!(k in en)) out.push(`the Spanish word ${k} has no English twin`);
  for (const [lang, f] of Object.entries(files)) {
    for (const [k, t] of Object.entries(f)) {
      if (!KEY.test(k)) out.push(`${lang}: the key "${k}" is not lower-case words joined by "." or "-"`);
      if (typeof t !== "string" || !t.trim()) out.push(`${lang}: ${k} is empty`);
    }
  }
  for (const [lang, f] of Object.entries(files)) {
    for (const [k, t] of Object.entries(f)) if (typeof t === "string" && (design.sentinels ?? []).some((w) => t.includes(w))) out.push(`${lang}: ${k} holds a sample name or job number, which the production build must not carry`);
  }
  for (const k of Object.keys(en)) if (k in es && typeof en[k] === "string" && typeof es[k] === "string" && markers(en[k]) !== markers(es[k])) out.push(`${k}: the two languages carry different value markers`);
  const behind = "run npm run words:sync";
  for (const [lang, f] of Object.entries(files)) {
    for (const [k, t] of Object.entries(design[lang])) {
      if (!(k in f)) out.push(`${lang}: the design's row ${k} is not in the word file (${behind})`);
      else if (f[k] !== t) out.push(`${lang}: ${k} differs from the design's row (${behind})`);
    }
    for (const k of Object.keys(f)) if (!k.startsWith(APP_PREFIX) && !(k in design[lang])) out.push(`${lang}: ${k} is no longer a design row and is not an "${APP_PREFIX}" word (${behind})`);
  }
  if (JSON.stringify(rules) !== JSON.stringify(design.rules)) out.push(`${FILES.rules} differs from the design's row lists (${behind})`);
  for (const { file, key } of asked) if (!(key in en) || !(key in es)) out.push(`${file} asks for the word ${key}, which the word files do not hold in both languages`);
  return out;
}

/** The problems with the word files as they stand in the repository. */
export function problems() {
  const files = {};
  for (const lang of ["en", "es", "rules"]) {
    try {
      files[lang] = read(FILES[lang]);
    } catch (e) {
      return [`${FILES[lang]} cannot be read: ${e.message}`];
    }
  }
  const repeated = [];
  for (const lang of ["en", "es"]) for (const k of duplicateKeys(readFileSync(join(ROOT, FILES[lang]), "utf8"))) repeated.push(`${lang}: the key ${k} is spelled twice in ${FILES[lang]}, and the later row silently replaces the first`);
  if (repeated.length) return repeated;
  for (const lang of ["en", "es"]) if (!files[lang] || typeof files[lang] !== "object" || Array.isArray(files[lang])) return [`${FILES[lang]} is not one map of key to text`];
  let design;
  try {
    design = designFrom(readFileSync(join(ROOT, "fixtures/canvas/registry.ts"), "utf8"));
  } catch (e) {
    return [e.message];
  }
  return findProblems({ en: files.en, es: files.es, design, rules: files.rules, asked: keysAsked() });
}

/** Copies the design's rows into the word files: design keys are rewritten, "app." keys are kept after them. */
export function sync() {
  const design = designFrom(readFileSync(join(ROOT, "fixtures/canvas/registry.ts"), "utf8"));
  for (const lang of ["en", "es"]) {
    const old = existsSync(join(ROOT, FILES[lang])) ? read(FILES[lang]) : {};
    const mine = Object.fromEntries(Object.entries(old).filter(([k]) => k.startsWith(APP_PREFIX)));
    write(FILES[lang], { ...design[lang], ...mine });
  }
  write(FILES.rules, design.rules);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes("--sync")) {
    sync();
    console.log("words: the design's rows copied into", FILES.en, FILES.es, FILES.rules);
  } else {
    const list = problems();
    if (list.length) {
      console.error(`words:check failed (${list.length}):\n` + list.slice(0, 40).map((p) => "  " + p).join("\n") + (list.length > 40 ? `\n  ... and ${list.length - 40} more` : ""));
      process.exit(1);
    }
    const n = Object.keys(read(FILES.en)).length;
    console.log(`words:check ok: ${n} keys in English, ${n} in Español, every key has its twin`);
  }
}
