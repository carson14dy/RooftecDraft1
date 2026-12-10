// A34a (question 57, through question 43): a payment reminder is a draft for the Owner or an Admin to review. Its cadence (days after the
// due point, the cap of three, the send hours) has no line in docs/spec/constants.md, so the engine passes no cadence and the next
// reminder day is unknown ("not set") until Carson signs one. Pure: no clock, no I/O. Unknown is never a day (invariant 6).
import { type IsoDay, addDays } from "./clocks";
import { type Maybe, known, unknown } from "./unknown";

export const NO_REMINDER_CADENCE = "payment reminder days not set: the cadence has no signed constant";
export const REMINDERS_AT_CAP = "every payment reminder has been drafted";
export const NO_REMINDER_DUE_DAY = "no due day recorded";

/** The signed cadence: whole days after the due day for each reminder in turn, and the most reminders. */
export interface ReminderCadence {
  readonly afterDays: readonly bigint[];
  readonly cap: number;
}

export function nextReminderDay(input: { dueOn: IsoDay | null; remindersSent: number; cadence: ReminderCadence | null }): Maybe<IsoDay> {
  const { dueOn, remindersSent, cadence } = input;
  if (cadence === null) return unknown(NO_REMINDER_CADENCE);
  if (dueOn === null) return unknown(NO_REMINDER_DUE_DAY);
  const after = cadence.afterDays[remindersSent];
  if (remindersSent >= cadence.cap || after === undefined) return unknown(REMINDERS_AT_CAP);
  return known(addDays(dueOn, after));
}
