import { describe, expect, it } from "vitest";

import {
  DOCUMENT_WORDING_MANIFEST,
  type HoldInput,
  PRACTICE_REASONS,
  type PracticeInput,
  RULES_PACK,
  STORM_REFUND_UNSET,
  cancellationTimeliness,
  holdReleaseAtMs,
  holdState,
  known,
  noticesRequired,
  paymentScheduleSet,
  paperLanguageFor,
  practiceCopy,
  practiceReasonWordKey,
  refundDueDay,
  refundLine,
  spanishWordingApproved,
  unknown,
} from "../src/server";

// A33a (docs/changes/2026-12-10-A33a.md): each dated line has a test here. The names carry the line they pin.

const ms = (iso: string): bigint => BigInt(Date.parse(iso));

const complete: PracticeInput = {
  cityLicenseNo: "SYN-CITY-1",
  exciseLicenseNo: "SYN-EXC-1",
  legalName: "Synthetic Roofing LLC",
  totalCents: 1_000_000n,
  extrasCents: 0n,
  paymentScheduleSet: true,
  validUntil: "2027-06-30",
  warrantyYears: 5,
  salesLanguage: "en",
};

describe("dated line: question 59 and 1.4e, the practice-copy gate", () => {
  it("with every value set, the only reason left is the standing practice-mode rule", () => {
    expect(practiceCopy(complete)).toEqual({ practice: true, reasons: ["practice_mode_rule"] });
  });

  it.each([
    ["cityLicenseNo", null, "city_license_not_set"],
    ["cityLicenseNo", "   ", "city_license_not_set"],
    ["exciseLicenseNo", null, "excise_license_not_set"],
    ["legalName", null, "legal_name_not_set"],
    ["totalCents", null, "total_not_set"],
    ["extrasCents", null, "extras_not_set"],
    ["paymentScheduleSet", false, "payment_schedule_not_set"],
    ["validUntil", null, "valid_until_not_set"],
    ["warrantyYears", null, "warranty_term_not_set"],
  ] as const)("%s = %j adds %s", (field, value, code) => {
    const r = practiceCopy({ ...complete, [field]: value });
    expect(r).toEqual({ practice: true, reasons: [code, "practice_mode_rule"] });
  });

  it("a zero total or zero extras is a set value, never unset (unknown is not zero, and zero is not unknown)", () => {
    expect(practiceCopy({ ...complete, extrasCents: 0n })).toEqual({ practice: true, reasons: ["practice_mode_rule"] });
  });

  it("everything unset lists every reason, each once, in the declared order", () => {
    const r = practiceCopy({ ...complete, cityLicenseNo: null, exciseLicenseNo: null, legalName: null, totalCents: null, extrasCents: null, paymentScheduleSet: false, validUntil: null, warrantyYears: null });
    expect(r.practice && r.reasons).toEqual(PRACTICE_REASONS.filter((c) => c !== "spanish_wording_not_lawyer_approved"));
  });

  it("a payment schedule is set only when a schedule exists and its deposit rule is not the unset rule", () => {
    expect(paymentScheduleSet(null)).toBe(false);
    expect(paymentScheduleSet({ depositRule: { rule: "unset" } })).toBe(false);
    expect(paymentScheduleSet({ depositRule: null })).toBe(false);
    expect(paymentScheduleSet({ depositRule: { cap: "off" } })).toBe(true);
    expect(paymentScheduleSet({ depositRule: { cap: "on", percent: "100000", maxCents: "500000" } })).toBe(true);
    const unsetRule = practiceCopy({ ...complete, paymentScheduleSet: paymentScheduleSet({ depositRule: { rule: "unset" } }) });
    expect(unsetRule.practice && unsetRule.reasons).toContain("payment_schedule_not_set");
  });

  it("every reason code has a word key in the app. namespace", () => {
    for (const c of PRACTICE_REASONS) expect(practiceReasonWordKey(c)).toMatch(/^app\.agreement-gate-[a-z0-9-]+$/);
  });
});

describe("dated line: rows W40 and W59, a Spanish sale", () => {
  it("is a practice copy for the lawyer-approval reason while no Spanish version is approved, and an English sale is not", () => {
    expect(spanishWordingApproved()).toBe(false);
    expect(practiceCopy({ ...complete, salesLanguage: "es" })).toEqual({ practice: true, reasons: ["spanish_wording_not_lawyer_approved", "practice_mode_rule"] });
    expect(practiceCopy(complete)).toEqual({ practice: true, reasons: ["practice_mode_rule"] });
  });

  it("the reason clears only when a lawyer has approved every Spanish paper of the sale", () => {
    const approvedAll = DOCUMENT_WORDING_MANIFEST.map((r) => (r.language === "es" ? { ...r, approvedOn: "2027-01-01" } : r));
    expect(spanishWordingApproved(approvedAll)).toBe(true);
    const oneMissing = approvedAll.map((r) => (r.language === "es" && r.kind === "receipt" ? { ...r, approvedOn: null } : r));
    expect(spanishWordingApproved(oneMissing)).toBe(false);
    expect(practiceCopy({ ...complete, salesLanguage: "es", manifest: approvedAll })).toEqual({ practice: true, reasons: ["practice_mode_rule"] });
  });

  it("a Spanish sale prints in Spanish, an English sale in English, never the other", () => {
    const es = paperLanguageFor("agreement", "es");
    expect(es.ok && es.language).toBe("es");
    const en = paperLanguageFor("agreement", "en");
    expect(en.ok && en.language).toBe("en");
    expect(es.ok && es.wording.source).toContain("/es/");
  });

  it("a kind with no Spanish version is refused with a code and never falls back to English", () => {
    // work_order is switched on in English; the check goes through the same function with a kind that has no es row if one exists.
    const kinds = [...new Set(DOCUMENT_WORDING_MANIFEST.map((r) => r.kind))];
    const noEs = kinds.find((k) => !DOCUMENT_WORDING_MANIFEST.some((r) => r.kind === k && r.language === "es"));
    if (noEs === undefined) {
      // Every drafted kind has a Spanish version (A32c): the refusal is then reachable only through the language rule itself.
      expect(kinds.every((k) => paperLanguageFor(k, "es").ok)).toBe(true);
      return;
    }
    const r = paperLanguageFor(noEs, "es");
    expect(r).toMatchObject({ ok: false, code: "no_wording_version", language: "es" });
  });
});

describe("dated line: 1.4e, an unknown storm or insurance answer is yes", () => {
  it("door-to-door is always required", () => {
    expect(noticesRequired({ storm: false, insurance: false })).toEqual({ kinds: ["door_to_door_notice"], stormBecause: null });
  });
  it("storm is required when storm is yes, insurance is yes, or either answer is unknown", () => {
    expect(noticesRequired({ storm: true, insurance: false }).kinds).toEqual(["door_to_door_notice", "storm_notice"]);
    expect(noticesRequired({ storm: false, insurance: true })).toEqual({ kinds: ["door_to_door_notice", "storm_notice"], stormBecause: "insurance" });
    expect(noticesRequired({ storm: null, insurance: false })).toEqual({ kinds: ["door_to_door_notice", "storm_notice"], stormBecause: "unknown" });
    expect(noticesRequired({ storm: false, insurance: null }).stormBecause).toBe("unknown");
    expect(noticesRequired({ storm: null, insurance: null }).kinds).toContain("storm_notice");
  });
});

describe("dated line: 1.4e (question 57), an unreadable postmark is on time", () => {
  const end = known(ms("2027-06-03T05:00:00Z"));
  const late = ms("2027-06-10T05:00:00Z");
  it("a mailed notice with an unreadable postmark is on time even when sent after the window", () => {
    expect(cancellationTimeliness({ method: "mail", postmark: "unreadable", sentAtMs: late, windowEndMs: end })).toEqual({ known: true, onTime: true, because: "postmark_unreadable" });
    expect(cancellationTimeliness({ method: "mail", postmark: "unreadable", sentAtMs: null, windowEndMs: unknown("gap") })).toMatchObject({ onTime: true });
  });
  it("a readable postmark, or another method, is judged by its time", () => {
    expect(cancellationTimeliness({ method: "mail", postmark: "readable", sentAtMs: late, windowEndMs: end })).toMatchObject({ onTime: false });
    expect(cancellationTimeliness({ method: "email", postmark: "unreadable", sentAtMs: late, windowEndMs: end })).toMatchObject({ onTime: false });
    expect(cancellationTimeliness({ method: "mail", sentAtMs: ms("2027-06-03T05:00:00Z"), windowEndMs: end })).toMatchObject({ onTime: true, because: "sent_by_window_end" });
  });
  it("an unknown window or an unstated time stays unknown", () => {
    expect(cancellationTimeliness({ method: "hand_delivery", sentAtMs: late, windowEndMs: unknown("gap") })).toEqual(unknown("gap"));
    expect(cancellationTimeliness({ method: "hand_delivery", sentAtMs: null, windowEndMs: end }).known).toBe(false);
  });
});

describe("dated line: canvas decision C2, the refund lines", () => {
  it("the refund day is the tenth business day after receipt, provisional, and equals refundDueDay", () => {
    const line = refundLine({ receivedDay: "2027-05-31", pack: RULES_PACK });
    expect(line).toEqual({ day: known("2027-06-11"), provisional: true });
    expect(line.day).toEqual(refundDueDay("2027-05-31", RULES_PACK));
    expect("stormTarget" in line).toBe(false);
  });
  it("a storm job adds the SDCL 37-24-51 target, which reads not set: constants.md holds no line for its period, so no date is ever computed", () => {
    const line = refundLine({ receivedDay: "2027-05-31", pack: RULES_PACK, storm: true });
    expect(line).toEqual({ day: known("2027-06-11"), provisional: true, stormTarget: unknown(STORM_REFUND_UNSET) });
    expect(STORM_REFUND_UNSET).toMatch(/^not set/);
  });
  it("an unset refund day stays unknown, and so does the storm target; a job that is not a storm job has no target line", () => {
    const line = refundLine({ receivedDay: "2030-01-04", pack: RULES_PACK, storm: true });
    expect(line.day.known).toBe(false);
    expect(line.provisional).toBe(true);
    expect(line.stormTarget?.known).toBe(false);
    expect("stormTarget" in refundLine({ receivedDay: "2030-01-04", pack: RULES_PACK })).toBe(false);
    expect("stormTarget" in refundLine({ receivedDay: "2030-01-04", pack: RULES_PACK, storm: false })).toBe(false);
  });
});

describe("dated line: question 53, the override is offered only after both windows end", () => {
  const doorToDoor = ms("2027-06-03T05:00:00Z");
  const storm = ms("2027-05-31T22:00:00Z");
  const windows = [known(storm), known(doorToDoor)];
  const base: HoldInput = {
    agreement: "executed",
    windowEndsMs: windows,
    releaseAtMs: holdReleaseAtMs(windows, RULES_PACK),
    oralNoticeBeforeExecution: true,
    everySignerAcknowledged: true,
    released: null,
    nowMs: ms("2027-06-03T05:00:00Z"),
  };
  const canOverride = (i: HoldInput) => {
    const s = holdState(i);
    return s.status === "held" ? s.canOverride : false;
  };

  it("is offered once both have ended", () => {
    expect(canOverride(base)).toBe(true);
  });
  it("is not offered while the storm window is open, though the door-to-door window ended", () => {
    const open = [known(ms("2027-06-05T00:00:00Z")), known(doorToDoor)];
    expect(canOverride({ ...base, windowEndsMs: open, releaseAtMs: holdReleaseAtMs(open, RULES_PACK) })).toBe(false);
  });
  it("is not offered while the door-to-door window is open, though the storm window ended", () => {
    expect(canOverride({ ...base, nowMs: ms("2027-06-02T00:00:00Z") })).toBe(false);
  });
  it("is not offered when only one window is supplied", () => {
    const one = [known(storm)];
    expect(canOverride({ ...base, windowEndsMs: one, releaseAtMs: holdReleaseAtMs(one, RULES_PACK) })).toBe(false);
  });
  it("a job known not to be a storm job needs only the door-to-door window ended; an unknown storm answer keeps both", () => {
    const one = [known(doorToDoor)];
    const alone = { ...base, windowEndsMs: one, releaseAtMs: holdReleaseAtMs(one, RULES_PACK) };
    expect(canOverride({ ...alone, storm: false })).toBe(true);
    expect(canOverride({ ...alone, storm: null })).toBe(false);
    expect(canOverride(alone)).toBe(false);
    expect(canOverride({ ...alone, storm: true })).toBe(false);
    // the one window still has to have ended
    expect(canOverride({ ...alone, storm: false, nowMs: ms("2027-06-02T00:00:00Z") })).toBe(false);
  });
  it("CLK-7 is untouched: the release is the later end plus the mail grace, unknown while CLK-6 is unset", () => {
    expect(holdReleaseAtMs(windows, RULES_PACK)).toEqual(unknown("mail grace is not set (CLK-6)"));
  });
});
