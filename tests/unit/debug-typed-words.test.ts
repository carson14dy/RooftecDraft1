import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { makeWords } from "../../app/lib/words";
import { frameValues } from "../../app/shell/ProjectFrame";
import { pipelineBag, type PipelineInput, type PipelineRowIn } from "../../app/pages/pipeline/bag";
import { walkWords } from "../../app/shell/words";
import { typedText } from "../../app/ui/runtime";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Pipeline";
import { ProjectFrame } from "../../app/ui/generated/_shell/ProjectFrame";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { FDoc } from "../support/fake-dom";
import type { PipelineListBody } from "../../server/pipeline";

// Debug lane 2026-12-12: a typed value (a customer, an address, a next action, a person's name) is never translated, even when it
// reads like a word row. The generated screens draw their text holes with I(x), which gives a bare string; the page bags pass
// the typed value as typedText(x), an element marked data-sh-nw, so the word walk (app/shell/words.ts) leaves it as it was typed.
// Synthetic names only: "Quote", "Install" and "Materials" are word rows (a step name) that a person may also type.

const W = makeWords({ en, es }, rules);
const wrap = (html: string) => `<div data-sh-words>${html}</div>`;

/** The page's text after the word walk in Español. */
function walked(html: string): string[] {
  const doc = new FDoc(wrap(html));
  walkWords(doc as unknown as Document, W, "es");
  return doc.texts();
}
const has = (texts: string[], s: string) => texts.some((t) => t.trim() === s);

const row = (n: number, o: Partial<PipelineRowIn> = {}): PipelineRowIn => ({
  id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`, jobNumber: `P-10${String(n).padStart(2, "0")}`, address: "768 Materials Ave", unit: null, city: "Sioux Falls", customer: "Quote",
  workType: "re_roof", step: "quote", nextAction: "Install", nextActionDue: "2026-12-20", accountableUserId: "u-1", lastActivityAt: "2026-12-10T15:30:00Z",
  flags: { mine: false, wait: false, overdue: false, held: false }, contractCents: 1000000, contractWord: "$10000.00 contract", ...o,
});
const groups: PipelineListBody["steps"]["groups"] = [
  { key: "leads", label: "Leads", now: 1, steps: [{ step: "opportunity-leads", jobs: 1 }, { step: "leads", jobs: 1 }, { step: "inspection", jobs: 0 }] },
  { key: "bids", label: "Bids", now: 1, steps: [{ step: "quote", jobs: 1 }, { step: "proposal", jobs: 0 }] },
  { key: "agreement", label: "Agreement", now: 0, steps: [{ step: "agreement", jobs: 0 }] },
  { key: "install", label: "Install", now: 0, steps: [{ step: "materials", jobs: 0 }, { step: "install", jobs: 0 }] },
  { key: "closeout", label: "Closeout", now: 0, steps: [{ step: "closeout", jobs: 0 }, { step: "paid", jobs: 0 }, { step: "follow-up", jobs: 0 }] },
  { key: "lost-dead", label: "Lost & Dead", now: 0, steps: [{ step: "lost-dead", jobs: 0 }] },
];
const list = (rows: PipelineRowIn[]): PipelineListBody => ({ rows, steps: { groups }, chips: { all: rows.length, mine: 0, wait: 0, overdue: 0, held: 0 }, today: "2026-12-10" });
const base = { chip: "all", sort: "last", step: "", hl: "", now: new Date("2026-12-10T16:00:00Z"), role: "owner_admin" } as const;
const html = (i: PipelineInput) => renderToStaticMarkup(createElement("div", null, Page(pipelineBag(i)), PageAfter(pipelineBag(i))));

describe("typedText", () => {
  it("is an element marked data-sh-nw that reads as the text", () => {
    expect(renderToStaticMarkup(typedText("Quote"))).toBe('<span class="sc-interp" data-sh-nw="">Quote</span>');
  });
});

describe("the Pipeline keeps typed values as typed in Español, and still translates its fixed words", () => {
  it("jobs list: the customer, the address and the next action", () => {
    const t = walked(html({ ...base, data: list([row(1), row(2, { address: "Materials", customer: null, nextAction: null })]) }));
    expect(has(t, "768 Materials Ave")).toBe(true);
    expect(has(t, "Quote")).toBe(true);
    expect(has(t, "Install")).toBe(true);
    expect(has(t, "Materials")).toBe(true);
    // a fixed label in the same root still translates
    expect(has(t, W.translate("Last worked ", "es").trim())).toBe(true);
  });

  it("lead work list: the job's address and customer, and an inquiry's address and city", () => {
    const jobs = walked(html({ ...base, step: "leads", data: list([row(1, { step: "leads", address: "Materials", customer: null })]) }));
    expect(has(jobs, "Materials")).toBe(true);
    const opp = walked(html({ ...base, step: "opportunity-leads", data: list([]), inquiries: [{ id: "q1", addressLine: "Install", city: "Quote", sourceKind: "storm_opportunity", inquiryReceivedAt: "2026-12-10T15:00:00Z", waitBusinessMinutes: 10 }] }));
    expect(has(opp, "Install")).toBe(true);
    expect(has(opp, "Quote")).toBe(true);
  });

  it("board: the card's place and next action, and an opportunity card", () => {
    const open = list([row(1)]);
    const t = walked(html({ ...base, view: "board", data: open, board: open, archive: list([]), inquiries: [{ id: "q1", addressLine: "Install", city: "Quote", sourceKind: "storm_opportunity", inquiryReceivedAt: "2026-12-10T15:00:00Z", waitBusinessMinutes: 10 }] }));
    expect(has(t, "768 Materials Ave")).toBe(true);
    expect(has(t, "Install")).toBe(true);
    expect(has(t, "Quote")).toBe(true);
    // a card with no address: the app's words translate, the typed customer does not
    const bare = walked(html({ ...base, view: "board", data: list([row(2, { address: null })]), board: list([row(2, { address: null })]), archive: list([]), inquiries: [] }));
    expect(has(bare, W.translate("No address yet", "es"))).toBe(true);
    expect(has(bare, "Quote")).toBe(true);
  });
});

describe("the project frame keeps the typed next action, person and address as typed", () => {
  const frame = (next: string | null, who: string | null, address: string | null) =>
    walked(renderToStaticMarkup(ProjectFrame(frameValues({
      jobId: "j1", jobNumber: "P-1001", address, sub: ["P-1001"], step: { id: "quote", label: "Quote" }, accountable: who, next, due: "2026-12-20", today: "2026-12-10",
      mayOpen: () => true, moreOpen: false, moreToggle: () => {}, moreItems: [], menuKey: () => {},
    }))));

  it("keeps the next action, the accountable person and the address", () => {
    const t = frame("Install", "Quote", "Materials");
    expect(has(t, "Install")).toBe(true);
    expect(has(t, "Quote")).toBe(true);
    expect(t.filter((s) => s.trim() === "Materials").length).toBeGreaterThanOrEqual(1);
    expect(has(t, W.translate("· accountable", "es"))).toBe(true);
  });

  it("translates the fixed fallbacks", () => {
    const t = frame(null, null, null);
    expect(has(t, W.translate("No next action yet", "es"))).toBe(true);
    expect(has(t, W.translate("Not assigned", "es"))).toBe(true);
    expect(has(t, W.translate("Property without an address", "es"))).toBe(true);
  });
});

describe("the Quote page's send sheet keeps a contact's name as typed", () => {
  it("marks the name on each recipient's line and on each hand-over line, and the walk then leaves a contact named Quote alone", () => {
    const src = readFileSync(new URL("../../app/pages/project/quote/Quote.tsx", import.meta.url), "utf8");
    expect(src).toContain("<span data-sh-nw>{c.name}</span>");
    expect(src).toContain("<b data-sh-nw>{s.name}</b>");
    const t = walked('<label class="sv-lab"><span data-sh-nw="">Quote</span><select></select></label><li><b data-sh-nw="">Quote</b> · Email · Handed over</li>');
    expect(has(t, "Quote")).toBe(true);
  });
});
