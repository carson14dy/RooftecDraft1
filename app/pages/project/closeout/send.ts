// "Send by email" and "Send by text" on a stored completion certificate or warranty (Closeout tab). Pure helpers: who the page offers, the sent line, and which hand-overs wait for the
// Owner's word. The requests are the Payments tab's own (app/pages/project/payments/save.ts runSend: queue on one idempotency key, approve, hand off); only the paper differs.
// The Owner or an Admin is the one who sends, so his own approval is recorded and no second person is waited on. Nothing is sent by the app: the hand-off returns a link
// (sms: or mailto:) that the person opens in their own app.
import type { DeliveryView } from "../payments/data";
import { type SendChannel, type SendRecipient, suppressWhy } from "../payments/save";
import type { SendRead } from "./data";
import { t, tp } from "./words";

/** The two papers the Closeout tab sends, by the kind the page keeps (`ui.doc`) and the purpose the delivery engine knows. */
export type SendKind = "certificate" | "warranty";
export const SEND_PURPOSE = { certificate: "completion_certificate", warranty: "warranty" } as const;

/**
 * The people the page offers for a channel: each owner or signer on the agreement with a phone (text) or an email address (email) the customer consented to and the
 * e-records consent on file for that channel. The server re-checks every fact at the hand-off, so this only decides who is offered. Nothing without an executed agreement.
 */
export function sendOffers(read: SendRead | null | "skipped" | undefined, channel: SendChannel): SendRecipient[] {
  if (!read || read === "skipped" || !read.executed) return [];
  const kind = channel === "text" ? "phone" : "email";
  return read.contacts.flatMap((c) => {
    const point = c.points.find((p) => p.kind === kind && p.consent);
    return point && (channel === "text" ? c.eRecords.sms : c.eRecords.email) ? [{ projectContactId: c.projectContactId, contactPointId: point.id, name: c.name }] : [];
  });
}

/** The Send buttons show when the agreement is executed and at least one channel has someone to offer. */
export const sendOn = (read: SendRead | null | "skipped" | undefined): boolean => sendOffers(read, "email").length + sendOffers(read, "text").length > 0;

/**
 * The line under a document row: the latest hand-over of this stored paper, in the hand-over's own state. Empty when there is none or the hand-overs were not read.
 * `dayOf` words a moment as a day; a moment the server did not send reads "unknown".
 */
export function sentLine(deliveries: readonly DeliveryView[] | null | "skipped" | undefined, docId: string, dayOf: (iso: string) => string): string {
  if (!Array.isArray(deliveries)) return "";
  const rows = deliveries.filter((d) => d.closeoutDocumentId === docId);
  const d = rows[rows.length - 1];
  if (!d) return "";
  const when = (iso: string | null | undefined): string => (iso && !Number.isNaN(Date.parse(iso)) ? dayOf(iso) : t("unknown"));
  const by = d.channelText;
  switch (d.status) {
    case "sent":
      return tp("Sent to {1} by {2} on {3}", d.contactName, by, when(d.sentAt ?? d.handed?.at));
    case "handed":
      return tp("Handed to {1} by {2} on {3}. Awaiting your confirmation", d.contactName, by, when(d.handed?.at));
    case "failed":
      return tp("Failed to send to {1}: {2}", d.contactName, d.failedReason ?? t("unknown"));
    case "suppressed":
      return tp("Not handed to {1}: {2}", d.contactName, d.suppressedReason ? suppressWhy(d.suppressedReason) : t("no reason recorded"));
    default:
      return tp("Not handed over yet to {1}", d.contactName);
  }
}

/** The hand-overs of a stored certificate or warranty that went to the person's own phone or mailbox and still wait for him to say sent or failed. */
export const awaitingOutcome = (deliveries: readonly DeliveryView[] | null | "skipped" | undefined): DeliveryView[] =>
  Array.isArray(deliveries) ? deliveries.filter((d) => !!d.closeoutDocumentId && d.channel !== "in_person" && d.status === "handed") : [];
