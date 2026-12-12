import type { DeliveryChannel } from "./delivery";

// A34: the one place that builds the sms: and mailto: addresses a hand-over opens (the sender's own text or email app), and the
// words on the button that opens one. Pure: the server builds the link at the handoff; a screen only names the app.

/**
 * Whether a recipient is safe to put into a hand-over link as it stands. An email address is a local part of letters, digits and
 * . _ + - ' (an apostrophe, as in o'brien@example.com, is safe in a mailto recipient), then one @, then an ASCII domain of letters,
 * digits, hyphens and dots (an internationalised, non-ASCII domain is refused). A phone number is digits with an optional leading +.
 * Anything else (a ? & , ; # % space, a control character or a line break) could add a recipient, a header or a body to the sender's
 * mail or text app, so it is refused, never encoded.
 */
export function isSafeHandoffRecipient(channel: DeliveryChannel, recipient: string): boolean {
  const r = recipient.trim();
  if (channel === "sms_carson_phone") return /^\+?[0-9]{7,15}$/.test(r);
  if (channel === "email_carson_mailbox") return /^[A-Za-z0-9._+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(r);
  return false;
}

/**
 * The link a hand-over opens: sms: with the message as its body, or mailto: with a subject and the message as its body. Null for a
 * hand-over in person and for a recipient that is not safe to put in a link (isSafeHandoffRecipient): the caller refuses the
 * hand-over or shows no control, never a broken link. Nothing is sent by this: the sender's own app opens with the message ready.
 */
export function handoffUri(i: { readonly channel: DeliveryChannel; readonly recipient: string; readonly subject?: string; readonly message: string }): string | null {
  if (!isSafeHandoffRecipient(i.channel, i.recipient)) return null;
  const to = i.recipient.trim();
  if (i.channel === "sms_carson_phone") return `sms:${to}?body=${encodeURIComponent(i.message)}`;
  return `mailto:${to}?subject=${encodeURIComponent(i.subject ?? "")}&body=${encodeURIComponent(i.message)}`;
}

/** The words on the button that opens a hand-over link. */
export const handoffLabel = (uri: string): "Open in Messages" | "Open in Mail" => (uri.startsWith("sms:") ? "Open in Messages" : "Open in Mail");
