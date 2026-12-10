// ci-shard (Carson, 2026-12-10): the canvas crawl is split across four jobs, and scripts/ci-shards.mjs proves from the
// shards' JSON reports that together they ran every test exactly once. Two parts:
// 1. tests/e2e/canvas-gate/shard.ts: the split is a property of every shard count (disjoint, complete, order kept, the
//    popup suite once, balanced), not a fixed assignment.
// 2. scripts/ci-shards.mjs: the coverage proof, on synthetic Playwright and Vitest reports.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// @ts-expect-error: plain JavaScript module without type declarations
import { compare, playwrightTests, verifyPlaywright, verifyVitest } from "../../scripts/ci-shards.mjs";
import { PAGES } from "../e2e/canvas-gate/pages";
import { pageTitle, parseShard, runsPopupSuite, shardPages, WEIGHT_FULL, WEIGHT_TOP } from "../e2e/canvas-gate/shard";

const ROOT = process.cwd();
const COUNTS = [1, 2, 3, 4, 5, 6, 7, 8];
const weight = (p: { depth?: string }) => (p.depth === "top" ? WEIGHT_TOP : WEIGHT_FULL);
const shardsOf = <T extends { depth?: "full" | "top" }>(pages: readonly T[], total: number) => Array.from({ length: total }, (_, i) => shardPages(pages, { index: i + 1, total }));

describe("shard.ts: parseShard", () => {
  it("unset or empty is no shard", () => {
    expect(parseShard(undefined)).toBeNull();
    expect(parseShard("")).toBeNull();
  });

  it("reads k/N", () => {
    expect(parseShard("1/1")).toEqual({ index: 1, total: 1 });
    expect(parseShard("3/4")).toEqual({ index: 3, total: 4 });
    expect(parseShard("12/12")).toEqual({ index: 12, total: 12 });
  });

  it("throws on anything else: a typo must not crawl everything or nothing", () => {
    for (const v of ["0/4", "5/4", "1/0", "0/0", "-1/4", "1/-4", "1.5/4", "a/b", "1", "1/", "/4", "1/4/4", " 1/4", "1/4 ", "1-4", "01x/4", "99999999999999999999/99999999999999999999"]) {
      expect(() => parseShard(v), v).toThrow(/CANVAS_GATE_SHARD/);
    }
  });
});

describe("shard.ts: shardPages splits the pages of pages.ts for every shard count", () => {
  it("no shard is every page, in order", () => {
    expect(shardPages(PAGES, null)).toEqual(PAGES);
  });

  it("the shards are disjoint, together are exactly PAGES, and keep pages.ts order inside themselves (N = 1..8)", () => {
    for (const total of COUNTS) {
      const shards = shardsOf(PAGES, total);
      const all = shards.flat();
      expect(all, `N=${total}`).toHaveLength(PAGES.length);
      expect(new Set(all).size, `N=${total}`).toBe(PAGES.length);
      expect([...all].sort((a, b) => PAGES.indexOf(a) - PAGES.indexOf(b)), `N=${total}`).toEqual(PAGES);
      for (const s of shards) expect(s.map((p) => PAGES.indexOf(p)), `N=${total}`).toEqual(s.map((p) => PAGES.indexOf(p)).sort((a, b) => a - b));
      // pages.ts has no repeated address, so the describe titles (and so the test titles) stay unique across the shards
      expect(new Set(all.map(pageTitle)).size, `N=${total}`).toBe(PAGES.length);
    }
  });

  it("the popup suite (a5-popups) runs in exactly one shard, the last, and with no shard at all (N = 1..8)", () => {
    expect(runsPopupSuite(null)).toBe(true);
    for (const total of COUNTS) {
      const runs = Array.from({ length: total }, (_, i) => runsPopupSuite({ index: i + 1, total }));
      expect(runs.filter(Boolean), `N=${total}`).toHaveLength(1);
      expect(runs[total - 1], `N=${total}`).toBe(true);
    }
  });

  it("is deterministic", () => {
    for (const total of COUNTS) expect(shardsOf(PAGES, total)).toEqual(shardsOf(PAGES, total));
  });

  it("is balanced: no shard is heavier than the average plus the heaviest page (the longest-processing-time bound), N = 1..8", () => {
    const total = PAGES.reduce((n, p) => n + weight(p), 0);
    for (const n of COUNTS) {
      const loads = shardsOf(PAGES, n).map((s) => s.reduce((a, p) => a + weight(p), 0));
      expect(Math.max(...loads), `N=${n}: ${loads}`).toBeLessThanOrEqual(total / n + WEIGHT_FULL);
      expect(loads.reduce((a, b) => a + b, 0)).toBe(total);
    }
  });

  it("weighs a page at depth full 10 and at depth top 1: the shell template stands alone against the top pages at N = 4", () => {
    expect([WEIGHT_FULL, WEIGHT_TOP]).toEqual([10, 1]);
    const full = PAGES.filter((p) => p.depth !== "top");
    expect(full.map((p) => p.board)).toEqual(["_Shell"]);
    const shards = shardsOf(PAGES, 4);
    expect(shards[0]!.map((p) => p.board)).toEqual(["_Shell"]);
    expect(shards.slice(1).map((s) => s.length)).toEqual([10, 9, 9]);
  });

  it("puts a tie on the lowest shard index, and a heavy page before the light ones", () => {
    const pages = [{ depth: "top" as const }, { depth: "top" as const }, { depth: "top" as const }, { depth: "top" as const }];
    expect(shardsOf(pages, 3).map((s) => s.map((p) => pages.indexOf(p)))).toEqual([[0, 3], [1], [2]]);
    const mixed = [{ depth: "top" as const }, { depth: "top" as const }, { depth: "full" as const }, { depth: "top" as const }];
    expect(shardsOf(mixed, 2).map((s) => s.map((p) => mixed.indexOf(p)))).toEqual([[2], [0, 1, 3]]);
    // a page with no depth is a full page
    expect(shardsOf([{}, { depth: "top" as const }], 2).map((s) => s.length)).toEqual([1, 1]);
  });

  it("more shards than pages leaves some empty and loses none", () => {
    const pages = [{ depth: "top" as const }, { depth: "top" as const }];
    expect(shardsOf(pages, 5).map((s) => s.length)).toEqual([1, 1, 0, 0, 0]);
    expect(shardsOf([], 3)).toEqual([[], [], []]);
  });

  it("every page appears under the title the spec gives it", () => {
    expect(pageTitle({ board: "Pipeline", path: "/pipeline" })).toBe("Pipeline at /pipeline (owner)");
    expect(pageTitle({ board: "X", path: "/x", view: "gc" })).toBe("X at /x (gc)");
    const spec = readFileSync(join(ROOT, "tests/e2e/canvas-gate/canvas-gate.spec.ts"), "utf8");
    expect(spec).toContain("test.describe(pageTitle(gp)");
    expect(spec).toContain("shardPages(PAGES, parseShard(process.env.CANVAS_GATE_SHARD))");
    const config = readFileSync(join(ROOT, "tests/e2e/canvas-gate/playwright.config.ts"), "utf8");
    expect(config).toContain("runsPopupSuite(parseShard(process.env.CANVAS_GATE_SHARD))");
  });

  it("shard.ts and pages.ts import types only, so Node can load them with type stripping", () => {
    for (const f of ["shard.ts", "pages.ts"]) {
      const src = readFileSync(join(ROOT, "tests/e2e/canvas-gate", f), "utf8");
      const imports = [...src.matchAll(/^import .*$/gm)].map((m) => m[0]);
      for (const i of imports) expect(i, f).toMatch(/^import type /);
    }
  });
});

// ---- scripts/ci-shards.mjs ----

type Case = { file: string; titles: string[]; project: string; results: number };
/** A Playwright JSON report shaped like the real one: root suites by file, describe suites inside, specs with tests. */
function report(cases: Case[]) {
  const files = new Map<string, Case[]>();
  for (const c of cases) files.set(c.file, [...(files.get(c.file) ?? []), c]);
  return {
    suites: [...files].map(([file, cs]) => {
      const root = { title: file, file, specs: [] as unknown[], suites: [] as unknown[] };
      for (const c of cs) {
        let at = root;
        for (const t of c.titles.slice(0, -1)) {
          let next = at.suites.find((s) => (s as { title: string }).title === t) as typeof root | undefined;
          if (!next) at.suites.push((next = { title: t, file, specs: [], suites: [] }));
          at = next;
        }
        at.specs.push({ title: c.titles.at(-1), file, tests: [{ projectName: c.project, results: Array.from({ length: c.results }, () => ({ status: "passed" })) }] });
      }
      return root;
    }),
  };
}
const t = (file: string, page: string, check: string, over: Partial<Case> = {}): Case => ({ file, titles: [page, check], project: "gate", results: 1, ...over });
const ALL: Case[] = [t("a.spec.ts", "P1", "1. one"), t("a.spec.ts", "P1", "2. two"), t("a.spec.ts", "P2", "1. one"), t("b.spec.ts", "P3", "1. one"), { file: "c.spec.ts", titles: ["top level"], project: "gate", results: 1 }];
const listOf = (cases: Case[]) => report(cases.map((c) => ({ ...c, results: 0 })));

describe("scripts/ci-shards.mjs: playwright", () => {
  it("reads the file, describe titles, test title and project of every test", () => {
    expect(playwrightTests(report(ALL)).map((x: { key: string }) => x.key)).toEqual([
      "a.spec.ts > P1 > 1. one [gate]",
      "a.spec.ts > P1 > 2. two [gate]",
      "a.spec.ts > P2 > 1. one [gate]",
      "b.spec.ts > P3 > 1. one [gate]",
      "c.spec.ts > top level [gate]",
    ]);
  });

  it("passes when the shards together ran every listed test once, however they are split", () => {
    const r = verifyPlaywright(listOf(ALL), [report(ALL.slice(0, 2)), report(ALL.slice(2, 3)), report(ALL.slice(3))]);
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.summary).toEqual(["shard 1 of 3: 2 tests", "shard 2 of 3: 1 tests", "shard 3 of 3: 2 tests", "all shards: 5 tests, unsharded list: 5 tests"]);
    // an empty shard is a shard too
    expect(verifyPlaywright(listOf(ALL), [report(ALL), report([])]).ok).toBe(true);
  });

  it("names a test no shard ran", () => {
    const r = verifyPlaywright(listOf(ALL), [report(ALL.slice(0, 2)), report(ALL.slice(3))]);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("missing: in the unsharded list but run by no shard (1)");
    expect(r.errors.join("\n")).toContain("a.spec.ts > P2 > 1. one [gate]");
  });

  it("names a test two shards ran", () => {
    const r = verifyPlaywright(listOf(ALL), [report(ALL.slice(0, 3)), report(ALL.slice(2))]);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("duplicate: run by more than one shard (1)");
    expect(r.errors.join("\n")).toContain("a.spec.ts > P2 > 1. one [gate] (ran 2 times, expected 1)");
  });

  it("names a test the unsharded list does not have", () => {
    const stray = t("a.spec.ts", "P9", "1. one");
    const r = verifyPlaywright(listOf(ALL), [report([...ALL, stray])]);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("extra: run but not in the unsharded list (1)");
    expect(r.errors.join("\n")).toContain("a.spec.ts > P9 > 1. one [gate]");
  });

  it("tells projects apart, and counts a test that exists twice in the list twice", () => {
    const two = [t("g.spec.ts", "P", "x", { project: "one" }), t("g.spec.ts", "P", "x", { project: "two" })];
    expect(verifyPlaywright(listOf(two), [report(two)]).ok).toBe(true);
    expect(verifyPlaywright(listOf(two), [report([two[0]!])]).ok).toBe(false);
    const twice = [two[0]!, two[0]!];
    expect(verifyPlaywright(listOf(twice), [report(twice)]).ok).toBe(true);
    expect(verifyPlaywright(listOf(twice), [report([twice[0]!])]).ok).toBe(false);
  });

  it("fails a test that is in a report but has no result: it was listed, never run", () => {
    const r = verifyPlaywright(listOf(ALL), [report([...ALL.slice(0, 4), { ...ALL[4]!, results: 0 }])]);
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("no result: listed in a report but never run (1)");
    expect(r.errors.join("\n")).toContain("c.spec.ts > top level [gate]");
    // --listed: the reports are --list output, which has no results, and the rest still has to add up
    expect(verifyPlaywright(listOf(ALL), [listOf(ALL.slice(0, 2)), listOf(ALL.slice(2))], { listed: true }).ok).toBe(true);
    expect(verifyPlaywright(listOf(ALL), [listOf(ALL.slice(0, 2))], { listed: true }).ok).toBe(false);
  });

  it("a skipped test counts: it has a result", () => {
    const skipped = { ...ALL[0]!, results: 1 };
    expect(verifyPlaywright(listOf([skipped]), [report([skipped])]).ok).toBe(true);
  });

  it("an empty list proves nothing and fails", () => {
    expect(verifyPlaywright({ suites: [] }, [{ suites: [] }]).ok).toBe(false);
  });

  it("compare() reports each kind of difference once", () => {
    expect(compare(["a", "b", "b"], ["a", "b", "c", "a"])).toEqual({ missing: ["b"], duplicate: ["a (ran 2 times, expected 1)"], extra: ["c"] });
  });
});

describe("scripts/ci-shards.mjs: vitest", () => {
  const rep = (...names: string[]) => ({ testResults: names.map((n) => ({ name: join(ROOT, n), status: "passed", assertionResults: [] })) });
  const files = ["tests/integration/a.test.ts", "tests/integration/b.test.ts", "tests/integration/sub/c.test.ts"];

  it("passes when the shard reports hold the included files exactly once, absolute paths made relative", () => {
    const r = verifyVitest(files, [rep(files[0]!), rep(files[1]!, files[2]!), rep()], ROOT);
    expect(r.ok).toBe(true);
    expect(r.summary).toEqual(["shard 1 of 3: 1 files", "shard 2 of 3: 2 files", "shard 3 of 3: 0 files", "all shards: 3 files, config: 3 files"]);
  });

  it("names a missing, a duplicate and an extra file", () => {
    const r = verifyVitest(files, [rep(files[0]!, files[1]!), rep(files[1]!, "tests/integration/z.test.ts")], ROOT);
    const text = r.errors.join("\n");
    expect(r.ok).toBe(false);
    expect(text).toContain("missing: included by the config but run by no shard (1)");
    expect(text).toContain("tests/integration/sub/c.test.ts");
    expect(text).toContain("duplicate: run by more than one shard (1)");
    expect(text).toContain("tests/integration/b.test.ts (ran 2 times, expected 1)");
    expect(text).toContain("extra: run but not included by the config (1)");
    expect(text).toContain("tests/integration/z.test.ts");
  });

  it("a config that includes nothing proves nothing and fails", () => {
    expect(verifyVitest([], [rep()], ROOT).ok).toBe(false);
  });
});

describe("scripts/ci-shards.mjs: the command line", () => {
  const run = (args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, ["scripts/ci-shards.mjs", ...args], { cwd: ROOT, encoding: "utf8", env: { PATH: process.env.PATH, ...env } });

  it("exits 0 with a per-shard summary, and appends it to $GITHUB_STEP_SUMMARY", () => {
    const dir = mkdtempSync(join(tmpdir(), "ci-shards-"));
    try {
      const w = (n: string, v: unknown) => (writeFileSync(join(dir, n), JSON.stringify(v)), join(dir, n));
      const list = w("list.json", listOf(ALL));
      const s1 = w("s1.json", report(ALL.slice(0, 3)));
      const s2 = w("s2.json", report(ALL.slice(3)));
      const summary = join(dir, "summary.md");
      const ok = run(["playwright", list, s1, s2], { GITHUB_STEP_SUMMARY: summary });
      expect(ok.status).toBe(0);
      expect(ok.stdout).toContain("playwright shard coverage: complete\nshard 1 of 2: 3 tests\nshard 2 of 2: 2 tests");
      expect(readFileSync(summary, "utf8")).toContain("shard 2 of 2: 2 tests");
      const bad = run(["playwright", list, s1]);
      expect(bad.status).toBe(1);
      expect(bad.stdout).toContain("INCOMPLETE");
      expect(bad.stdout).toContain("missing");
      const listed = w("l.json", listOf(ALL.slice(0, 3)));
      expect(run(["playwright", list, listed]).status).toBe(1);
      expect(run(["playwright", "--listed", list, listed, w("l2.json", listOf(ALL.slice(3)))]).status).toBe(0);
      // vitest: a glob, and a JSON list of files
      const v = w("v.json", { testResults: [{ name: join(ROOT, "tests/unit/ci-shards.test.ts") }] });
      expect(run(["vitest", "tests/unit/ci-shards.test.ts", v]).status).toBe(0);
      expect(run(["vitest", w("files.json", ["tests/unit/ci-shards.test.ts"]), v]).status).toBe(0);
      expect(run(["vitest", "tests/unit/ci-*.test.ts", v]).status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exits 2 with usage when it is called wrongly", () => {
    expect(run([]).status).toBe(2);
    expect(run(["playwright", "x.json"]).status).toBe(2);
  });
});
