// K8, the send sheet, the hand-off and the delivery rows (A6): a document or a reply goes to a customer only on a
// channel the customer agreed to, with the electronic-records consent for that path, before the link's last day; a
// document is sent once per opening of the sheet; a hand-off through the person's own phone or mail program is
// recorded in two steps (handed, then sent or failed), and never sent twice. Ported from the shell template's kit (the
// K8 part of kitVals: kitS31, kitS30 and kitDelRows; kitMask, kitErBy) as behaviour only. Who may send which document,
// the contacts and the records are data (A31 to A34, A20c); the rules that need none are here.

/** A contact on a job, as the sheet reads it: masked numbers, consent per channel ("yes", "no", "unknown"). */
export interface Contact {
  name: string;
  phone: string | null;
  email: string | null;
  consent: { call?: string; text?: string; email?: string };
  /** The electronic-records consent: the path it was agreed on ("agreed Nov 12 by email"), or false. */
  erecords: string | false;
}

export type Way = "email" | "text";

/** Electronic records hold only for the path the record names; anything else fails closed. */
export function erecordsBy(c: Pick<Contact, "erecords">, w: Way): boolean {
  return typeof c.erecords === "string" && c.erecords.indexOf("by " + w) >= 0;
}

/** Whether a send by `w` may go to this contact: an address on file, consent "yes" (unknown consent stops it), e-records. */
export function reaches(c: Contact, w: Way): boolean {
  return !!(w === "email" ? c.email : c.phone) && c.consent[w] === "yes" && erecordsBy(c, w);
}

/** Why a send by `w` cannot go to anyone on the job, or "" when someone can be reached. */
export function whyNot(cts: Contact[], w: Way): string {
  if (cts.some((c) => reaches(c, w))) return "";
  const c0 = cts[0] ?? { name: "the customer" };
  const word = w === "email" ? "email" : "phone";
  if (!cts.some((x) => (w === "email" ? x.email : x.phone))) return "No " + word + " on file for " + c0.name + ".";
  if (!cts.some((x) => x.consent[w] === "yes")) return "No consent to " + w + " on file for " + c0.name + ".";
  return "No consent to electronic records by " + w + " on file for " + c0.name + ".";
}

/** A phone or an email as the sheet shows it: the last four digits, or the first letter and the domain. */
export function mask(v: string | null | undefined, kind: "phone" | "email"): string {
  if (!v || typeof v !== "string") return kind === "email" ? "no email on file" : "no phone on file";
  if (kind === "email") {
    const at = v.indexOf("@");
    return at > 0 ? v[0] + "•••" + v.slice(at) : v;
  }
  return v.replace(/\d{3}-(\d{4})$/, "•••-$1");
}

/** A date the link's last day may be: "Nov 30", "Nov 30, 2026" or "Mon Nov 30". */
export function isDateLike(v: string): boolean {
  return /^(?:[A-Za-z]{3}\s+)?[A-Za-z]{3,9}\.?\s+\d{1,2}(,?\s+\d{4})?$/.test(v);
}

/** The pre-send check on the link's last day: a stop until it is entered as a date. */
export function untilCheck(until: string | undefined): { ok: boolean; t: string } {
  const u = String(until || "").trim();
  if (!u) return { ok: false, t: "Enter the link’s last day." };
  return isDateLike(u) ? { ok: true, t: "The link works until the end of " + u } : { ok: false, t: "Enter a date like Nov 30, 2026." };
}

/**
 * Whether a press of a send button goes: not when the sheet is shut for this person, offline, without the app's mail
 * for an app send, or once this opening of the sheet has sent (`sent`): a second press does nothing.
 */
export function maySend(o: { shut: string; offline: boolean; app: boolean; noMail: boolean; sent: boolean }): boolean {
  return !o.shut && !o.offline && !(o.app && o.noMail) && !o.sent;
}

/** A delivery row's status pill class, as the kit's style names it. */
export function pillClass(status: string): string {
  return "kit-pill is-" + status.toLowerCase().replace(/\s+/g, "-");
}

/**
 * What a delivery row offers (the General contractor reads rows only): step 1 (prepare the text once) while queued or a
 * draft, step 2 (sent now, sent earlier, failed) once handed, Queue it again after a failure, Withdraw the link for the
 * Owner on a sent link, and the own-mail path for a document that was not delivered.
 */
export function rowSteps(r: { status: string; link?: boolean; doc?: string | null }, o: { gc: boolean; owner: boolean }) {
  return {
    step1: !o.gc && (r.status === "Queued" || r.status === "Draft"),
    step2: !o.gc && r.status === "Handed",
    failed: !o.gc && r.status === "Failed",
    canWithdraw: /^(Sent|Delivered|Handed over)$/.test(r.status) && !!r.link && o.owner,
    notDelivered: o.owner && r.status === "Not delivered" && !!r.doc,
  };
}

/** The hand-off's consent line: paper needs none; a text or an email needs that channel's consent "yes". */
export function handConsent(c: Pick<Contact, "consent">, channel: string): { ok: boolean; t: string } {
  const w = channel === "Text from my phone" ? "text" : channel === "Email from my mailbox" ? "email" : "";
  if (!w) return { ok: true, t: "Paper in person needs no consent" };
  return c.consent[w as Way] === "yes" ? { ok: true, t: "Consent to " + w + " on file" } : { ok: false, t: "No consent to " + w + " on file. Choose another channel." };
}

/** A bare clock time ("10:14 am", "4 pm", "16:30"), the only recorded time that is given the day in front of it. */
export function isClockTime(v: string): boolean {
  return /^\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?$|^\d{1,2}:\d{2}$/i.test(String(v).trim());
}

/**
 * The record line of one delivery row. A note that already names the path, the sender and the time (the send sheet's
 * "Sent by email by Gabe, Nov 14, 10:42 am") stays as written; a row sent through the row steps gets them from its
 * channel, who sent it (`by`, a first name) and when (`at`): "Handed over by email by Carson, Nov 14, 10:14 am". The day
 * (`today`, "Nov 14") goes in front of a bare clock time only: a time typed with its day ("Fri 4:30 pm", "11/12 4:30
 * pm") stays as typed. Without a sender or a time, the note as written.
 */
export function recordLine(r: { note?: string | null; channel?: string; at?: string | null }, by: string | null, today: string): string {
  const n = String(r.note || "");
  if (/^(Sent|Handed over) (by|in) /.test(n) || !by || !r.at) return n;
  const at = String(r.at);
  const path = /^Text/.test(r.channel || "") ? " by text" : /^Paper/.test(r.channel || "") ? " in person" : " by email";
  return (r.channel === "Email from the app" ? "Sent" : "Handed over") + path + " by " + by + ", " + (isClockTime(at) ? today + ", " : "") + at;
}
