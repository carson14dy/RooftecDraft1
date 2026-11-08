import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LienCard } from "../../app/components/payments/LienCard";
import type { InboundView } from "../../app/components/payments/payments-view";
import { WaitingCard } from "../../app/components/payments/WaitingCard";
import { AGREEMENT_ID, conflicts, lien, waiting } from "./t14-payments-fixtures";

// T14 stage 4 (S4-O7): waiting and conflict inbound events, and the contractor's work days with the lien deadline.

const noop = () => {};
const renderWaiting = (w: InboundView[], c: InboundView[], canManage = true) =>
  renderToStaticMarkup(createElement(WaitingCard, { waiting: w, conflicts: c, canManage, onDone: noop, onConflict: noop }));
type LienOver = Partial<Parameters<typeof LienCard>[0]>;
const renderLien = (known: boolean, o: LienOver = {}) =>
  renderToStaticMarkup(
    createElement(LienCard, { agreementId: AGREEMENT_ID, agreementState: "executed", lien: lien(known), today: "2026-11-08", canManage: true, onDone: noop, onConflict: noop, ...o }),
  );
const testid = (h: string, id: string) => {
  const m = new RegExp(`data-testid="${id}"[^>]*>([\\s\\S]*?)</(?:p|li)>`).exec(h);
  return m ? m[1]! : "";
};
const items = (h: string, id: string) => h.split(`<li data-testid="${id}"`).slice(1).map((s) => s.split("</li>")[0]!);

describe("WaitingCard", () => {
  it("(a) says nothing is waiting when both lists are empty", () => {
    const h = renderWaiting([], []);
    expect(h).toContain('data-testid="waiting-panel"');
    expect(h).toContain("Waiting entries");
    expect(h).toContain('data-testid="waiting-empty"');
    expect(h).toContain("Nothing is waiting.");
  });
  it("(b) a waiting row shows its facts and a Resume button only for Owner/Admin", () => {
    const h = renderWaiting(waiting(), []);
    const rows = items(h, "waiting");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain("Waiting for the entry it relates to");
    expect(rows[0]).toContain("$2,775.00");
    expect(rows[0]).toContain("Settled");
    expect(rows[0]).toContain("Manual");
    expect(h).toContain('data-reason="related_event"');
    expect(h).toContain('aria-label="Resume this entry"');
    expect(h).toContain(">Resume<");
    expect(renderWaiting(waiting(), [], false)).not.toContain(">Resume<");
  });
  it("(c) a conflict row needs reconciliation and has no Resume", () => {
    const h = renderWaiting([], conflicts());
    const rows = items(h, "conflict");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain("needs reconciliation");
    expect(rows[0]).not.toContain("Resume");
    expect(h).not.toContain("waiting-empty");
  });
  it("(d) a row whose recorder left says another Owner/Admin can resume it", () => {
    const w = [{ ...waiting()[0]!, reason: "recorder_not_active" }];
    expect(renderWaiting(w, [])).toContain("another Owner/Admin can resume it");
  });
  it("marks a simulated row as not money", () => {
    const w = [{ ...waiting()[0]!, mode: "simulated" as const }];
    const h = renderWaiting(w, []);
    expect(h).toContain("Simulated - not money");
    expect(h).toContain("pill warn");
  });
});

describe("LienCard", () => {
  it("(e) an unset CLK-9 is unknown with its reason and no date", () => {
    const d = testid(renderLien(false), "lien-deadline");
    expect(d).toContain("unknown");
    expect(d).toContain("CLK-9");
    expect(d).not.toMatch(/\d{4}-/);
  });
  it("(f) a known deadline is provisional - counsel", () => {
    expect(testid(renderLien(true), "lien-deadline")).toContain("2027-03-02 (provisional - counsel)");
  });
  it("shows the last work day and the description", () => {
    const h = renderLien(true);
    expect(testid(h, "last-work-day")).toContain("2026-11-04");
    expect(h).toContain("Work days and the lien deadline");
    expect(h).toContain("The lien-statement deadline counts from the last one.");
    expect(h).toContain("Entered by Casey Admin");
  });
  it("(g) a superseded day is marked corrected and has no Correct fold", () => {
    const rows = items(renderLien(true), "work-day");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('data-superseded="true"');
    expect(rows[0]).toContain("corrected");
    expect(rows[0]).not.toContain("Correct 2026-11-03");
    expect(rows[1]).toContain('data-superseded="false"');
    expect(rows[1]).toContain('aria-label="Correct 2026-11-04"');
    expect(rows[1]).toContain("correction of");
    expect(rows[1]).toContain("Save the correction");
  });
  it("lets Owner/Admin log a work day with today as the default and maximum", () => {
    const h = renderLien(true);
    expect(h).toContain('aria-label="Log a work day"');
    expect(h).toContain("Log the day");
    expect(h).toContain('max="2026-11-08"');
    expect(h).toContain('value="2026-11-08"');
  });
  it("(h) a cancelled agreement, or a non-manager, gets no forms", () => {
    expect(renderLien(true, { agreementState: "cancelled" })).not.toContain("Log a work day\"");
    expect(renderLien(true, { agreementState: "cancelled" })).not.toContain("Save the correction");
    expect(renderLien(true, { canManage: false })).not.toContain("Log the day");
  });
});
