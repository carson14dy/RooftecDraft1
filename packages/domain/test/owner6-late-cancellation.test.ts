import { describe, expect, it } from "vitest";

import { type CancellationClassInput, classifyCancellationNotice, known, unknown } from "../src";

// owner6 rule 1: a notice is a late request only when it is proven late; anything unknown stays a cancellation.
const SD_END = 1_000_000n;
const FTC_END = 2_000_000n;
const AFTER = 3_000_000n;
const base: CancellationClassInput = {
  method: "email",
  sentAtMs: AFTER,
  sdEndMs: known(SD_END),
  ftcEndMs: known(FTC_END),
  stormNoticeRequired: false,
  noticeProperlyGiven: true,
};

describe("owner6: classifyCancellationNotice", () => {
  it("a notice of the right to cancel never properly given: the window never started, so it is a cancellation", () => {
    const never = { ...base, noticeProperlyGiven: false };
    expect(classifyCancellationNotice(never)).toEqual({ kind: "cancellation", why: "notice_not_properly_given" });
    expect(classifyCancellationNotice({ ...never, stormNoticeRequired: true, insurerDenial: "none_within_72_hours" }).kind).toBe("cancellation");
  });
  it("after both windows on a job with no storm notice is a late request", () => {
    expect(classifyCancellationNotice(base)).toEqual({ kind: "late_request", why: "sent_after_both_windows" });
  });
  it("sent inside either window (or exactly at its end) is a cancellation", () => {
    expect(classifyCancellationNotice({ ...base, sentAtMs: SD_END - 1n })).toEqual({ kind: "cancellation", why: "sent_within_window" });
    expect(classifyCancellationNotice({ ...base, sentAtMs: FTC_END })).toEqual({ kind: "cancellation", why: "sent_within_window" });
    expect(classifyCancellationNotice({ ...base, sentAtMs: SD_END + 1n })).toEqual({ kind: "cancellation", why: "sent_within_window" });
    expect(classifyCancellationNotice({ ...base, sentAtMs: FTC_END + 1n }).kind).toBe("late_request");
  });
  it("a mailed notice with an unreadable postmark is a cancellation, even when sent late", () => {
    expect(classifyCancellationNotice({ ...base, method: "mail", postmark: "unreadable" })).toEqual({ kind: "cancellation", why: "postmark_unreadable" });
    expect(classifyCancellationNotice({ ...base, method: "mail", postmark: "readable" }).kind).toBe("late_request");
    expect(classifyCancellationNotice({ ...base, method: "email", postmark: "unreadable" }).kind).toBe("late_request");
  });
  it("an unstated sent time is a cancellation", () => {
    expect(classifyCancellationNotice({ ...base, sentAtMs: null })).toEqual({ kind: "cancellation", why: "sent_time_not_stated" });
  });
  it("a missing clock row or an unknown window end is a cancellation", () => {
    expect(classifyCancellationNotice({ ...base, sdEndMs: null })).toEqual({ kind: "cancellation", why: "window_row_missing" });
    expect(classifyCancellationNotice({ ...base, ftcEndMs: null })).toEqual({ kind: "cancellation", why: "window_row_missing" });
    expect(classifyCancellationNotice({ ...base, ftcEndMs: unknown("holiday table gap") })).toEqual({ kind: "cancellation", why: "window_end_unknown" });
    expect(classifyCancellationNotice({ ...base, sdEndMs: unknown("gap") })).toEqual({ kind: "cancellation", why: "window_end_unknown" });
  });
  it("a storm or insurance job (or an unanswered one) is a cancellation without the Owner's statement", () => {
    expect(classifyCancellationNotice({ ...base, stormNoticeRequired: true })).toEqual({ kind: "cancellation", why: "storm_job_no_statement" });
    expect(classifyCancellationNotice({ ...base, stormNoticeRequired: true, insurerDenial: null })).toEqual({ kind: "cancellation", why: "storm_job_no_statement" });
  });
  it("a storm job with 'none within 72 hours' is a late request", () => {
    expect(classifyCancellationNotice({ ...base, stormNoticeRequired: true, insurerDenial: "none_within_72_hours" })).toEqual({
      kind: "late_request",
      why: "sent_after_both_windows_no_insurer_denial",
    });
  });
  it("an insurer denial within 72 hours is a cancellation, on any job", () => {
    expect(classifyCancellationNotice({ ...base, stormNoticeRequired: true, insurerDenial: "denied_within_72_hours" })).toEqual({ kind: "cancellation", why: "insurer_denial_given" });
    expect(classifyCancellationNotice({ ...base, insurerDenial: "denied_within_72_hours" })).toEqual({ kind: "cancellation", why: "insurer_denial_given" });
  });
  it("the statement never makes an in-window or unknown-window notice late", () => {
    const s = { insurerDenial: "none_within_72_hours" as const, stormNoticeRequired: true };
    expect(classifyCancellationNotice({ ...base, ...s, sentAtMs: SD_END - 1n }).kind).toBe("cancellation");
    expect(classifyCancellationNotice({ ...base, ...s, ftcEndMs: unknown("gap") }).kind).toBe("cancellation");
    expect(classifyCancellationNotice({ ...base, ...s, sdEndMs: null }).kind).toBe("cancellation");
  });
});
