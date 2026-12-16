import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { agreementBag, type AgreementInput, NO_ACTIONS, NO_UI } from "../../app/pages/project/agreement/bag";
import { type AgreementPage, type PageData } from "../../app/pages/project/agreement/data";
import { runSheet, planSheet } from "../../app/pages/project/agreement/save";
import { ruleSetWarning, warningText } from "../../app/pages/project/agreement/rule-set";
import { wordKey } from "../../app/pages/project/agreement/words";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Agreement";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// A60c: an Agreement tab for a job whose rule set is unknown (an area with no rules yet): the reason in words, the legal clocks read unknown, no Prepare.
// Synthetic data only.
const JOB = "11111111-1111-1111-1111-111111111111";
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Billings" };
const overview = { step: { id: "agreement", label: "Agreement", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Collect", on: "2026-12-20" } }, sections: [], funding: "cash" } as never;
const company = { companyPhone: "605-555-0100", legalName: "Dash Test Roofing LLC", legalAddress: "1 Test Way, Sioux Falls, SD", cityLicenseNo: "CL-1", exciseLicenseNo: "EX-1", notSet: [], timeZone: "America/Chicago", timeZoneMatches: true };
const page = (o: Record<string, unknown> = {}): AgreementPage =>
  ({
    project: { id: JOB, addressLine: "700 Dash Test Ave", unit: null, city: "Billings" }, can: { manage: true, send: true, payment: true, attach: true }, salesLanguage: "en",
    rulesPack: { version: "synthetic-1", counsel: "pending", sha256: "0".repeat(64), line: "Rules pack vsynthetic-1 - pending counsel" },
    company, eligibleVersions: [{ id: "v1", number: 1, state: "approved", documentSha256: null, validUntil: { known: true, value: "2026-12-30" } }],
    contacts: [{ projectContactId: "c1", contactId: "k1", role: "owner", name: "Wren Example", eRecords: { sms: null, email: null }, points: [] }],
    members: [], today: "2026-12-10", agreement: null, history: [], orderGate: { allowed: false, releaseAt: "x", reasons: [] }, payments: null, ...o,
  }) as never;
const data = (p: AgreementPage): PageData => ({ head, overview, agreement: p, company: "skipped", deliveries: { deliveries: [] }, levels: null }) as never;
const input = (d: PageData, over: Partial<AgreementInput> = {}): AgreementInput => ({ jobId: JOB, role: "owner_admin", data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over });
const bagOf = (p: AgreementPage, over: Partial<AgreementInput> = {}) => agreementBag(input(data(p), over));
const flat = (b: Record<string, unknown>) => (renderToStaticMarkup(Page(b as never)) + renderToStaticMarkup(PageAfter(b as never))).replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

const SHA = "a".repeat(64);
const onFile = (o: Record<string, unknown> = {}) => ({
  id: "22222222-2222-2222-2222-222222222222", versionId: "v1", versionNumber: 1, version: { id: "v1", number: 1, total: { known: true, value: "9250.00" }, validUntil: { known: true, value: "2026-12-30" } }, state: "approved", shown: "approved", revision: 4,
  paperOfRecord: "rooftec_pdf", ownerCheck: { source: "county_record", on: "2026-12-01" }, stormAnswer: "unknown", insuranceAnswer: "unknown", warnings: [],
  rulesPack: { version: "synthetic-1", counsel: "pending", sha256: SHA, current: true, line: "Rules pack vsynthetic-1 - pending counsel" }, timeZone: "America/Chicago", hashes: { quote: SHA, contract: SHA, notice: SHA },
  documents: [], approved: { by: "u1", name: "Wren Tester", at: "Thu Dec 10, 4:05 pm" }, signers: [], signatures: [], oralNotice: null, executed: null, clocks: { started: false, note: "x" },
  hold: { status: "held", reasons: ["no_executed_agreement"], reasonText: [], canOverride: false, released: null }, executeCheck: { ok: false, codes: ["signature_missing"] },
  gate: { practice: false, reasons: [] }, notices: { kinds: [], stormBecause: "unknown" }, salesLanguage: "en", paper: [], refund: null, cancellation: null, voided: null, ...o,
});
const plain = (b: Record<string, unknown>) => JSON.stringify(b, (_k, v) => (typeof v === "function" ? "fn" : v));

const MT = { known: false, reason: "Montana rules not set yet" };

const MT_WARNING = { key: "legal.rule_set_unknown", text: "x", values: { reason: "Montana rules not set yet" }, fingerprint: "f".repeat(64), acknowledged: null };

describe("the rule set is unknown", () => {
  it("offers Prepare, says the state window is not set and gives the federal reminder", () => {
    const b = bagOf(page({ ruleSet: MT }));
    expect(b).toMatchObject({ pg41Prep: true, pgPrepOwner: true, pgPrepVoid: false });
    expect(b).toMatchObject({
      pgXClkOn: true, pgXClkNote: false,
      pgXClk: [{ k: "State right to cancel", v: "not set" }, { k: "FTC cooling-off", v: "Federal rule (FTC Cooling-Off Rule, 16 CFR 429): the customer may cancel until midnight of the third business day after signing." }],
    });
    const text = flat(b);
    expect(text).toContain("Prepare the agreement…");
    expect(text).not.toContain("stays held");
  });
  it("writes the warning in plain words, from the reason", () => {
    expect(ruleSetWarning(MT.reason)).toBe("Montana rules not set: cancellation dates aren't tracked for this job.");
    expect(ruleSetWarning("This job has no area yet, so its rules are unknown")).toBe("This job has no area yet, so its rules are unknown: cancellation dates aren't tracked for this job.");
    expect(ruleSetWarning("The WA rules are not in this version of Rooftec")).toBe("The WA rules are not in this version of Rooftec: cancellation dates aren't tracked for this job.");
    expect(ruleSetWarning("This area's rules are not set yet")).toBe("This area's rules are not set: cancellation dates aren't tracked for this job.");
    expect(warningText(MT_WARNING)).toBe("Montana rules not set: cancellation dates aren't tracked for this job.");
    expect(warningText({ key: "legal.hold.windows_open", text: "server", values: {} })).toMatch(/^The cancellation windows have not both ended/);
    expect(warningText({ key: "something.else", text: "server sentence", values: {} })).toBe("server sentence");
  });
  it("reads the federal date after execution, labelled federal rule only, and no state date", () => {
    const executed = onFile({
      ruleSet: "unknown", state: "executed", shown: "executed", executed: { at: "Fri Dec 4, 2:10 pm", by: "u1", name: "Wren Tester" },
      federal: { lastDay: "2026-12-09", endsLocal: "Wed Dec 9, 11:59 pm", rule: "federal rule only" },
      clocks: { started: true, sd: { ends: { known: false, reason: "state window not set" }, dueLocalDay: null, rule: {} }, ftc: { ends: { known: true, text: "Wed Dec 9, 11:59 pm" }, dueLocalDay: "2026-12-09", rule: { days: [] } }, hold: { ends: { known: false, reason: "x" }, dueLocalDay: null, rule: {} }, refund: null },
      hold: { status: "held", reasons: ["windows_open"], reasonText: [], canOverride: true, released: null },
    });
    const b = bagOf(page({ agreement: executed, ruleSet: MT }));
    expect(b.pgXClk).toEqual(expect.arrayContaining([{ k: "State right to cancel", v: "not set", btn: false, go: expect.any(Function), aria: "" }]));
    const text = flat(b);
    expect(text).toContain("Federal rule only: the customer may cancel until Wed Dec 9, 11:59 pm.");
    expect(text).not.toContain("SD right to cancel");
    expect(b).toMatchObject({ pgXOvr: true });
    expect(String(b.pgXOvrText)).toContain("acknowledge");
  });
  it("an unknown rule set never says both windows have ended: the federal one has, the state one is not set", () => {
    for (const reasons of [["held_until"], ["mail_grace_unset"]]) {
      const executed = onFile({
        ruleSet: "unknown", state: "executed", shown: "executed", executed: { at: "Fri Dec 4, 2:10 pm", by: "u1", name: "Wren Tester" },
        federal: { lastDay: "2026-12-09", endsLocal: "Wed Dec 9, 11:59 pm", rule: "federal rule only" },
        clocks: { started: true, sd: { ends: { known: false, reason: "state window not set" }, dueLocalDay: null, rule: {} }, ftc: { ends: { known: true, text: "Wed Dec 9, 11:59 pm" }, dueLocalDay: "2026-12-09", rule: { days: [] } }, hold: { ends: { known: false, reason: "x" }, dueLocalDay: null, rule: {} }, refund: null },
        hold: { status: "held", reasons, reasonText: [], canOverride: true, released: null },
      });
      const text = flat(bagOf(page({ agreement: executed, ruleSet: MT })));
      expect(text, reasons.join()).toContain("The federal window has ended; the state window is not set.");
      expect(text, reasons.join()).toContain("open: the federal window has ended; the state window is not set");
      expect(text, reasons.join()).not.toContain("Both windows have ended");
      expect(text, reasons.join()).not.toContain("open: both windows have ended");
    }
  });
  it("every sentence it can write has a row in both word files", () => {
    const rows = [
      "{1} rules not set: cancellation dates aren't tracked for this job.", "The {1} rules are not in this version of Rooftec: cancellation dates aren't tracked for this job.",
      "This area's rules are not set: cancellation dates aren't tracked for this job.", "This job has no area yet, so its rules are unknown: cancellation dates aren't tracked for this job.", "State right to cancel", "not set", "Federal rule only: the customer may cancel until {1}.",
      "Federal rule (FTC Cooling-Off Rule, 16 CFR 429): the customer may cancel until midnight of the third business day after signing.",
      "A lawyer has not approved the Spanish wording yet. This paper is a practice copy in Spanish; executing it records it as it is.",
      "The cancellation windows have not both ended, or one is not set. Releasing the hold now is the Owner's override; the windows themselves are not changed.",
      "The federal window has ended; the state window is not set. The override releases the hold before its computed release time, with your written reason.", "The federal window has ended; the state window is not set. The override bridges the unset mail grace with your written reason.", "open: the federal window has ended; the state window is not set",
      "The oral notice of the right to cancel was not recorded at or before execution (S24).", "A signer's acknowledgment of the notice of cancellation is not recorded (S24).", "You",
    ];
    for (const r of rows) {
      const k = wordKey(r);
      expect((en as Record<string, string>)[k], k).toBeTruthy();
      expect((es as Record<string, string>)[k], k).toBeTruthy();
    }
  });
});

describe("the rule set is known or absent: the page is as it was", () => {
  it("a known rule set and no rule set draw the same bag", () => {
    const none = bagOf(page());
    const known = bagOf(page({ ruleSet: { known: true, key: "SD" } }));
    expect(Object.keys(known)).toEqual(Object.keys(none));
    expect(JSON.stringify(known, (_k, v) => (typeof v === "function" ? "fn" : v))).toBe(JSON.stringify(none, (_k, v) => (typeof v === "function" ? "fn" : v)));
    expect(none).toMatchObject({ pgPrepOwner: true, pgPrepVoid: false });
  });
  it("the file reads every rule-set sentence through t()", () => {
    expect(readFileSync("app/pages/project/agreement/rule-set.ts", "utf8")).toContain('t("This area');
  });
});

describe("a warning the server asks to acknowledge is not a refusal", () => {
  it("a 409 acknowledge_required comes back as its warnings, with no message and no field error", async () => {
    const plan = planSheet({ ui: { sheet: "ovr", f: { why: "Now." }, signer: "", sigId: "" }, page: page({ agreement: onFile({ hold: { status: "held", reasons: ["windows_open"], reasonText: [], canOverride: true, released: null } }) }), company: null, file: null, today: "2026-12-10", key: "k" });
    expect(plan.ok).toBe(true);
    const warnings = [{ ...MT_WARNING, acknowledged: null }];
    const res = async () => new Response(JSON.stringify({ error: "acknowledge_required", message: "x", warnings }), { status: 409, headers: { "content-type": "application/json" } });
    const out = await runSheet(res, plan as Extract<typeof plan, { ok: true }>);
    expect(out).toMatchObject({ done: false, warnings });
    expect(out.err).toBeUndefined();
  });
});

describe("no agreement yet, rule set unknown", () => {
  it("a job with no agreement offers Prepare", () => {
    expect(bagOf(page({ ruleSet: MT }))).toMatchObject({ pgPrepOwner: true, pgPrepVoid: false });
  });
  it("a job with no approved quote shows the federal reminder too", () => {
    const b = bagOf(page({ eligibleVersions: [], ruleSet: MT }));
    expect(flat(b)).toContain("Federal rule (FTC Cooling-Off Rule, 16 CFR 429)");
    expect(flat(b)).not.toContain("stays held");
  });
});

describe("the job's time zone", () => {
  it("reads today in the zone it is given, and in Chicago when it is given none", () => {
    // The step is due Dec 20: 16:00 UTC that day is still Dec 20 in Chicago and already Dec 21 in Auckland, so the frame's due line differs.
    const now = new Date("2026-12-20T16:00:00Z");
    const none = plain(bagOf(page(), { now }));
    expect(plain(bagOf(page(), { now, timeZone: "America/Chicago" }))).toBe(none);
    expect(plain(bagOf(page(), { now, timeZone: "Pacific/Auckland" }))).not.toBe(none);
  });
});
