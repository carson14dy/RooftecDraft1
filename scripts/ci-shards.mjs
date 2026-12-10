// Coverage proof for the sharded CI jobs (ci-shard brief): the shards together ran every test, each exactly once.
//
//   node scripts/ci-shards.mjs playwright [--listed] <list.json> <report.json...>
//       <list.json> is the unsharded `playwright test --list --reporter=json`; the reports are the shards' JSON reports.
//       The union of the reports must equal the list as a multiset of (file, title path, project), and every test in a
//       report must have at least one result (--listed: the reports are --list output with no results, for a local proof).
//   node scripts/ci-shards.mjs vitest <glob | files.json> <report.json...>
//       The files in the shards' Vitest JSON reports must equal the files the config includes (a glob such as
//       "tests/integration/**/*.test.ts", or a JSON array of relative paths), each exactly once.
//
// Prints a per-shard count and appends it to $GITHUB_STEP_SUMMARY when that is set; exits 1 and lists the missing,
// duplicate and extra tests when the shards do not add up. Plain Node, no packages: the aggregator jobs run it after npm ci.
import { appendFileSync, globSync, readFileSync } from "node:fs";
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const SEP = " > ";

/** Every test of a Playwright JSON report: its identity (file, describe titles, test title, project) and its results. */
export function playwrightTests(report) {
  const out = [];
  const walk = (suite, titles) => {
    // The file-level suite is titled with the file's name; its path is already the first part of the key.
    const here = suite.file !== undefined && suite.title === suite.file ? titles : suite.title ? [...titles, suite.title] : titles;
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        out.push({ key: [spec.file ?? suite.file ?? "", ...here, spec.title].join(SEP) + ` [${t.projectName ?? ""}]`, results: (t.results ?? []).length });
      }
    }
    for (const s of suite.suites ?? []) walk(s, here);
  };
  for (const s of report.suites ?? []) walk(s, []);
  return out;
}

const tally = (keys) => {
  const m = new Map();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
};

/** Compares what was expected with what ran, as multisets. Returns the three lists a failure message needs. */
export function compare(expected, actual) {
  const e = tally(expected);
  const a = tally(actual);
  const missing = [];
  const duplicate = [];
  const extra = [];
  for (const [k, n] of e) {
    const got = a.get(k) ?? 0;
    if (got < n) missing.push(k);
    else if (got > n) duplicate.push(`${k} (ran ${got} times, expected ${n})`);
  }
  for (const k of a.keys()) if (!e.has(k)) extra.push(k);
  return { missing, duplicate, extra };
}

const listOf = (title, items) => (items.length ? [`${title} (${items.length}):`, ...items.map((i) => `  ${i}`)] : []);

/** Playwright: `list` is the unsharded list report, `shards` the shard reports. */
export function verifyPlaywright(list, shards, { listed = false } = {}) {
  const expected = playwrightTests(list).map((t) => t.key);
  const perShard = shards.map((r) => playwrightTests(r));
  const all = perShard.flat();
  const { missing, duplicate, extra } = compare(expected, all.map((t) => t.key));
  const noResult = listed ? [] : all.filter((t) => t.results === 0).map((t) => t.key);
  const errors = [...listOf("missing: in the unsharded list but run by no shard", missing), ...listOf("duplicate: run by more than one shard", duplicate), ...listOf("extra: run but not in the unsharded list", extra), ...listOf("no result: listed in a report but never run", noResult)];
  if (expected.length === 0) errors.push("the unsharded list holds no tests");
  const summary = [...perShard.map((t, i) => `shard ${i + 1} of ${perShard.length}: ${t.length} tests`), `all shards: ${all.length} tests, unsharded list: ${expected.length} tests`];
  return { ok: errors.length === 0, errors, summary };
}

/** Vitest: `expectedFiles` as the config includes them, `shards` the shard JSON reports; names are made relative to `cwd`. */
export function verifyVitest(expectedFiles, shards, cwd = process.cwd()) {
  const rel = (n) => relative(cwd, n).split(sep).join("/");
  const perShard = shards.map((r) => (r.testResults ?? []).map((f) => rel(f.name)));
  const all = perShard.flat();
  const { missing, duplicate, extra } = compare(expectedFiles, all);
  const errors = [...listOf("missing: included by the config but run by no shard", missing), ...listOf("duplicate: run by more than one shard", duplicate), ...listOf("extra: run but not included by the config", extra)];
  if (expectedFiles.length === 0) errors.push("the config includes no test files");
  const summary = [...perShard.map((t, i) => `shard ${i + 1} of ${perShard.length}: ${t.length} files`), `all shards: ${all.length} files, config: ${expectedFiles.length} files`];
  return { ok: errors.length === 0, errors, summary };
}

function main(argv) {
  const listed = argv.includes("--listed");
  const [kind, first, ...reports] = argv.filter((a) => a !== "--listed");
  if ((kind !== "playwright" && kind !== "vitest") || !first || reports.length === 0) {
    console.error("usage: ci-shards.mjs playwright [--listed] <list.json> <report.json...>\n       ci-shards.mjs vitest <glob | files.json> <report.json...>");
    return 2;
  }
  let result;
  if (kind === "playwright") {
    result = verifyPlaywright(readJson(first), reports.map(readJson), { listed });
  } else {
    const files = first.endsWith(".json") ? readJson(first) : globSync(first).map((f) => f.split(sep).join("/"));
    result = verifyVitest(files, reports.map(readJson));
  }
  const text = [`${kind} shard coverage: ${result.ok ? "complete" : "INCOMPLETE"}`, ...result.summary, ...result.errors].join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, "```\n" + text + "\n```\n");
  return result.ok ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
