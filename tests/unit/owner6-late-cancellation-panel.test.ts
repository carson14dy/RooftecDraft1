// owner6: the Agreement page's late cancellation panel (app/pages/project/agreement/LateCancellation.tsx), the exact-cents parsing, and the one body field the cancellation sheet sends.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { insurerQuestionShown, LateCancellation, parseCostsKept } from "../../app/pages/project/agreement/LateCancellation";
import { type Env, planSheet } from "../../app/pages/project/agreement/save";
import { wordKey } from "../../app/pages/project/agreement/words";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

const ended = { known: true, text: "Dec 1, 3:00 pm CST" };
const decision = (over: Record<string, unknown> = {}) => ({ decision: "release", costsKeptCents: null, note: null, decidedAt: "Dec 15, 9:00 am", decidedBy: "Carson", ...over });
const request = (over: Record<string, unknown> = {}) => ({
  id: "r1", sentAt: "Dec 10, 8:00 am", receivedAt: "Dec 11, 9:00 am", method: "email", postmarkUnreadable: false, note: null, insurerDenial: null, recordedAt: "Dec 11, 9:05 am", why: "sent_after_both_windows", decisions: [], ...over,
});
const agreement = (over: Record<string, unknown> = {}) => ({
  id: "a1", revision: 7, state: "executed", timeZone: "America/Chicago",
  clocks: { started: true, sd: { ends: ended }, ftc: { ends: ended }, hold: null, refund: null },
  hold: { status: "releasable", reasons: [] },
  notices: { kinds: ["agreement", "door_to_door_notice"] },
  cancellationRequests: [],
  signers: [], signatures: [], hashes: { contract: "c", notice: "n" },
  ...over,
});
const page = (a: unknown, manage = true) => ({ agreement: a, can: { manage }, contacts: [], company: { timeZone: "America/Chicago" } }) as never;
const html = (a: unknown, manage = true, insurerNone = false) =>
  renderToStaticMarkup(createElement(LateCancellation, { page: page(a, manage), insurerNone, onInsurer: () => {}, onDone: () => {}, online: true }));

describe("owner6 panel: costs kept parse to exact cents", () => {
  it("reads dollars with no float", () => {
    expect(parseCostsKept("")).toEqual({ ok: true, cents: null });
    expect(parseCostsKept("  ")).toEqual({ ok: true, cents: null });
    expect(parseCostsKept("0")).toEqual({ ok: true, cents: "0" });
    expect(parseCostsKept("1250")).toEqual({ ok: true, cents: "125000" });
    expect(parseCostsKept("$1,250.5")).toEqual({ ok: true, cents: "125050" });
    expect(parseCostsKept("0.07")).toEqual({ ok: true, cents: "7" });
    expect(parseCostsKept("10000000000000")).toEqual({ ok: false });
    expect(parseCostsKept("9999999999999.99")).toEqual({ ok: true, cents: "999999999999999" });
  });
  it("refuses what is not an amount", () => {
    for (const bad of ["abc", "1.234", "-5", "1,25", "1e3", ".5", "12.", "1 2 3 4,5"]) expect(parseCostsKept(bad), bad).toEqual({ ok: false });
  });
});

describe("owner6 panel: the requests", () => {
  it("shows an undecided request with its times, method, why and both actions", () => {
    const out = html(agreement({ cancellationRequests: [request()] }));
    expect(out).toContain("Late cancellation request");
    expect(out).toContain("Sent Dec 10, 8:00 am, received Dec 11, 9:00 am, Email.");
    expect(out).toContain("It was sent after both cancellation windows had ended.");
    expect(out).toContain("Waiting for the Owner’s decision");
    expect(out).toContain("Release the customer…");
    expect(out).toContain("Hold to the contract");
  });
  it("lists each decision in order, money from string cents, and offers Release but not Hold after a hold", () => {
    const out = html(agreement({ cancellationRequests: [request({ decisions: [decision({ decision: "hold" })] })] }));
    expect(out).toContain("Held to the contract · Dec 15, 9:00 am · Carson");
    expect(out).toContain("Release the customer…");
    expect(out).not.toContain(">Hold to the contract<");
  });
  it("a released request shows what was kept, or that it was not stated, and offers nothing", () => {
    const kept = html(agreement({ state: "executed", cancellationRequests: [request({ decisions: [decision({ costsKeptCents: "125050" })] })] }));
    expect(kept).toContain("Released: documented costs kept $1,250.50");
    expect(kept).not.toContain("Release the customer…");
    const none = html(agreement({ cancellationRequests: [request({ decisions: [decision()] })] }));
    expect(none).toContain("Released: documented costs kept not stated");
  });
  it("shows nothing to a person who cannot manage, on an agreement neither executed nor cancelled, or with nothing to show", () => {
    expect(html(agreement({ cancellationRequests: [request()] }), false)).toBe("");
    expect(html(agreement({ state: "voided", cancellationRequests: [request()] }))).toBe("");
    expect(html(agreement())).toBe("");
    expect(html(agreement({ state: "cancelled" }))).toBe("");
  });
  it("keeps the history on a cancelled agreement, read only: the decisions with the costs kept, no action, no waiting line", () => {
    const after = html(agreement({ state: "cancelled", cancellationRequests: [request({ decisions: [decision({ decision: "hold", costsKeptCents: null }), decision({ costsKeptCents: "125000" })] })] }));
    expect(after).toContain("Late cancellation request");
    expect(after).toContain("Held to the contract");
    expect(after).toContain("Released: documented costs kept $1,250.00");
    expect(after).not.toContain("Release the customer…");
    expect(after).not.toContain("Hold to the contract</button>");
    expect(after).not.toContain("The agreement stays executed");
    const orphan = html(agreement({ state: "cancelled", cancellationRequests: [request()] }));
    expect(orphan).not.toContain("Waiting for the Owner");
  });
});

describe("owner6 panel: the insurer-denial question", () => {
  const storm = { notices: { kinds: ["agreement", "door_to_door_notice", "storm_notice"] } };
  it("is asked only on an executed storm job with both window ends known and past", () => {
    expect(insurerQuestionShown(agreement(storm) as never)).toBe(true);
    expect(insurerQuestionShown(agreement() as never)).toBe(false);
    expect(insurerQuestionShown(agreement({ ...storm, state: "cancelled" }) as never)).toBe(false);
    expect(insurerQuestionShown(agreement({ ...storm, hold: { status: "held", reasons: ["windows_open"] } }) as never)).toBe(false);
    expect(insurerQuestionShown(agreement({ ...storm, hold: { status: "held", reasons: ["held_until"] } }) as never)).toBe(true);
    expect(insurerQuestionShown(agreement({ ...storm, clocks: { started: true, sd: { ends: ended }, ftc: { ends: { known: false, reason: "gap" } } } }) as never)).toBe(false);
    expect(insurerQuestionShown(agreement({ ...storm, clocks: { started: true, sd: null, ftc: { ends: ended } } }) as never)).toBe(false);
    expect(insurerQuestionShown(agreement({ ...storm, clocks: { started: false } }) as never)).toBe(false);
  });
  it("draws two choices, Denied or not known by default", () => {
    const out = html(agreement(storm));
    expect(out).toContain("did the insurer deny the claim, in whole or in part, in the 72 hours before the customer sent it?");
    expect(out).toMatch(/<input type="radio" name="pg-insurer"[^>]*>\s*No denial in those 72 hours/);
    expect(out).toMatch(/checked=""[^>]*\/?>\s*Denied, or not known/);
    expect(html(agreement(storm), true, true)).toMatch(/checked=""[^>]*\/?>\s*No denial in those 72 hours/);
  });
});

describe("owner6 panel: the cancellation body", () => {
  const env = (insurerNone?: boolean): Env => ({
    ui: { sheet: "can", f: { how: "Email", sent: "2026-12-01 10:00", arrived: "2026-12-02 10:00" }, signer: "", sigId: "" },
    page: page(agreement()) as never, company: null, file: null, today: "2026-12-15", key: "k", ...(insurerNone === undefined ? {} : { insurerNone }),
  });
  const bodyOf = (e: Env) => {
    const p = planSheet(e);
    if (!p.ok) throw new Error(p.msg);
    return p.request!.body;
  };
  it("sends insurerDenial only when no denial in 72 hours was chosen", () => {
    expect(bodyOf(env(true)).insurerDenial).toBe("none_within_72_hours");
    expect("insurerDenial" in bodyOf(env(false))).toBe(false);
    expect("insurerDenial" in bodyOf(env())).toBe(false);
  });
});

describe("owner6 panel: its words", () => {
  it("has every sentence in both word files", () => {
    const src = readFileSync(new URL("../../app/pages/project/agreement/LateCancellation.tsx", import.meta.url), "utf8");
    const found = new Set([...src.matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string));
    expect(found.size).toBeGreaterThan(15);
    const bad = [...found].filter((w) => (en as Record<string, string>)[wordKey(w)] !== w || !(es as Record<string, string>)[wordKey(w)]);
    expect(bad).toEqual([]);
  });
});
