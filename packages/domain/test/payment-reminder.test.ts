import { describe, expect, it } from "vitest";

import type { IsoDay } from "../src/clocks";
import { NO_REMINDER_CADENCE, nextReminderDay } from "../src/payment-reminder";
import { known, unknown } from "../src/unknown";

// A34a (question 57, through question 43): a payment reminder is a draft for the Owner or an Admin. The cadence (7, 21 and 45 days, three
// at most, the send hours) has no line in docs/spec/constants.md, so until Carson signs one the next reminder day is "not set", never a day.
const due = "2026-12-01" as IsoDay;

describe("nextReminderDay (A34a)", () => {
  it("is unknown, naming the missing cadence, while no cadence is signed", () => {
    expect(nextReminderDay({ dueOn: due, remindersSent: 0, cadence: null })).toEqual(unknown(NO_REMINDER_CADENCE));
    expect(NO_REMINDER_CADENCE).toMatch(/not set/);
  });
  it("is unknown without a due day, and a due day alone never makes a day", () => {
    expect(nextReminderDay({ dueOn: null, remindersSent: 0, cadence: null }).known).toBe(false);
    expect(nextReminderDay({ dueOn: null, remindersSent: 0, cadence: { afterDays: [7n, 21n, 45n], cap: 3 } }).known).toBe(false);
  });
  it("counts from the due day once a cadence is given, and stops at the cap", () => {
    const cadence = { afterDays: [7n, 21n, 45n], cap: 3 };
    expect(nextReminderDay({ dueOn: due, remindersSent: 0, cadence })).toEqual(known("2026-12-08"));
    expect(nextReminderDay({ dueOn: due, remindersSent: 1, cadence })).toEqual(known("2026-12-22"));
    expect(nextReminderDay({ dueOn: due, remindersSent: 2, cadence })).toEqual(known("2027-01-15"));
    expect(nextReminderDay({ dueOn: due, remindersSent: 3, cadence }).known).toBe(false);
  });
});
