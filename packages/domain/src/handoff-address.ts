import type { DeliveryChannel } from "./delivery";

// A34: the one place that builds the sms: and mailto: addresses a hand-over opens (the sender's own text or email app), and the
// words on the button that opens one. Pure: the server builds the link at the handoff; a screen only names the app.

/**
 * The link a hand-over opens: sms: with the message as its body, or mailto: with a subject and the message as its body. Null for a
 * hand-over in person. Nothing is sent by this: the sender's own app opens with the message ready.
 */
export function handoffUri(i: { readonly channel: DeliveryChannel; readonly recipient: string; readonly subject?: string; readonly message: string }): string | null {
  if (i.channel === "sms_carson_phone") return `sms:${i.recipient}?body=${encodeURIComponent(i.message)}`;
  if (i.channel === "email_carson_mailbox") return `mailto:${i.recipient}?subject=${encodeURIComponent(i.subject ?? "")}&body=${encodeURIComponent(i.message)}`;
  return null;
}

/** The words on the button that opens a hand-over link. */
export const handoffLabel = (uri: string): "Open in Messages" | "Open in Mail" => (uri.startsWith("sms:") ? "Open in Messages" : "Open in Mail");
