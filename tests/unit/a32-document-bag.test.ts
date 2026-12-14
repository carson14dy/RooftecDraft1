import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { backOf, documentBag, leftOff, NO_ACTIONS, NO_UI, sendDrawn, type DocumentInput } from "../../app/pages/document/bag";
import { dataOf, type DocData, type DocumentBody } from "../../app/pages/document/data";
import { DocumentPage } from "../../app/pages/document/Document";
import { wordKey } from "../../app/pages/document/words";
import Board from "../../app/ui/generated/Document";
import { makeWords } from "../../app/lib/words";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// A32 T2: the Document page's bag, per state of the server's answer (docs/briefs/a32-document-screen.md). The parity with the design's logic is a32-document-parity.test.ts.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const FP = "a".repeat(8) + "b".repeat(48) + "c".repeat(8);

const doc = (over: Partial<DocumentBody> = {}): DocumentBody => ({
  id: "d1", kind: "quote", title: "Quote", jobNumber: "P-1", projectId: "p1", createdAt: "2026-12-01T00:00:00.000Z", stored: true, fingerprint: { short: "aaaa…cccc", full: FP },
  file: "/api/documents/d1/file", downloadOnly: false, pages: [["Scope: tear off and replace.", "", "Total: to be measured"], ["Second page line"]], may: { send: false }, ...over,
});
const input = (data: DocData, over: Partial<DocumentInput> = {}): DocumentInput => ({ role: "owner_admin", from: null, data, ui: NO_UI, act: NO_ACTIONS, ...over });
const bag = (data: DocData, over: Partial<DocumentInput> = {}) => documentBag(input(data, over));
const html = (data: DocData, over: Partial<DocumentInput> = {}) => renderToStaticMarkup(Board(bag(data, over)));

describe("a stored document", () => {
  it("draws the title, the Stored chip, the fingerprint and the file's own lines as paragraphs, and no closing block", () => {
    const b = bag({ doc: doc() });
    expect([b.pgShow, b.pgNone, b.pgDeny, b.kitPaperShow]).toEqual([true, false, false, true]);
    expect([b.pgTitle, b.pgChip, b.pgChipCls, b.pgFpOn, b.pgFp]).toEqual(["Quote", "Stored", "pg-chip", true, "aaaa…cccc"]);
    expect(b.pgFpAria).toBe(`Copy the full fingerprint, ${FP}`);
    const p = b.kitPaper as Record<string, any>;
    expect(p.blocks.map((x: any) => [x.isP, x.t])).toEqual([[true, "Scope: tear off and replace."], [true, "Total: to be measured"]]);
    expect([p.hasClosing, p.counsel, p.coName, p.number, p.fp, p.page, p.hasHead]).toEqual([false, false, "", "", FP, "Page 1 of 2", true]);
    expect((b.pgMore as any[]).map((m) => [m.cls, m.page, m.hasHead, m.blocks[0].t])).toEqual([["kit-paper pg-copy2", "Page 2 of 2", false, "Second page line"]]);
    const markup = html({ doc: doc() });
    expect(markup).toContain("Scope: tear off and replace.");
    expect(markup).toContain("Stored");
    expect(markup).not.toMatch(/Customer signature|Rules pack|pending counsel|number: not assigned/);
  });

  it("never draws the customer link, a preview banner, a superseded notice or a sent line", () => {
    const b = bag({ doc: doc() });
    expect([b.pgLink, b.pgPreview, b.pgSuper, b.pgSent, b.pgWait]).toEqual([false, false, false, "", false]);
    expect(html({ doc: doc() })).not.toContain("See what the customer sees");
  });

  it("opens the file route for Download and Print, and copies the full fingerprint", () => {
    const open = vi.fn();
    const copy = vi.fn();
    const b = bag({ doc: doc() }, { act: { ...NO_ACTIONS, open, copyFingerprint: copy } });
    (b.pgSave as () => void)();
    (b.pgFpCopy as () => void)();
    expect(open).toHaveBeenCalledWith("/api/documents/d1/file");
    expect(copy).toHaveBeenCalledWith(FP);
  });
});

describe("a document printed on request", () => {
  it("has no chip and no fingerprint (decision 5)", () => {
    const b = bag({ doc: doc({ kind: "pick_list", title: "Pick List", stored: false, fingerprint: null }) });
    expect([b.pgShow, b.pgChip, b.pgChipCls, b.pgFpOn, b.pgFp, b.pgFpAria]).toEqual([true, "", "pg-chip is-none", false, "", ""]);
    const p = b.kitPaper as Record<string, any>;
    expect([p.fp, p.fpWord]).toEqual(["", ""]);
    const markup = html({ doc: doc({ kind: "pick_list", stored: false, fingerprint: null }) });
    expect(markup).not.toMatch(/Fingerprint|Stored/);
    expect(markup).not.toContain(FP);
  });
});

describe("the refusals", () => {
  const reasons = {
    gc: ["This document is for the office and sales.", "You open pick lists, work orders, inspection reports, certificates and warranties. Your jobs are in Pipeline.", true, "Open Pipeline"],
    owner: ["This document is for the Owner.", "Invoices and receipts are for the Owner. The job shows Paid, Outstanding or Unknown.", false, ""],
    own: ["This document is on a job that is not yours.", "Amounts show on your own jobs only.", false, ""],
  } as const;
  for (const reason of ["gc", "owner", "own"] as const) {
    it(`${reason}: the design's panel, no paper, no title, no fingerprint, and the page's Back goes to the Pipeline`, () => {
      const b = bag({ refused: reason }, { role: reason === "gc" ? "general_contractor" : "estimator" });
      const [h, p, link, label] = reasons[reason];
      expect([b.pgDeny, b.pgDenyH, b.pgDenyP, b.pgDenyLink, b.pgDenyLabel]).toEqual([true, h, p, link, label]);
      expect([b.pgShow, b.pgNone, b.kitPaperShow, b.pgTitle, b.pgFpOn, b.pgChip, b.pgLeftOn, b.pgSendOn]).toEqual([false, false, false, "", false, "", false, false]);
      expect([b.pgBack, b.pgBackAria]).toEqual(["/pipeline", "Back to the Pipeline"]);
      if (link) expect(b.pgDenyHref).toBe("/pipeline");
      const markup = html({ refused: reason });
      expect(markup).toContain(h);
      expect(markup).not.toMatch(/Fingerprint|Download|Print/);
    });
  }
});

describe("the other states", () => {
  it("not on file (404): the design's panel, nothing else", () => {
    const b = bag("none");
    expect([b.pgNone, b.pgDeny, b.pgShow]).toEqual([true, false, false]);
    expect(html("none")).toContain("This document is not on file.");
  });

  it("loading: the bar with Back only, no panel and no claim", () => {
    const b = bag("loading");
    expect([b.pgNone, b.pgDeny, b.pgShow, b.kitPaperShow, b.pgFpOn, b.pgLeftOn, b.pgSendOn]).toEqual([false, false, false, false, false, false, false]);
    expect(html("loading")).not.toMatch(/not on file|could not be read|Download/);
  });

  it("could not be read (a network failure or a 5xx) is not 'not on file'", () => {
    const b = bag("error");
    expect([b.pgNone, b.pgDeny, b.pgDenyH, b.pgDenyLink]).toEqual([false, true, "This document could not be read.", false]);
    expect(html("error")).not.toContain("not on file");
  });

  it("a file that is not the app's own text PDF has no paper: the panel offers Download to the file route (decision 6)", () => {
    const b = bag({ doc: doc({ downloadOnly: true, pages: null, kind: "job_file", title: "File: permit", fingerprint: null }) });
    expect([b.pgShow, b.kitPaperShow, b.pgNone, b.pgDeny, b.pgDenyH, b.pgDenyLink, b.pgDenyHref, b.pgDenyLabel]).toEqual([false, false, false, true, "This file opens as a download.", true, "/api/documents/d1/file", "Download"]);
    expect([b.pgLeftOn, b.pgSendOn, b.pgFpOn]).toEqual([false, false, false]);
    expect(html({ doc: doc({ downloadOnly: true, pages: null }) })).toContain('href="/api/documents/d1/file"');
  });
});

describe("Back", () => {
  it("is the job's Overview with the job number, then the page the person came from", () => {
    expect(bag({ doc: doc() })).toMatchObject({ pgBack: "/projects/p1", pgBackAria: "Back to the Overview of P-1" });
    expect(bag({ doc: doc() }, { from: "Survey2-Quote" })).toMatchObject({ pgBack: "/projects/p1/quote", pgBackAria: "Back to the Quote tab" });
    expect(backOf("Pipeline#stage-install", null, null)).toEqual({ href: "/pipeline#stage-install", aria: "Back to Pipeline" });
  });
});

describe("the controls the design draws by role (the only two places the bag reads the role)", () => {
  it("Left off this document: every role but the General contractor; its list is the design's constant list", () => {
    expect(bag({ doc: doc() }, { role: "general_contractor" }).pgLeftOn).toBe(false);
    for (const role of ["owner_admin", "project_manager", "estimator"] as const) expect(bag({ doc: doc() }, { role }).pgLeftOn, role).toBe(true);
    const base = ["Cost and overhead", "Margin", "Labor rates and labor for each section", "Supplier prices", "Setting codes", "Draft, inferred and aerial values", "Payment references"];
    expect(leftOff("quote")).toEqual(base);
    expect(leftOff("work_order")).toEqual([...base, "Prices", "The customer’s phone and email"]);
    expect(leftOff("pick_list")).toEqual([...base, "Prices and the supplier’s order total"]);
    expect(leftOff("receipt")).toEqual([...base, "The check number of this payment"]);
  });

  it("Send by email / by text: drawn by the design's rule; a press goes to the job tab that sends the kind, or says why nothing is sent", () => {
    expect(sendDrawn("estimator", { kind: "quote", stored: true })).toBe(true);
    expect(sendDrawn("estimator", { kind: "invoice", stored: true })).toBe(false);
    expect(sendDrawn("owner_admin", { kind: "invoice", stored: true })).toBe(true);
    expect(sendDrawn("general_contractor", { kind: "quote", stored: true })).toBe(false);
    expect(sendDrawn("owner_admin", { kind: "pick_list", stored: false })).toBe(false);
    const tabs: Record<string, string> = { quote: "quote", agreement: "agreement", change_order: "agreement", invoice: "payments", receipt: "payments", credit_memo: "payments" };
    for (const [kind, tab] of Object.entries(tabs)) {
      const go = vi.fn();
      const held = vi.fn();
      const b = bag({ doc: doc({ kind, projectId: "p 1" }) }, { act: { ...NO_ACTIONS, go, held } });
      expect(b.pgSendOn, kind).toBe(kind !== "change_order"); // the design draws no Send on a change order; the route is ready for the day it does
      (b.pgSend as () => void)();
      expect(go, kind).toHaveBeenCalledWith(`/projects/p%201/${tab}`);
      expect(held, kind).not.toHaveBeenCalled();
    }
    const heldKinds: Record<string, RegExp> = { certificate: /Closeout tab has no send/, warranty: /Closeout tab has no send/, cancellation_notice: /no way to send a cancellation notice/ };
    for (const [kind, re] of Object.entries(heldKinds)) {
      const go = vi.fn();
      const held = vi.fn();
      (bag({ doc: doc({ kind }) }, { act: { ...NO_ACTIONS, go, held } }).pgSend as () => void)();
      expect(go, kind).not.toHaveBeenCalled();
      expect(held, kind).toHaveBeenCalledWith(expect.stringMatching(re));
      expect(held.mock.calls[0]![0], kind).not.toMatch(/not built yet/);
    }
    // A sendable kind with no job has no tab to go to.
    const go = vi.fn();
    const held = vi.fn();
    (bag({ doc: doc({ projectId: null }) }, { act: { ...NO_ACTIONS, go, held } }).pgSend as () => void)();
    expect(go).not.toHaveBeenCalled();
    expect(held).toHaveBeenCalledTimes(1);
  });

  it("the left-off popover opens from the page's own state", () => {
    const open = bag({ doc: doc() }, { ui: { leftOpen: true, anchor: "position:fixed;top:1px;left:2px" } });
    expect([open.pgLeftExp, (open.shp as any).PGLEFT, open.kitAnch]).toEqual(["true", true, "position:fixed;top:1px;left:2px"]);
    const markup = html({ doc: doc() }, { ui: { leftOpen: true, anchor: "" } });
    expect(markup).toContain("Cost and overhead");
    expect(markup).toContain("These never print on a customer document.");
    expect(html({ doc: doc() })).not.toContain("Cost and overhead");
  });
});

describe("the server's answer (dataOf)", () => {
  const body = { document: { ...doc(), pages: [["x"]] } };
  it("reads each status as the contract says", () => {
    expect(dataOf(200, body)).toMatchObject({ doc: { id: "d1", file: "/api/documents/d1/file", fingerprint: { full: FP } } });
    expect(dataOf(403, { error: "refused", reason: "own" })).toEqual({ refused: "own" });
    expect(dataOf(404, { error: "not_found" })).toBe("none");
  });
  it("is 'could not be read', never 'not on file', for anything it does not understand", () => {
    for (const [s, b] of [[500, null], [403, { error: "refused", reason: "x" }], [403, {}], [200, {}], [200, { document: { id: "d" } }], [200, { document: { ...doc(), pages: "no" } }], [502, { error: "not_found" }]] as const) expect(dataOf(s, b), `${s}`).toBe("error");
  });
  it("holds no fingerprint the server did not send, and no pages for a download", () => {
    const d = dataOf(200, { document: { ...doc(), fingerprint: null, downloadOnly: true, pages: null } });
    expect(d).toMatchObject({ doc: { fingerprint: null, pages: null, downloadOnly: true } });
  });
});

describe("keys", () => {
  const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
  const board = read("app/ui/generated/Document.tsx");
  const ours = board.slice(0, board.indexOf("{Popups(v)}"));
  const PAGE_KEYS = keysOf(ours).filter((k) => !/^shPerm/.test(k)); // shPageDenied is false: its panel's own words are the shell's
  it("gives every key the page reads, in every state", () => {
    const states: DocData[] = ["loading", "none", "error", { refused: "gc" }, { doc: doc() }, { doc: doc({ downloadOnly: true, pages: null }) }, { doc: doc({ kind: "pick_list", stored: false, fingerprint: null }) }];
    for (const s of states) {
      const b = bag(s);
      expect(PAGE_KEYS.filter((k) => !(k in b)), JSON.stringify(s).slice(0, 40)).toEqual([]);
    }
  });
  it("gives every key of the paper sheet", () => {
    const paper = read("app/ui/generated/_shell/KitPaper.tsx");
    const want = [...new Set([...paper.matchAll(/v\.kitPaper\?\.([A-Za-z0-9_]+)/g)].map((m) => m[1]!))];
    expect(want.length).toBeGreaterThan(10);
    const p = bag({ doc: doc() }).kitPaper as Record<string, unknown>;
    expect(want.filter((k) => !(k in p))).toEqual([]);
  });
  it("is a plain value: no sample name or sample job of the design reaches it", () => {
    const text = JSON.stringify(bag({ doc: doc() }), (_k, v) => (typeof v === "function" ? undefined : v));
    for (const w of ["Whitfield", "Olsen", "P-1041", "P-1039", "Cedar Bluff", "Rules pack", "Carson"]) expect(text, w).not.toContain(w);
  });
});

describe("hydration", () => {
  afterEach(() => vi.useRealTimers());
  const page = (at: string) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(at));
    return renderToString(createElement(StaticRouter, { location: "/documents/d1" }, createElement(DocumentPage, { id: "d1", from: null, role: "owner_admin", language: "en", companyId: "c1" })));
  };
  it("the first render is the loading page, the same at any time", () => {
    const a = page("2026-12-09T18:05:59Z");
    expect(page("2027-01-10T18:06:00Z")).toBe(a);
    expect(a).toContain("Back");
    expect(a).not.toMatch(/not on file|could not be read|Stored|Fingerprint/);
  });
});

describe("the page's words", () => {
  it("writes the footer's page line with the design's own row paper.page-x-of-x, in both languages, not a template string", () => {
    expect((en as Record<string, string>)["paper.page-x-of-x"]).toBe("Page {1#} of {2#}");
    expect((es as Record<string, string>)["paper.page-x-of-x"]).toBe("Página {1} de {2}");
    expect(read("app/pages/document/bag.ts")).toContain('tp("Page {1#} of {2#}"');
    expect(read("app/pages/document/bag.ts")).not.toMatch(/`Page \$\{/);
    // What a Spanish reader sees: the filled line goes through the word files' own lookup.
    const W = makeWords({ en, es }, rules);
    expect(W.translate("Page 1 of 2", "es")).toBe("Página 1 de 2");
  });
  const src = ["bag.ts", "Document.tsx"].map((f) => read(`app/pages/document/${f}`)).join("\n");
  it("has every fixed sentence this page writes in both word files, with the same markers, and writes each as a literal", () => {
    expect([...src.matchAll(/\bt[p]?\(\s*([^"\s])/g)].map((m) => m[0])).toEqual([]);
    const found = new Set<string>();
    for (const m of src.matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));
    expect(found.size).toBeGreaterThan(30);
    const E = en as Record<string, string>;
    const S = es as Record<string, string>;
    const norm = (x: string) => x.replace(/\{(\d)#\}/g, "{$1}");
    const known = new Map(Object.entries(E).map(([k, v]) => [norm(v), k]));
    const bad: string[] = [];
    for (const w of found) {
      const k = wordKey(w);
      if (E[k] !== undefined && norm(E[k]!) === norm(w)) {
        if (!S[k]) bad.push(`es: ${w}`);
      } else if (known.has(norm(w))) {
        if (!S[known.get(norm(w))!]) bad.push(`es (${known.get(norm(w))}): ${w}`);
      } else bad.push(`en: ${w}`);
    }
    expect(bad).toEqual([]);
  });
  it("is the only text in the route module's folder of pages: the route holds none of its own", () => {
    expect(readdirSync(new URL("../../app/pages/document", import.meta.url)).sort()).toEqual(["Document.tsx", "bag.ts", "data.ts", "live.css", "words.ts"]);
  });
});
