import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { agreementBag, type AgreementInput, NO_ACTIONS, NO_UI, type UiState } from "../../app/pages/project/agreement/bag";
import { type AgreementPage, type PageData } from "../../app/pages/project/agreement/data";
import { canRequeue, isAgreementDelivery } from "../../app/pages/project/agreement/executed";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Agreement";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { wordKey } from "../../app/pages/project/agreement/words";

// A33d1: the executed job's cards on the Agreement bag: the Order hold with the Owner override, the walked days, the Customer's cancellation and the delivery log, in every state, by role.
// Synthetic data only: nothing below is a design sample or a real job.
const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SHA = "ab12cd34" + "0".repeat(56);
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const overview = { step: { id: "agreement", label: "Agreement", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Collect", on: "2026-12-20" } }, sections: [], funding: "cash" } as never;
const LEVELS: Record<string, string> = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full", pipeline: "full", settings: "full" };
const company = { companyPhone: "605-555-0100", legalName: "Dash Test Roofing LLC", legalAddress: "1 Test Way, Sioux Falls, SD", cityLicenseNo: "CL-1", exciseLicenseNo: "EX-1", notSet: [], timeZone: "America/Chicago", timeZoneMatches: true };
const contact = (n: number, name: string) => ({ projectContactId: id(60 + n), contactId: id(70 + n), role: "owner", name, eRecords: { sms: null, email: null }, points: [{ id: id(80 + n), kind: "email", masked: "w***@dash.test", consent: true }] });
const signer = (n: number, over: Record<string, unknown> = {}) => ({
  projectContactId: id(60 + n), contactId: id(70 + n), name: n === 1 ? "Wren Example" : "Sam Example", relationship: n === 1 ? "owner" : "co_owner", position: n, delivered: true, signed: true, simulatedOnly: false, acknowledged: true,
  executedCopy: null, executedCopyDelivered: false, ...over,
});
const clock = (kind: string, ends: unknown, rule: Record<string, unknown> = {}, due: string | null = null) => ({ kind, startsAt: "Fri Dec 4, 2:10 pm", startLocalDay: "2026-12-04", ends, dueLocalDay: due, rule, label: "pending counsel" });
const CLOCKS = {
  started: true,
  sd: clock("sd_signing", { known: true, text: "Mon Dec 7, 2:10 pm" }, { elapsedHours: "72" }),
  ftc: clock("ftc", { known: true, text: "Tue Dec 8, 11:59 pm" }, { businessDays: "3", days: [{ day: "2026-12-05", kind: "business", n: "1" }, { day: "2026-12-06", kind: "sunday", n: null }, { day: "2026-12-07", kind: "business", n: "2" }, { day: "2026-12-08", kind: "business", n: "3" }] }, "2026-12-08"),
  hold: clock("hold", { known: false, reason: "mail grace (CLK-6) is unset" }, { mailGraceHours: null }),
  refund: null, insurerDenial: "Insurance jobs only; not recorded (S26)",
};
const hold = (over: Record<string, unknown> = {}) => ({ status: "held", reasons: ["windows_open", "mail_grace_unset"], reasonText: [], canOverride: false, released: null, ...over });
const agreement = (o: Record<string, unknown> = {}) => ({
  id: AG, versionId: id(40), versionNumber: 2, version: { id: id(40), number: 2, total: { known: true, value: "9250.00" }, validUntil: { known: true, value: "2026-12-30" } }, state: "executed", shown: "executed", revision: 4,
  paperOfRecord: "rooftec_pdf", ownerCheck: null, stormAnswer: "unknown", insuranceAnswer: "unknown", warnings: [],
  rulesPack: { version: "synthetic-1", counsel: "pending", sha256: SHA, current: true, line: "Rules pack vsynthetic-1 - pending counsel" }, timeZone: "America/Chicago", hashes: { quote: SHA, contract: SHA, notice: SHA },
  documents: [], approved: { by: "u1", name: "Wren Tester", at: "Thu Dec 3, 4:05 pm" }, signers: [signer(1), signer(2)], signatures: [],
  oralNotice: { at: "Fri Dec 4, 1:50 pm", by: "u1", name: "Wren Tester", script: "pending counsel" }, executed: { at: "Fri Dec 4, 2:10 pm", by: "u1", name: "Wren Tester" },
  clocks: CLOCKS, hold: hold(), executeCheck: { ok: true }, gate: { practice: false }, notices: { kinds: ["door_to_door_notice"], stormBecause: null }, salesLanguage: "en", paper: [],
  refund: null, cancellation: null, voided: null, ...o,
});
const cancellation = (over: Record<string, unknown> = {}) => ({
  customerSentAt: "Mon Dec 7, 9:00 am", receivedAt: "Tue Dec 8, 3:00 pm", method: "mail", note: null, refundDueBy: { known: true, day: "2026-12-22", text: "Tue, Dec 22, 2026" }, refundLabel: "pending counsel", restocking: "amount not set - pending counsel",
  postmark: "readable", timeliness: [{ window: "sd_signing", known: true, withinWindow: true, label: "pending counsel" }, { window: "ftc", known: true, withinWindow: true, label: "pending counsel" }], orders: "Orders permanently blocked", by: "u1", name: "Wren Tester", at: "Tue Dec 8, 3:10 pm", ...over,
});
const refund = (over: Record<string, unknown> = {}) => ({ receivedDay: "2026-12-08", canceledDay: "2026-12-07", day: { known: true, day: "2026-12-22", text: "Tue, Dec 22, 2026" }, provisional: true, stormTarget: null, ...over });
const read_ = (o: Record<string, unknown> = {}, ag: Record<string, unknown> | null = agreement()): AgreementPage =>
  ({
    project: { id: JOB, addressLine: "700 Dash Test Ave", unit: null, city: "Sioux Falls" }, can: { manage: true, send: true, payment: true, attach: true }, salesLanguage: "en", rulesPack: { version: "synthetic-1", counsel: "pending", line: "Rules pack vsynthetic-1 - pending counsel", sha256: SHA },
    company, eligibleVersions: [{ id: id(40), number: 2, state: "approved", documentSha256: SHA, validUntil: { known: true, value: "2026-12-30" } }], contacts: [contact(1, "Wren Example"), contact(2, "Sam Example")],
    members: [{ userId: "u1", name: "Wren Tester" }], today: "2026-12-10", agreement: ag, history: [], orderGate: { allowed: false, releaseAt: "x", reasons: [] }, payments: null, ...o,
  }) as never;
const delivery = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(200 + n), purpose: "executed_copy", channel: "email_carson_mailbox", channelText: "Email from Carson's mailbox", mode: "manual", simulated: false, projectContactId: id(61), contactName: "Wren Example", recipient: "w***@dash.test", versionId: id(40),
  agreementId: AG, files: [{ kind: "contract", sha256: SHA }], status: "queued", suppressedReason: null, failedReason: null, message: null, link: null, created: { userId: "u1", name: "Wren Tester", at: "2026-12-04T20:10:00Z" },
  approved: null, handed: null, sentAt: null, outcome: null, revision: 2, ...over,
});
const data = (p: AgreementPage | PageData["agreement"], over: Partial<PageData> = {}): PageData =>
  ({ head, overview, agreement: p, company: "skipped", deliveries: { deliveries: [] }, levels: LEVELS, ...over }) as never;
const input = (d: PageData, over: Partial<AgreementInput> = {}): AgreementInput => ({ jobId: JOB, role: "owner_admin", data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over });
const bagOf = (d: PageData, over: Partial<AgreementInput> = {}) => agreementBag(input(d, over));
const html = (b: Record<string, unknown>) => renderToStaticMarkup(Page(b as never)) + renderToStaticMarkup(PageAfter(b as never));
const flat = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const ui = (over: Partial<UiState>): UiState => ({ ...NO_UI, ...over });
const exec = (o: Record<string, unknown> = {}, p: Record<string, unknown> = {}, over: Partial<PageData> = {}) => data(read_(p, agreement(o)), over);
const GC = { can: { manage: false, send: false, payment: false, attach: false } };

describe("the Order hold and the walked days", () => {
  it("held while a window runs: the chip, the server's reasons with the window ends, the walked days, and an Owner override that waits", () => {
    const b = bagOf(exec());
    expect(b).toMatchObject({ pgXOn: true, pgXChip: "Held", pgXChipCls: "kit-pill is-draft", pgXOrder: true, pgXOrderOff: true, pgXMail: true, pgXRel: false, pgXOvr: false, pgXClkOn: true, pgXClkNote: false });
    expect((b.pgXReasons as Array<{ t: string }>).map((r) => r.t)).toEqual([
      "Cancellation windows open: SD until Mon Dec 7, 2:10 pm; FTC until midnight ending Tuesday, December 8, 2026", "Mail grace is not set (CLK-6), so the release time is unknown",
    ]);
    expect(b.pgXOvrText).toBe("Opens after both windows end, midnight ending Tuesday, December 8, 2026.");
    const rows = Object.fromEntries((b.pgXClk as Array<{ k: string; v: string }>).map((r) => [r.k, r.v]));
    expect(rows["Agreement executed"]).toBe("Fri Dec 4, 2:10 pm");
    expect(rows["Required notices"]).toBe("Oral notice recorded; acknowledgments 2 of 2");
    expect(rows["SD right to cancel"]).toBe("the window ends Mon Dec 7, 2:10 pm · 72 elapsed hours");
    expect(rows["FTC cooling-off"]).toBe("Business day 1, Sat Dec 5 · Sun Dec 6: Sunday, skipped · Business day 2, Mon Dec 7 · Business day 3, Tue Dec 8; the window ends at midnight ending Tuesday, December 8, 2026");
    expect(rows["Order and dispatch hold"]).toBe("held at least to midnight ending Tuesday, December 8, 2026; release unknown (mail grace, CLK-6)");
    expect(rows["Owner override"]).toBe("Opens after both windows end, midnight ending Tuesday, December 8, 2026.");
    // The Mail grace chip is unknown until its constant is signed.
    expect((b.kitChips as { CLK6: { word: string; label: string } }).CLK6).toMatchObject({ word: "unknown", label: "unknown · Mail grace · CLK-6 · counsel" });
  });

  it("the override control is absent while a window runs (the walked days say when it opens); Order materials is held", () => {
    const out = html(bagOf(exec()));
    expect(out).not.toContain("pg-xovr-b");
    expect(out).not.toContain("Owner override…");
    expect(out).toMatch(/id="pg-xorder-b"[^>]*disabled/);
    expect(bagOf(exec()).shp).toMatchObject({ PG56: false });
  });

  it("both windows ended with the oral notice and every acknowledgment: the server says the override may be offered, and the control opens", () => {
    const open = vi.fn();
    const b = bagOf(exec({ hold: hold({ reasons: ["mail_grace_unset"], canOverride: true }) }), { act: { ...NO_ACTIONS, open } });
    expect(b).toMatchObject({ pgXOvr: true, pgXOvrOff: false, pgXOvrText: "Both windows have ended. The override bridges the unset mail grace with your written reason.", pgXOrderOff: true });
    (b.pgXOvrGo as () => void)();
    expect(open).toHaveBeenCalledWith("ovr", { f: {} });
    expect(html(b)).toMatch(/id="pg-xovr-b"(?![^>]*disabled)/);
  });

  it("a late oral notice reads 'recorded after execution' beside the hold's own reason, and an on-time one reads 'recorded'", () => {
    const late = bagOf(exec({ hold: hold({ reasons: ["oral_notice_missing"] }) }));
    const row = (b: Record<string, unknown>) => Object.fromEntries((b.pgXClk as Array<{ k: string; v: string }>).map((r) => [r.k, r.v]))["Required notices"];
    expect(row(late)).toBe("Oral notice recorded after execution; acknowledgments 2 of 2");
    expect((late.pgXReasons as Array<{ t: string }>).map((r) => r.t)).toContain("Oral notice not recorded before execution (S24)");
    expect(row(bagOf(exec()))).toBe("Oral notice recorded; acknowledgments 2 of 2");
    expect(row(bagOf(exec({ oralNotice: null, hold: hold({ reasons: ["oral_notice_missing"] }) })))).toBe("Oral notice not recorded; acknowledgments 2 of 2");
  });

  it("the override's words are true for each status: it bridges an unset mail grace, and releases ahead of a computed time that is set", () => {
    const ahead = bagOf(exec({ hold: hold({ reasons: ["held_until"], canOverride: true }) }));
    expect(ahead.pgXOvrText).toBe("Both windows have ended. The override releases the hold before its computed release time, with your written reason.");
    expect(ahead.pgXOvrText).not.toContain("unset mail grace");
    expect(bagOf(exec({ hold: hold({ reasons: ["mail_grace_unset"], canOverride: true }) })).pgXOvrText).toContain("bridges the unset mail grace");
  });

  it("the Mail grace chip links to Settings only for a role whose Settings area opens; for the others it reads and goes nowhere", () => {
    const go = vi.fn();
    const act = { ...NO_ACTIONS, go };
    const chip = (levels: Record<string, string> | null, role: AgreementInput["role"] = "owner_admin") => (bagOf(exec(), { role, act, data: exec({}, {}, { levels } as never) }).kitChips as { CLK6: { open: () => void; aria: string; label: string } }).CLK6;
    chip(LEVELS).open();
    expect(go).toHaveBeenCalledWith("/settings");
    expect(chip(LEVELS).aria).toContain("Open the setting");
    go.mockClear();
    for (const lv of [{ ...LEVELS, settings: "none" }, null]) {
      const c = chip(lv, "estimator");
      c.open();
      expect(go).not.toHaveBeenCalled();
      expect(c.aria).not.toContain("Open the setting");
      expect(c.label).toBe("unknown · Mail grace · CLK-6 · counsel");
    }
  });

  it("the override's sheet lists what is on record, live, and none of the design's sample facts", () => {
    const b = bagOf(exec({ hold: hold({ reasons: ["mail_grace_unset"], canOverride: true }) }), { ui: ui({ sheet: "ovr", f: { why: "Rain is coming." } }) });
    expect((b.pgOvrRec as Array<{ t: string }>).map((r) => r.t)).toEqual([
      "Both windows ended: SD Mon Dec 7, 2:10 pm; FTC midnight ending Tuesday, December 8, 2026", "Oral notice on record: given by Wren Tester, Fri Dec 4, 1:50 pm, before execution", "Notice acknowledgments: 2 of 2",
    ]);
    const out = flat(html(b));
    expect(out).toContain("Owner override of the hold · P-2001");
    expect(out).toContain("Both windows ended: SD Mon Dec 7, 2:10 pm");
    expect(out).not.toMatch(/Gabe|Nov 1[0-9]|Pat Lindgren|P-1039|P-1041|10:09 am|Notice acknowledgments: 2 of 2 Notice/);
    expect(b.shp).toMatchObject({ PG56: true });
    expect(b.pgOvrLabel).toBe("Release with an Owner override");
  });

  it("the sheet lists no facts while the server does not allow the override (it cannot open then)", () => {
    expect(bagOf(exec()).pgOvrRec).toEqual([]);
  });

  it("releasable (the computed time has passed): Order materials is enabled and releases; the override says to release without it", () => {
    const release = vi.fn();
    const b = bagOf(exec({ hold: hold({ status: "releasable", reasons: [] }) }), { act: { ...NO_ACTIONS, release } });
    expect(b).toMatchObject({ pgXChip: "Can be released", pgXOrder: true, pgXOrderOff: false, pgXOvr: false });
    const row = (b.pgXClk as Array<{ k: string; v: string }>).find((x) => x.k === "Owner override")!;
    expect(row.v).toBe("The computed release time has passed: release without an override.");
    (b.pgXOrderGo as () => void)();
    expect(release).toHaveBeenCalled();
    expect(html(b)).toMatch(/id="pg-xorder-b"(?![^>]*disabled)/);
  });

  it("released by an Owner override: the line, the reason and the link; no order button, no override", () => {
    const b = bagOf(exec({ hold: hold({ status: "released", reasons: [], released: { at: "Wed Dec 9, 9:00 am", kind: "owner_override", by: "u1", name: "Wren Tester", overrideReason: "Rain is coming." } }) }));
    expect(b).toMatchObject({ pgXChip: "Released", pgXRel: true, pgXOrder: false, pgXOvr: false, pgXMail: false, pgXHasReasons: false, pgXRelLine: "Hold released Wed Dec 9, 9:00 am; work commenced recorded.", pgXMat: `/projects/${JOB}/materials` });
    expect(b.pgXRelWhy).toBe("Released by an Owner override, Wren Tester: “Rain is coming”.");
    expect(flat(html(b))).toContain("Go to Materials");
  });

  it("released at the computed time says so", () => {
    const b = bagOf(exec({ hold: hold({ status: "released", reasons: [], released: { at: "Wed Dec 9, 9:00 am", kind: "computed_time", by: "u1", name: "Wren Tester", overrideReason: null } }) }));
    expect(b.pgXRelWhy).toBe("Released at the computed release time.");
  });

  it("an unknown window end stays unknown, with its reason, and a table gap offers no override", () => {
    const gap = { ...CLOCKS, ftc: clock("ftc", { known: false, reason: "the holiday table does not cover these dates" }, { days: [] }) };
    const b = bagOf(exec({ clocks: gap, hold: hold({ reasons: ["holiday_table_gap"] }) }));
    expect((b.pgXReasons as Array<{ t: string }>)[0]!.t).toBe("A cancellation window is unknown: the holiday table (CLK-5) does not cover it");
    expect(b.pgXOvrText).toBe("No override: a cancellation window is unknown (CLK-5 holiday table).");
    const rows = Object.fromEntries((b.pgXClk as Array<{ k: string; v: string }>).map((r) => [r.k, r.v]));
    expect(rows["FTC cooling-off"]).toContain("unknown, because the holiday table does not cover these dates");
  });

  it("an agreement not yet executed: the clocks wait, and the hold says why; no agreement reads the order gate", () => {
    const a = bagOf(exec({ state: "approved", shown: "approved", executed: null, oralNotice: null, clocks: { started: false, note: "x" }, hold: hold({ reasons: ["no_executed_agreement"] }) }));
    expect(a).toMatchObject({ pgXOn: true, pgXClkOn: false, pgXClkNote: true, pgXOvr: false, pgXMail: false });
    expect((a.pgXReasons as Array<{ t: string }>).map((r) => r.t)).toEqual(["No executed agreement"]);
    const none = bagOf(data(read_({ orderGate: { allowed: false, releaseAt: "x", reasons: ["no_executed_agreement"] } }, null)));
    expect((none.pgXReasons as Array<{ t: string }>).map((r) => r.t)).toEqual(["No executed agreement"]);
  });
});

describe("the Customer's cancellation", () => {
  const cancelled = (c: Record<string, unknown> = {}, r: Record<string, unknown> | null = refund(), p: Record<string, unknown> = {}) =>
    exec({ state: "cancelled", shown: "cancelled", hold: hold({ status: "cancelled", reasons: ["cancelled"] }), cancellation: cancellation(c), refund: r }, p);

  it("executed and not cancelled: the Owner can record one; Sales are told the Owner does; the General contractor sees no card", () => {
    expect(bagOf(exec())).toMatchObject({ pg41CanOn: true, pg41Can: { owner: true, sales: false, done: false } });
    expect(bagOf(exec(), { role: "estimator" }).pg41Can).toMatchObject({ owner: true });
    expect(bagOf(exec({}, GC), { role: "estimator" }).pg41Can).toMatchObject({ owner: false, sales: true });
    expect(bagOf(exec({}, GC), { role: "general_contractor" })).toMatchObject({ pg41CanOn: false });
    const open = vi.fn();
    (bagOf(exec(), { act: { ...NO_ACTIONS, open } }).pgCanGo as () => void)();
    expect(open).toHaveBeenCalledWith("can", { f: {} });
  });

  it("timely: the record, the windows, a provisional refund line and the storm target not set", () => {
    const b = bagOf(cancelled({}, refund({ stormTarget: { known: false, reason: "no signed constant" } })));
    const c = b.pg41Can as { done: boolean; rows: Array<{ k: string; v: string }>; timely: Array<{ k: string; v: string }>; refund: string; storm: Array<{ t: string }>; at: string };
    expect(c.done).toBe(true);
    expect(c.rows).toEqual([{ k: "Customer sent it", v: "Mon Dec 7, 9:00 am" }, { k: "It arrived", v: "Tue Dec 8, 3:00 pm" }, { k: "How", v: "Mail" }, { k: "Note", v: "none" }]);
    expect(c.timely).toEqual([{ k: "SD right to cancel", v: "inside the window · pending counsel" }, { k: "FTC cooling-off", v: "inside the window · pending counsel" }]);
    expect(c.refund).toBe("Refund due by Tue, Dec 22, 2026 · Provisional: counsel to confirm");
    expect(c.storm).toEqual([{ t: "Storm damage refund target: not set (no signed constant)" }]);
    expect(c.at).toBe("Recorded Tue Dec 8, 3:10 pm by Wren Tester");
    expect(b).toMatchObject({ pgMoveLost: true, pgFind: "Cancelled by the customer: orders are blocked for good.", pgXChip: "Blocked for good", pgXOrder: false, pgXOvr: false });
    expect(flat(html(b))).toContain("Refund due by Tue, Dec 22, 2026 · Provisional: counsel to confirm");
  });

  it("late: after the window ended; and an unknown window says unknown with its reason", () => {
    const late = bagOf(cancelled({ timeliness: [{ window: "sd_signing", known: true, withinWindow: false, label: "pending counsel" }, { window: "ftc", known: false, reason: "the holiday table does not cover these dates", label: "pending counsel" }] }));
    expect((late.pg41Can as { timely: unknown[] }).timely).toEqual([
      { k: "SD right to cancel", v: "after the window ended · pending counsel" }, { k: "FTC cooling-off", v: "unknown, because the holiday table does not cover these dates · pending counsel" },
    ]);
  });

  it("an unreadable postmark is honoured as on time, and the sent time that was not given stays unknown", () => {
    const b = bagOf(cancelled({
      customerSentAt: null, postmark: "unreadable",
      timeliness: [{ window: "sd_signing", known: true, withinWindow: true, because: "postmark_unreadable", label: "pending counsel" }, { window: "ftc", known: true, withinWindow: true, because: "postmark_unreadable", label: "pending counsel" }],
    }));
    const c = b.pg41Can as { rows: Array<{ k: string; v: string }>; timely: Array<{ v: string }> };
    expect(c.rows).toContainEqual({ k: "Customer sent it", v: "not known: the postmark cannot be read" });
    expect(c.rows).toContainEqual({ k: "Postmark", v: "unreadable, honoured as on time" });
    expect(c.timely.map((x) => x.v)).toEqual(["inside the window (postmark unreadable, honoured as on time) · pending counsel", "inside the window (postmark unreadable, honoured as on time) · pending counsel"]);
  });

  it("the refund line and the storm target come from the read; an unknown day reads unknown; a known storm target is drawn", () => {
    const unknown = bagOf(cancelled({}, refund({ day: { known: false, reason: "the holiday table does not cover this date" } })));
    expect((unknown.pg41Can as { refund: string }).refund).toBe("Refund due by: unknown (the holiday table does not cover this date) · Provisional: counsel to confirm");
    const storm = bagOf(cancelled({}, refund({ stormTarget: { known: true, day: "2026-12-18", text: "Fri, Dec 18, 2026" } })));
    expect((storm.pg41Can as { storm: unknown[] }).storm).toEqual([{ t: "Storm damage refund target: Fri, Dec 18, 2026" }]);
    // Without a storm job there is no target line at all.
    expect((bagOf(cancelled()).pg41Can as { storm: unknown[] }).storm).toEqual([]);
  });

  it("what was collected: neither money line without a payments read, nothing owed on zero, the amount otherwise", () => {
    expect(bagOf(cancelled())).toMatchObject({ pgCanMoney: false, pgCanOwed: "" });
    expect(bagOf(cancelled({}, refund(), { payments: { collected: "0.00", outstanding: "9250.00", refunded: "0.00", reversed: "0.00", state: "cancelled" } }))).toMatchObject({ pgCanMoney: true, pgCanOwed: "" });
    expect(bagOf(cancelled({}, refund(), { payments: { collected: "2000.00", outstanding: "0.00", refunded: "0.00", reversed: "0.00", state: "cancelled" } }))).toMatchObject({ pgCanMoney: false, pgCanOwed: "Collected: $2,000.00. The refund owed is on the Payments tab." });
  });

  it("a fully refunded job does not read 'Nothing was collected': collected is net of refunds, so its own sentence says the money went back", () => {
    for (const back of [{ refunded: "3000.00", reversed: "0.00" }, { refunded: "0.00", reversed: "3000.00" }]) {
      const b = bagOf(cancelled({}, refund(), { payments: { collected: "0.00", outstanding: "9250.00", ...back, state: "cancelled" } }));
      expect(b).toMatchObject({ pgCanMoney: false, pgCanOwed: "Nothing is left to refund: the payments received were refunded or reversed. The rows are on the Payments tab." });
      expect(flat(html(b))).not.toContain("Nothing was collected");
    }
    // Partly refunded: money is still held, so the amount line reads as before.
    expect(bagOf(cancelled({}, refund(), { payments: { collected: "500.00", outstanding: "0.00", refunded: "2500.00", reversed: "0.00", state: "cancelled" } }))).toMatchObject({ pgCanMoney: false, pgCanOwed: "Collected: $500.00. The refund owed is on the Payments tab." });
    // Nothing ever came in: the design's own line is still drawn.
    const never = bagOf(cancelled({}, refund(), { payments: { collected: "0.00", outstanding: "9250.00", refunded: "0.00", reversed: "0.00", state: "cancelled" } }));
    expect(flat(html(never))).toContain("Nothing was collected, so no refund is owed.");
  });

  it("Move to Lost & Dead: offered after a cancellation to the roles that may retire, never on a retired job", () => {
    expect(bagOf(cancelled())).toMatchObject({ pgMoveLost: true });
    expect(bagOf(cancelled(), { data: { ...cancelled(), levels: { ...LEVELS, pipeline: "read" } } })).toMatchObject({ pgMoveLost: false });
    expect(bagOf({ ...cancelled(), head: { ...head, status: "retired" } } as never)).toMatchObject({ pgMoveLost: false });
    expect(bagOf(exec())).toMatchObject({ pgMoveLost: false });
    const openRetire = vi.fn();
    (bagOf(cancelled(), { act: { ...NO_ACTIONS, openRetire } }).pgMoveGo as () => void)();
    expect(openRetire).toHaveBeenCalled();
  });

  it("PG-57: the job number, the server's methods, the unreadable postmark as its own choice, and none of the design's sample", () => {
    const b = bagOf(exec(), { ui: ui({ sheet: "can", f: { how: "Mail, postmark unreadable" } }) });
    expect((b.pgHows as Array<{ label: string; pressed: string }>).map((h) => [h.label, h.pressed])).toEqual([["Mail", "false"], ["Hand delivery", "false"], ["Email", "false"], ["Other", "false"], ["Mail, postmark unreadable", "true"]]);
    const out = flat(html(b));
    expect(out).toContain("Record a cancellation · P-2001");
    expect(out).toContain("Mail, postmark unreadable");
    expect(out).not.toMatch(/P-10\d\d|Carson DeYoung|10:09 am/);
    expect(b.shp).toMatchObject({ PG57: true });
  });
});

describe("the roles", () => {
  it("the General contractor reads the clocks and the hold: no amount, no order button, no override, no cancellation card, no send", () => {
    const d = exec({ version: { id: id(40), number: 2, validUntil: { known: true, value: "2026-12-30" } } }, GC, { deliveries: { deliveries: [delivery(1)] } as never });
    const b = bagOf(d, { role: "general_contractor" });
    expect(b).toMatchObject({ pgXOn: true, pgXMail: false, pgXOrder: false, pgXOvr: false, pgXSales: false, pg41CanOn: false, pgSendOn: false, pgMoveLost: false, pgAmts: [], pgXClkOn: true });
    const row = (b.pgDels as Array<Record<string, unknown>>)[0]!;
    expect(row).toMatchObject({ step1: false, step2: false, failed: false, canWithdraw: false, notShown: true });
    const out = flat(html(b));
    expect(out).not.toMatch(/9,?250/);
    expect(out).not.toContain("Record a cancellation");
    expect(out).not.toContain("Owner override…");
  });

  it("Sales read the hold with the design's Sales line and have no control on it or on the cancellation", () => {
    const b = bagOf(exec({}, GC), { role: "estimator" });
    expect(b).toMatchObject({ pgXSales: true, pgXOrder: false, pgXOvr: false, pgSalesHoldText: "The Owner or an Admin orders materials once the hold is released." });
    expect(flat(html(b))).toContain("The Owner or an Admin orders materials once the hold is released.");
  });
});

describe("the delivery log", () => {
  const rowsOf = (dels: unknown[], over: Partial<PageData> = {}, o: Partial<AgreementInput> = {}, p: Record<string, unknown> = {}) =>
    bagOf(exec({}, p, { deliveries: { deliveries: dels } as never, ...over }), o).pgDels as Array<Record<string, unknown>>;

  it("states: loading, unavailable (with a retry), another person's job, nothing sent, and rows", () => {
    expect(bagOf(exec({}, {}, { deliveries: "loading" }))).toMatchObject({ pgDelLoading: true, pgDelReady: false });
    expect(bagOf(exec({}, {}, { deliveries: "unavailable" }))).toMatchObject({ pgDelUnavail: true, pgDelReady: false });
    expect(bagOf(exec({}, {}, { deliveries: "denied" }))).toMatchObject({ pgDelNotMine: true, pgDelReady: true, pgDels: [] });
    expect(bagOf(exec())).toMatchObject({ pgDelReady: true, pgDelNone: true, pgDels: [], pgAsOf: false, pgSamOn: false, pgCustOn: false });
    expect(flat(html(bagOf(exec())))).toContain("Nothing sent yet.");
  });

  it("the Agreement page lists its own deliveries: quotes and money papers belong to other pages", () => {
    expect(isAgreementDelivery({ purpose: "executed_copy" })).toBe(true);
    expect(isAgreementDelivery({ purpose: "agreement" })).toBe(true);
    for (const p of ["quote", "invoice", "receipt", "credit_memo", "payment_reminder"] as const) expect(isAgreementDelivery({ purpose: p })).toBe(false);
    expect(rowsOf([delivery(1, { purpose: "invoice" }), delivery(2, { purpose: "quote" }), delivery(3)])).toHaveLength(1);
  });

  it("a draft is approved, a queued one handed off (message once), a handed one marked sent, sent earlier or failed", () => {
    const calls: string[] = [];
    const act = { ...NO_ACTIONS, approve: (i: string) => calls.push("approve " + i), handoff: (i: string) => calls.push("handoff " + i), markSent: (i: string) => calls.push("sent " + i), open: (s: string, i?: { target?: string }) => calls.push(`${s} ${i?.target}`) };
    const [draft, queued, handed] = rowsOf([delivery(1, { status: "draft", purpose: "reminder" }), delivery(2), delivery(3, { status: "handed" })], {}, { act: act as never });
    expect(draft).toMatchObject({ label: "Reminder to Wren Example", status: "Draft", step1: true, notShown: true, prep: "Approve the reminder", shown: false });
    (draft!.prepare as () => void)();
    expect(queued).toMatchObject({ label: "Executed copy to Wren Example", status: "Queued", step1: true, notShown: true, prep: "Prepare the email for Carson's mailbox" });
    (queued!.prepare as () => void)();
    expect(handed).toMatchObject({ status: "Handed - awaiting confirmation", step2: true, step1: false });
    (handed!.sent as () => void)();
    (handed!.earlier as () => void)();
    (handed!.fail as () => void)();
    expect(calls).toEqual([`approve ${id(201)}`, `handoff ${id(202)}`, `sent ${id(203)}`, `earlier ${id(203)}`, `fail ${id(203)}`]);
  });

  it("the handed-off message shows once, with the app to open it in; it is gone when the delivery is sent", () => {
    const shown = { [id(202)]: { message: "Your agreement is ready.", uri: "mailto:x@dash.test?body=Your", copied: false }, [id(203)]: { message: "Gone.", uri: "sms:1", copied: false } };
    const [a, b] = rowsOf([delivery(2, { status: "handed" }), delivery(3, { status: "sent", sentAt: "2026-12-05T15:00:00Z" })], {}, { shown });
    expect(a).toMatchObject({ shown: true, body: "Your agreement is ready.", openLabel: "Open in Mail", step1: true, notShown: false, step2: true, copied: false });
    expect(b).toMatchObject({ shown: false, body: "", status: "Sent" });
    expect(rowsOf([delivery(2, { status: "handed" })], {}, { shown: { [id(202)]: { message: "m", uri: "sms:+1", copied: true } } })[0]).toMatchObject({ openLabel: "Open in Messages", copied: true });
  });

  it("a failed or suppressed executed copy with no later copy can be queued again; a live link can be withdrawn", () => {
    const failed = delivery(1, { status: "failed", failedReason: "bounced", link: { linkId: id(300), expiresOn: "2026-12-20", revoked: false } });
    const later = delivery(2, { status: "queued", created: { userId: "u1", name: null, at: "2026-12-05T10:00:00Z" } });
    expect(canRequeue(failed as never, [failed, later] as never)).toBe(false);
    expect(canRequeue(failed as never, [failed] as never)).toBe(true);
    expect(canRequeue(delivery(1, { status: "queued" }) as never, [] as never)).toBe(false);
    const [row] = rowsOf([failed]);
    expect(row).toMatchObject({ failed: true, canWithdraw: true, until: "Link works until the end of Dec 20, 2026" });
    expect(rowsOf([delivery(1, { link: { linkId: id(300), expiresOn: "2026-12-20", revoked: true } })])[0]).toMatchObject({ canWithdraw: false, until: "Link revoked" });
    expect(rowsOf([delivery(1, { status: "suppressed", suppressedReason: "opted_out" })])[0]).toMatchObject({ status: "Suppressed: the customer opted out" });
    expect(rowsOf([delivery(1, { simulated: true, mode: "simulated", status: "sent" })])[0]!.status).toBe("Simulated: Sent");
  });

  it("Send is offered on an approved agreement to those who may send, and only then", () => {
    const approved = (over: Record<string, unknown> = {}, role: AgreementInput["role"] = "owner_admin") => bagOf(data(read_(over, agreement({ state: "approved", shown: "approved", executed: null, clocks: { started: false, note: "x" } }))), { role });
    expect(approved()).toMatchObject({ pgSendOn: true });
    expect(approved({ can: { manage: false, send: false, payment: false, attach: true } }, "estimator")).toMatchObject({ pgSendOn: false });
    expect(bagOf(exec())).toMatchObject({ pgSendOn: false });
  });

  it("Sales hand over: a role with can.handover and no can.send is offered Send on an approved agreement, and none of the log's other controls; never the General contractor", () => {
    const sales = { can: { manage: false, send: false, handover: true, payment: false, attach: true } };
    const approvedAs = (p: Record<string, unknown>, role: AgreementInput["role"], deliveries: unknown[] = []) =>
      bagOf(data(read_(p, agreement({ state: "approved", shown: "approved", executed: null, clocks: { started: false, note: "x" } })), { deliveries: { deliveries } as never }), { role });
    expect(approvedAs(sales, "estimator")).toMatchObject({ pgSendOn: true });
    // Not offered once the agreement is executed, or to a role with neither flag, or to the General contractor even if the flag were set.
    expect(bagOf(exec({}, sales), { role: "estimator" })).toMatchObject({ pgSendOn: false });
    expect(approvedAs({ can: { manage: false, send: false, handover: false, payment: false, attach: false } }, "estimator")).toMatchObject({ pgSendOn: false });
    expect(approvedAs(sales, "general_contractor")).toMatchObject({ pgSendOn: false });
    // The queued row is read, with no approve, hand-off, outcome, revoke or executed-copy control: those stay with delivery.send.
    const [row] = approvedAs(sales, "estimator", [delivery(1, { purpose: "agreement", status: "queued", link: { linkId: id(300), expiresOn: "2026-12-20", revoked: false } })]).pgDels as Array<Record<string, unknown>>;
    expect(row).toMatchObject({ step1: false, step2: false, failed: false, canWithdraw: false });
    // The Owner's own read of the same row has them.
    const [own] = approvedAs({}, "owner_admin", [delivery(1, { purpose: "agreement", status: "queued" })]).pgDels as Array<Record<string, unknown>>;
    expect(own).toMatchObject({ step1: true });
  });

  it("every row's text is a live record: none of the design's sample deliveries or people", () => {
    const out = flat(html(bagOf(exec({}, {}, { deliveries: { deliveries: [delivery(1), delivery(2, { status: "handed" })] } as never }))));
    expect(out).toContain("Executed copy to Wren Example");
    expect(out).not.toMatch(/Sam Lindgren|Pat Lindgren|As of 10:12|Open what the customer sees|P-10\d\d/);
  });
});

describe("the page's words", () => {
  it("has every fixed sentence of the executed cards in both word files", () => {
    const text = ["executed.ts", "Send.tsx"].map((f) => readFileSync(new URL(`../../app/pages/project/agreement/${f}`, import.meta.url), "utf8")).join("\n");
    const found = new Set<string>();
    for (const m of text.matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));
    expect(found.size).toBeGreaterThan(60);
    const bad = [...found].filter((w) => (en as Record<string, string>)[wordKey(w)] !== w && !Object.values(en).includes(w));
    expect(bad).toEqual([]);
    expect([...found].filter((w) => (en as Record<string, string>)[wordKey(w)] === w && !(es as Record<string, string>)[wordKey(w)])).toEqual([]);
  });
});

// A33d2: rules the old screen's tests held (agreement-view, t13-review-clock-screens, t14-payments-entry, t14-review-f10), now held on the page.
describe("A33d2: rules re-pointed from the old components", () => {
  it("the payments line words a recorded zero, never $0.00, and a cancelled agreement prints no outstanding figure (was PaymentsLine, T13 page rule, F10)", () => {
    const line = (payments: { collected: string; outstanding: string; state: "executed" | "cancelled" }) => bagOf(data(read_({ payments }, agreement()))).pgPay as string;
    expect(line({ collected: "925.00", outstanding: "8325.00", state: "executed" })).toBe("Payments: $925.00 collected, $8,325.00 outstanding");
    expect(line({ collected: "0.00", outstanding: "9250.00", state: "executed" })).toBe("Payments: nothing collected yet, $9,250.00 outstanding");
    expect(line({ collected: "9250.00", outstanding: "0.00", state: "executed" })).toBe("Payments: $9,250.00 collected, nothing outstanding");
    expect(line({ collected: "0.00", outstanding: "0.00", state: "executed" })).toBe("Payments: nothing collected yet, nothing outstanding");
    expect(line({ collected: "925.00", outstanding: "8325.00", state: "cancelled" })).toBe("Payments: $925.00 collected. The agreement was cancelled.");
    expect(line({ collected: "0.00", outstanding: "9250.00", state: "cancelled" })).toBe("Payments: nothing collected. The agreement was cancelled.");
    for (const p of [line({ collected: "0.00", outstanding: "9250.00", state: "executed" }), line({ collected: "0.00", outstanding: "9250.00", state: "cancelled" })]) expect(p).not.toContain("$0.00");
    expect(line({ collected: "925.00", outstanding: "8325.00", state: "cancelled" })).not.toContain("8,325");
    expect(bagOf(data(read_({ payments: null }, agreement())))).toMatchObject({ pgPayOn: false });
  });

  it("a rule slice the server leaves out reads unknown with its constant, and the zone is the agreement's own (was F49)", () => {
    const bare = { ...CLOCKS, sd: clock("sd_signing", { known: true, text: "Mon Dec 7, 2:10 pm" }, {}), ftc: clock("ftc", { known: true, text: "Tue Dec 8, 11:59 pm" }, {}) };
    const rows = Object.fromEntries((bagOf(exec({ clocks: bare })).pgXClk as Array<{ k: string; v: string }>).map((r) => [r.k, r.v]));
    expect(rows["SD right to cancel"]).toContain("unknown (CLK-3)");
    expect(JSON.stringify(rows)).not.toMatch(/72 elapsed|3 business days/);
    // The design's own "Times are Central" intro line stays as drawn (open item, A33c); the card's line names the agreement's zone.
    expect(bagOf(exec({ timeZone: "America/Denver" })).pgXSmall).toContain("Times are local time (America/Denver)");
  });

  it("a signer with only a simulated signature reads not signed (was SignersPanel)", () => {
    const b = bagOf(data(read_({}, agreement({ state: "approved", shown: "sent", executed: null, clocks: { started: false }, hold: hold({ status: "held", reasons: ["no_executed_agreement"] }), signers: [signer(1, { signed: false, simulatedOnly: true })] }))));
    const rows = b.pg41Sig as Array<{ lines: Array<{ t: string; ok: boolean }> }>;
    expect(rows[0]!.lines.find((l) => l.t === "Not signed: only a simulated signature")).toMatchObject({ ok: false });
  });
});

describe("the permission panel when the server withholds the customer amounts", () => {
  const withheld = (can: Record<string, boolean> = { manage: false, send: false, handover: true, payment: false, attach: false }) => exec({}, { amountsWithheld: true, can });
  const panel = (b: Record<string, unknown>) => ({ denied: b.shPageDenied, title: b.shPermTitle, text: b.shPermText });

  it("an Estimator on a job that is not theirs: Permission needed, with the Estimator's sentence and no figure", () => {
    const b = bagOf(withheld(), { role: "estimator" });
    expect(panel(b)).toEqual({ denied: true, title: "Permission needed", text: "Amounts show only on a job you sold. Ask the Owner or the seller." });
    expect(flat(html(b))).not.toContain("$");
  });

  it("any other role whose amounts are withheld: Permission needed, with the Owner-permission sentence", () => {
    expect(panel(bagOf(withheld(), { role: "project_manager" }))).toEqual({ denied: true, title: "Permission needed", text: "Customer amounts need the Owner’s permission." });
  });

  it("the General contractor with the amounts withheld reads the page with no amount", () => {
    // The server sends this body with the contract total left out (A32).
    const noTotal = exec({ version: { id: id(40), number: 2, validUntil: { known: true, value: "2026-12-30" } } }, { amountsWithheld: true, can: { manage: false, send: false, handover: false, payment: false, attach: false } });
    const b = bagOf(noTotal, { role: "general_contractor" });
    expect(b).toMatchObject({ shPageDenied: false, pgAmts: [], pgPayOn: false });
    expect(flat(html(b))).not.toMatch(/\$\d/);
  });

  it("the Owner or an Admin, and an Estimator on their own job, are never shown the panel", () => {
    // The server withholds nothing from either: the read has no `amountsWithheld`, and the page draws. Even a stray flag never hides the page from the Owner or an Admin.
    expect(bagOf(exec(), { role: "owner_admin" })).toMatchObject({ shPageDenied: false });
    expect(bagOf(withheld(), { role: "owner_admin" })).toMatchObject({ shPageDenied: false });
    expect(bagOf(exec({}, { can: { manage: false, send: false, handover: true, payment: false, attach: true } }), { role: "estimator" })).toMatchObject({ shPageDenied: false });
  });
});
