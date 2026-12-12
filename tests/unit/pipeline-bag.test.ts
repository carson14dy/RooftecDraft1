import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { pipelineBag, queryOf, type PipelineInput, type PipelineRowIn } from "../../app/pages/pipeline/bag";
import type { PipelineListBody } from "../../server/pipeline";
import { plain } from "../support/typed-text";

// A27a: the Pipeline's page bag. The keys come from the generated page itself, so a key the page adds is caught here.
const src = readFileSync(new URL("../../app/ui/generated/_pages/Pipeline.tsx", import.meta.url), "utf8").split("\n");
const start = src.findIndex((l) => l.startsWith("export function Page("));
const after = src.findIndex((l) => l.startsWith("export function PageAfter("));
const stop = src.findIndex((l, i) => i > after && l === "}");
const body = src.slice(start, stop + 1).join("\n");
const KEYS = [...new Set([...body.matchAll(/\bv\.([A-Za-z0-9_]+)/g)].map((m) => m[1]!))].sort();

const row = (n: number, o: Partial<PipelineRowIn> = {}): PipelineRowIn => ({
  id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`, jobNumber: `P-10${String(n).padStart(2, "0")}`, address: `${n} Test St`, unit: null, city: "Sioux Falls", customer: `Customer ${n}`,
  workType: "re_roof", step: "quote", nextAction: "Call back", nextActionDue: "2026-12-20", accountableUserId: "u-1", lastActivityAt: "2026-12-10T15:30:00Z",
  flags: { mine: false, wait: false, overdue: false, held: false }, contractCents: 1000000, contractWord: "$10,000.00 contract", ...o,
});
const groups: PipelineListBody["steps"]["groups"] = [
  { key: "leads", label: "Leads", now: 6, steps: [{ step: "opportunity-leads", jobs: 3 }, { step: "leads", jobs: 2 }, { step: "inspection", jobs: 1 }] },
  { key: "bids", label: "Bids", now: 1, steps: [{ step: "quote", jobs: 1 }, { step: "proposal", jobs: 0 }] },
  { key: "agreement", label: "Agreement", now: 0, steps: [{ step: "agreement", jobs: 0 }] },
  { key: "install", label: "Install", now: 0, steps: [{ step: "materials", jobs: 0 }, { step: "install", jobs: 0 }] },
  { key: "closeout", label: "Closeout", now: 8, steps: [{ step: "closeout", jobs: 1 }, { step: "paid", jobs: 2 }, { step: "follow-up", jobs: 5 }] },
  { key: "lost-dead", label: "Lost & Dead", now: 2, steps: [{ step: "lost-dead", jobs: 2 }] },
];
const data: PipelineListBody = {
  rows: [
    row(1, { flags: { mine: true, wait: true, overdue: false, held: false } }),
    row(2, { address: null, customer: null, nextAction: null, nextActionDue: null, accountableUserId: null, contractCents: null, contractWord: "unknown", flags: { mine: false, wait: false, overdue: false, held: true } }),
    { ...row(3, { step: "install", nextActionDue: "2026-12-01", flags: { mine: false, wait: false, overdue: true, held: false } }), contractCents: undefined, contractWord: undefined, amountsWithheld: true },
  ],
  steps: { groups }, chips: { all: 3, mine: 1, wait: 1, overdue: 1, held: 1 }, today: "2026-12-10",
};
const now = new Date("2026-12-10T16:00:00Z");
const base = { chip: "all", sort: "last", step: "", hl: "", now } as const;
const states: Array<[string, PipelineInput]> = [
  ["data", { ...base, data }],
  ["empty company", { ...base, data: { ...data, rows: [], chips: { all: 0, mine: 0, wait: 0, overdue: 0, held: 0 } } }],
  ["empty chip", { ...base, chip: "held", data: { ...data, rows: [], chips: { ...data.chips, held: 0 } } }],
  ["a step", { ...base, step: "quote", hl: "bids", data: { ...data, rows: [data.rows[0]!] } }],
  ["a step with a count and no rows", { ...base, step: "lost-dead", hl: "lost-dead", data: { ...data, rows: [] } }],
  ["loading", { ...base, data: "loading" }],
  ["unavailable", { ...base, data: "unavailable" }],
  ["denied", { ...base, data: "denied" }],
  ["no clock yet", { ...base, now: null, data }],
  ["sort menu open", { ...base, data, sortOpen: true, sortAnchor: { right: 300, top: 120 } }],
];

describe("pipelineBag", () => {
  it("reads the keys from the generated page", () => {
    expect(KEYS.length).toBe(69);
    expect(KEYS).toContain("pgTops");
  });

  it.each(states)("defines every key Page and PageAfter read: %s", (_n, i) => {
    const bag = pipelineBag(i);
    expect(KEYS.filter((k) => bag[k] === undefined)).toEqual([]);
  });

  it("the strip: counts per group and per step, the real group and step names, unknown entered-this-period", () => {
    const b = pipelineBag({ ...base, data });
    expect(b.pgTops.map((g: any) => [g.slug, g.name, g.now, g.n])).toEqual([["leads", "Leads", 6, 3], ["bids", "Bids", 1, 2], ["agreement", "Agreement", 0, 1], ["install", "Install", 0, 2], ["closeout", "Closeout", 8, 3], ["lost-dead", "Lost & Dead", 2, 1]]);
    expect(b.pgTops[5].cls).toBe("sv-p5x");
    expect(b.pgTops.every((g: any) => g.up === "–")).toBe(true);
    expect([...b.pgKidsF, ...b.pgKidsB].map((k: any) => [k.id, k.now])).toEqual([["opportunity-leads", 3], ["leads", 2], ["inspection", 1], ["quote", 1], ["proposal", 0], ["agreement", 0], ["materials", 0], ["install", 0], ["closeout", 1], ["paid", 2], ["follow-up", 5], ["lost-dead", 2]]);
    expect(b.pgKidsB[5]).toMatchObject({ id: "lost-dead", anchor: "stage-lost-dead", kcls: "sv-tx" });
    expect(b.pgTreeF.length + b.pgTreeB.length).toBe(5);
    expect(b.pgTops[1].aria).toContain("1 job");
  });

  it("the chips carry the server's counts, and a chip press asks for that chip", () => {
    const pick = vi.fn(), say = vi.fn();
    const b = pipelineBag({ ...base, data, act: { chip: pick, say } });
    expect(b.pgChips.map((c: any) => [c.label, c.n, c.on])).toEqual([["All open", 3, "true"], ["Mine", 1, "false"], ["Waiting on the Owner", 1, "false"], ["Next action overdue", 1, "false"], ["Held", 1, "false"]]);
    b.pgChips[3].pick();
    expect(pick).toHaveBeenCalledWith("overdue");
    expect(say).toHaveBeenCalledWith("Next action overdue: 1 job.");
    expect(b.pgChipsOn).toBe(true);
    expect(b.pgJobsSub).toBe("3 open");
  });

  it("the rows: unknown stays unknown, a withheld amount shows nothing, dates come from the data", () => {
    const b = pipelineBag({ ...base, data });
    const [a, o, w] = b.pgRows;
    expect(plain(a)).toMatchObject({ id: "P-1001", addr: "1 Test St", addrT: "1 Test St · Customer 1", noAddr: false, sid: "quote", stage: "Quote", money: "$10,000.00 contract", hasMoney: true, next: "Call back", due: "Dec 20", when: "Today", go: `/projects/${data.rows[0]!.id}` });
    expect(plain(o)).toMatchObject({ noAddr: true, where: "no address yet", money: "unknown", hasMoney: true, next: "No next action set", due: "unknown", dueCls: "pg-due is-none", accWho: "Needs a person", blk: true, blkT: "Held" });
    expect(w).toMatchObject({ hasMoney: false, money: "", due: "Overdue Dec 1", dueCls: "pg-due is-ov", blkT: "Next action overdue" });
    expect(w.aria).not.toMatch(/\$|unknown/);
    expect(w.aria).toContain("Install");
    expect(a.blkT).toBe("Waiting on the Owner");
    expect(a.blkCls).toBe("pg-blk is-wait");
    expect(b.pgRows.every((r: any) => !r.menu && !r.canNext && !r.restoreOn && !r.model && r.noModel)).toBe(true);
  });

  it("who is accountable: you, a role from the members list, assigned, or needs a person", () => {
    const rows = [row(1, { accountableUserId: "me" }), row(2, { accountableUserId: "u-2" }), row(3, { accountableUserId: "u-3" }), row(4, { accountableUserId: null })];
    const b = pipelineBag({ ...base, data: { ...data, rows }, me: { userId: "me", initials: "CD" }, roles: new Map([["u-2", "Project manager"]]) });
    expect(b.pgRows.map((r: any) => [r.accWho, r.ini])).toEqual([["You", "CD"], ["Project manager", "–"], ["Assigned", "–"], ["Needs a person", "?"]]);
    // Two letters from the real name; a person whose name is not known has no letters (never the first letter of their role).
    const named = pipelineBag({ ...base, data: { ...data, rows: [rows[0]!] }, me: { userId: "me", initials: "G", name: "Gabe Anders" } });
    expect(named.pgRows[0].ini).toBe("GA");
  });

  it("no jobs at all is the design's first-use state; an empty chip names itself and offers all open jobs", () => {
    const first = pipelineBag(states[1]![1]);
    expect(first).toMatchObject({ pgFirst: true, pgReady: false, pgFirstTitle: "No jobs yet. A lead is the start of every job." });
    const held = pipelineBag(states[2]![1]);
    expect(held).toMatchObject({ pgReady: true, pgEmpty: true, pgEmptyText: "No job is held.", pgEmptyAct: "Show all open jobs", pgFirst: false });
  });

  it("a step: the list is that step's jobs, the chips and sort are hidden, and a step with a count and no rows does not say it is empty", () => {
    const quote = pipelineBag(states[3]![1]);
    expect(quote).toMatchObject({ pgStepOn: true, pgJobsTitle: "Jobs in Quote", pgJobsSub: "1 job in Quote", pgBarOn: false, pgLostOn: false, pgEmpty: false });
    const lost = pipelineBag(states[4]![1]);
    expect(lost).toMatchObject({ pgLostOn: true, pgEmpty: true });
    // The retired jobs are read apart (A27b): until they are, the step says so, and it never says "no jobs".
    expect(lost.pgEmptyText).not.toMatch(/No jobs in/);
    expect(lost.pgEmptyText).toBe("Loading the retired jobs…");
    expect(pipelineBag({ ...base, step: "lost-dead", hl: "lost-dead", data: { ...data, rows: [] }, archive: "unavailable" }).pgEmptyText).toMatch(/cannot be shown right now. That is not the same as none/);
    const none = pipelineBag({ ...base, step: "agreement", hl: "agreement", data: { ...data, rows: [] } });
    expect(none.pgEmptyText).toBe("No jobs in Agreement right now.");
  });

  it("loading, unavailable and denied states", () => {
    const l = pipelineBag(states[5]![1]), u = pipelineBag(states[6]![1]), d = pipelineBag(states[7]![1]);
    expect(l).toMatchObject({ pgLoading: true, pgReady: false, pgFirst: false, pgUnavailable: false, pgChipsOn: false });
    expect(l.pgTops.every((g: any) => g.now === "–")).toBe(true);
    expect([...l.pgKidsF, ...l.pgKidsB].every((k: any) => k.now === "–")).toBe(true);
    expect(u).toMatchObject({ pgUnavailable: true, pgLoading: false, pgReady: false });
    expect(u.pgTops.every((g: any) => g.now === "–")).toBe(true);
    expect(d).toMatchObject({ shPageOk: false, shPageDenied: true });
    expect(String(d.shPermText)).not.toMatch(/Carson/);
  });

  it("the controls that have no source are off: New lead (A29), the Archive link, Log a call; the board and the lead list are off until asked for", () => {
    const b = pipelineBag({ ...base, data });
    expect(b).toMatchObject({ pgSegOn: true, pgBoardOn: "false", pgBoardShow: false, pgLeadOn: false, pgLeadRows: [], pgCols: [], pgNewOn: false, pgArchOn: false });
    expect(b.pgRm.canLog).toBe(false);
    expect(b.pgRows.every((r: any) => r.menu === false)).toBe(true); // no role given: nobody may move or retire
  });

  it("the date line and the as-of line read the clock: empty before mount, real values after, never the design's sample", () => {
    const fetchedAt = new Date("2026-12-10T15:07:00Z");
    const b = pipelineBag({ ...base, data, fetchedAt, offline: true });
    expect(b).toMatchObject({ pgDateLine: "Thursday, December 10 · 10:00 am Central", pgAsOf: true, pgAsOfText: "As of 9:07 am" });
    expect(pipelineBag({ ...base, data, fetchedAt, offline: true, timeZone: "America/Denver" })).toMatchObject({ pgDateLine: "Thursday, December 10 · 9:00 am Mountain", pgAsOfText: "As of 8:07 am" });
    // Before mount (no clock) both are empty and the as-of line is off.
    expect(pipelineBag({ ...base, data, fetchedAt, offline: true, now: null })).toMatchObject({ pgDateLine: "", pgAsOf: false, pgAsOfText: "" });
    // Nothing fetched yet, or the fetch failed: no as-of line (a time is never made up).
    expect(pipelineBag({ ...base, data, offline: true })).toMatchObject({ pgAsOf: false, pgAsOfText: "" });
    expect(pipelineBag({ ...base, data: "unavailable", fetchedAt, offline: true })).toMatchObject({ pgAsOf: false });
    const text = JSON.stringify([b.pgDateLine, b.pgAsOfText]);
    expect(text).not.toMatch(/November 14|10:12/);
  });

  it("the as-of line shows only while the client is offline (the design's pgAsOf is pn.offline); its text is still the fetch time", () => {
    const fetchedAt = new Date("2026-12-10T15:07:00Z");
    expect(pipelineBag({ ...base, data, fetchedAt, offline: false })).toMatchObject({ pgAsOf: false, pgAsOfText: "As of 9:07 am" });
    expect(pipelineBag({ ...base, data, fetchedAt })).toMatchObject({ pgAsOf: false, pgAsOfText: "As of 9:07 am" });
    expect(pipelineBag({ ...base, data, fetchedAt, offline: true })).toMatchObject({ pgAsOf: true, pgAsOfText: "As of 9:07 am" });
  });

  it("a withheld customer name shows nothing in the row, its title or its label, whatever else the row carries", () => {
    const withheld: PipelineRowIn = { ...row(4), customerWithheld: true };
    delete withheld.customer;
    const leaky: PipelineRowIn = { ...row(5), customerWithheld: true };
    for (const r of [withheld, leaky]) {
      const b = pipelineBag({ ...base, data: { ...data, rows: [r] } });
      const x = b.pgRows[0];
      expect(plain(x)).toMatchObject({ cust: "", addrT: `${r.address}`, place: `${r.address}` });
      expect(x.aria).not.toMatch(/Customer|unknown|·/);
    }
    expect(pipelineBag({ ...base, data: { ...data, rows: [row(6)] } }).pgRows[0]).toMatchObject({ cust: "Customer 6" });
  });

  it("the sort menu: the current sort is checked and a pick asks for it", () => {
    const pick = vi.fn();
    const b = pipelineBag({ ...base, data, sortOpen: true, sortAnchor: { right: 300, top: 120 }, act: { sort: pick } });
    expect(b.pgSortLabel).toBe("Last worked");
    expect(b.pgSorts.map((s: any) => [s.label, s.checked])).toEqual([["Due date", "false"], ["Last worked", "true"], ["Step", "false"]]);
    expect(b.shp.PGSORT).toBe(true);
    expect(b.pgSortX).toBe("true");
    expect(b.shAnchRight).toBe("left:300px;top:120px;transform:translateX(-100%)");
    b.pgSorts[0].pick();
    expect(pick).toHaveBeenCalledWith("due");
  });

  it("takes the shell's sh* values from the office bag and ignores any other key", () => {
    const b = pipelineBag({ ...base, data, office: { shPageOk: false, shPageDenied: true, shPermTitle: "No access", pgTitle: "x", $link: () => "/x" } });
    expect(b).toMatchObject({ shPageOk: false, shPageDenied: true, shPermTitle: "No access", pgTitle: "Pipeline" });
    expect(typeof b.$link).toBe("function");
  });

  it("is empty of every clock text before the page has a clock", () => {
    const b = pipelineBag(states[8]![1]);
    expect(b.pgRows.every((r: any) => r.when === "" && !/Last worked/.test(r.aria))).toBe(true);
  });

  it.each(states)("holds no NaN and no undefined text: %s", (_n, i) => {
    const bad: string[] = [];
    const walk = (x: unknown, path: string) => {
      if (typeof x === "number" && !Number.isFinite(x)) bad.push(path);
      else if (typeof x === "string" && /NaN|undefined|\[object|null/.test(x)) bad.push(`${path}=${x}`);
      else if (Array.isArray(x)) x.forEach((y, k) => walk(y, `${path}[${k}]`));
      else if (x && typeof x === "object" && !(x instanceof Map)) for (const [k, y] of Object.entries(x)) walk(y, `${path}.${k}`);
    };
    walk(pipelineBag(i), "bag");
    expect(bad).toEqual([]);
  });

  it("queryOf: a step asks for every chip; the sort is always sent", () => {
    expect(queryOf("mine", "last", "")).toBe("chip=mine&sort=last");
    expect(queryOf("held", "due", "quote")).toBe("chip=all&sort=due&step=quote");
  });
});
