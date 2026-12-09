// A45: do-not-contact and the hand-over window, as pure rules. Nothing here reads a clock or a database.
//
// Suppression (CG5, docs/spec/c-asphalt.md "Pre-send recheck") is decided over the signals the app already keeps: the per-channel
// consent on a contact point and the opt_out encounter outcome. There is no store of its own. Today's hand-over check
// (deliveryRecheck) reads the same two signals; this is the one place that decides what they mean.

/** The ways a customer is reached: a call, a text, an email, or in person (a paper copy handed over; no consent applies, an opt-out does). */
export type ContactChannel = "call" | "text" | "email" | "in_person";
export const CONTACT_CHANNELS: readonly ContactChannel[] = ["call", "text", "email", "in_person"];

/** The consent a customer's contact points record, by channel. true: some point consents; false: none does; null: no point recorded (unknown). */
export interface ConsentSignals {
  readonly call: boolean | null;
  readonly text: boolean | null;
  readonly email: boolean | null;
}

/** The channels a customer has stopped (migration 072: the stop is its own record and never edits consent). In person has no stop of its own. */
export interface StopSignals {
  readonly call: boolean;
  readonly text: boolean;
  readonly email: boolean;
}

export interface SuppressionSignals {
  /** An opt_out encounter outcome is recorded (it is append-only: nothing in the app clears it). */
  readonly optedOut: boolean;
  readonly consent: ConsentSignals;
  /** The customer's recorded stop, by channel (a stop on any member of a merge stops the customer). */
  readonly stopped: StopSignals;
}

export type SuppressionReason = "opted_out" | "stopped" | "no_channel_consent";

/**
 * Why a hand-over by this channel is suppressed, or null when it is not. An opt-out stops every channel, in person included.
 * A stop and consent apply to the three electronic and telephone channels. A stop wins over a consent that is recorded (the customer
 * withdrew it) and is reported before a missing consent; unknown consent is not consent (unknown is not zero, but it is not yes).
 */
export function suppressionReason(signals: SuppressionSignals, channel: ContactChannel): SuppressionReason | null {
  if (signals.optedOut) return "opted_out";
  if (channel === "in_person") return null;
  if (signals.stopped[channel]) return "stopped";
  return signals.consent[channel] === true ? null : "no_channel_consent";
}

export const isSuppressed = (signals: SuppressionSignals, channel: ContactChannel): boolean => suppressionReason(signals, channel) !== null;

/** The hand-over window (question 57, 2026-11-17): calls and texts only between 8 a.m. and 9 p.m. in the company's local time. */
export const HANDOVER_OPENS_AT = { hour: 8, minute: 0 } as const;
export const HANDOVER_CLOSES_AT = { hour: 21, minute: 0 } as const;

/** Whether a call or text may be handed over at this local time: 8:00 through 20:59 yes, 21:00 and 7:59 no. */
export function handoverWindow(local: { readonly hour: number; readonly minute: number }): boolean {
  if (!Number.isInteger(local.hour) || local.hour < 0 || local.hour > 23 || !Number.isInteger(local.minute) || local.minute < 0 || local.minute > 59) {
    throw new RangeError("A local time is an hour 0 to 23 and a minute 0 to 59");
  }
  const minutes = local.hour * 60 + local.minute;
  return minutes >= HANDOVER_OPENS_AT.hour * 60 && minutes < HANDOVER_CLOSES_AT.hour * 60;
}
