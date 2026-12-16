// What the Closeout page's sheets send (A37 screen). Each sheet's Save is one request on one idempotency key (invariant 4): the page makes a new key when a sheet opens and
// when a field changes, so a second press of Save on the same text replays the first answer and a changed text is a new intent. The server's answer is the page's: its refusal
// sentence shows under the sheet, and a refusal that says the record moved asks for a new read. The page adds nothing the server did not send, and sends the day only where the
// route asks for one (physical completion's day is today in the company's zone, which the sheet lists).
import { acknowledgeRequired, type WarningView, withAcknowledged } from "../../../lib/acknowledge";
import { api, ApiError, noAnswer } from "../../../lib/api";
import type { CloseoutBody, ContactRead, StormRead } from "./data";
import type { UiState } from "./ui";
import { t, tp } from "./words";

export type Outcome = { done: true; notice: string } | { done: false; err?: Record<string, string>; msg?: string; reload?: boolean; warnings?: WarningView[] };

export interface SaveEnv {
  jobId: string;
  ui: UiState;
  /** The closeout read the sheet was opened on. */
  c: CloseoutBody;
  /** Today's day in the company's zone (YYYY-MM-DD). */
  today: string;
  key: string;
  contact: ContactRead | null | "skipped";
  /** The follow-up's day label function (the page's day text), for the close notice. */
  dayText: (d: string) => string;
}

const at = (jobId: string, tail: string) => `/api/projects/${encodeURIComponent(jobId)}${tail}`;
/** A refusal that says what was read is no longer what the record holds: the page reads again. */
const MOVED = new Set(["warranty_moved", "document_moved", "completion_moved", "already_recorded", "stale_revision"]);

function failed(e: unknown): Outcome {
  // A 409 acknowledge_required is not a refusal: the page shows the warnings with an Acknowledge and sends the same request again.
  const warnings = acknowledgeRequired(e);
  if (warnings) return { done: false, warnings };
  if (e instanceof ApiError) return { done: false, msg: e.message, reload: MOVED.has(e.code) || e.status === 409 };
  if (noAnswer(e)) return { done: false, msg: t("There was no answer from the server. Nothing was saved.") };
  // Anything else is unexpected: it still ends the press (the page's busy flag clears) and says the generic sentence, so no press can leave the page busy for good.
  return { done: false, msg: t("That could not be saved. Try again.") };
}

/** The body, with the fingerprints the person acknowledged when there are any (a request without a warning is sent exactly as before). */
const ackBody = <T extends Record<string, unknown>>(b: T, ack: readonly string[]) => (ack.length ? withAcknowledged(b, ack) : b);

const clean = (s: string | undefined): string => String(s ?? "").trim();

/** Who may have been at the walkthrough: the key the sheet keeps and the words it shows. */
export const WALK_WHO = (): Array<[string, string]> => [["customer", t("Customer")], ["office", t("Office staff")], ["crew", t("General contractor")]];

/** The text of a walkthrough as the checklist row keeps it (the route keeps a note of up to 500 characters). */
export function walkNote(who: string[], when: string, said: string): string {
  const names = Object.fromEntries(WALK_WHO());
  const there = who.map((k) => names[k] ?? k).join(", ");
  return [tp("There at the walkthrough: {1}", there), when, said ? `“${said}”` : ""].filter(Boolean).join(" · ").slice(0, 500);
}

/** The warranty record the Product, Color or Registration sheet writes: the head's own facts carried over, so a save changes only its own field. */
export function warrantyBody(c: CloseoutBody, what: "product" | "colour" | "num", value: string, key: string): Record<string, unknown> {
  const w = c.warranty;
  const body: Record<string, unknown> = { idempotencyKey: key, supersedesId: w?.id ?? null };
  const put = (k: string, v: string | null | undefined) => {
    if (v !== null && v !== undefined && v !== "") body[k] = v;
  };
  put("product", what === "product" ? value : w?.product);
  put("color", what === "colour" ? value : w?.color);
  put("manufacturerRegistrationNumber", what === "num" ? value : w?.registrationNumber);
  // The warranty's start day is the day the work was finished, as the physical record holds it.
  put("startsOn", w?.startsOn ?? c.records.physical?.completedOn);
  put("shiftCodeDocumentId", w?.shiftCodeDocumentId);
  put("receiptDocumentId", w?.receiptDocumentId);
  put("registrationDocumentId", w?.registrationDocumentId);
  return body;
}

export async function runSave(env: SaveEnv): Promise<Outcome> {
  const { ui, c, key, jobId } = env;
  const F = ui.f;
  try {
    switch (ui.sheet) {
      case "md": {
        const note = clean(F.note);
        if (!note) return { done: false, err: { note: t("Write the note.") } };
        await api("POST", at(jobId, "/closeout-checks"), { idempotencyKey: key, lineKey: ui.line, done: true, note });
        return { done: true, notice: tp("{1} marked done", ui.lineName) };
      }
      case "walk": {
        const who = clean(F.who).split(",").filter(Boolean);
        const when = clean(F.when);
        const err: Record<string, string> = {};
        if (!who.length) err.who = t("Choose who was there.");
        if (!/\d/.test(when)) err.when = t("Enter when, like Sat Nov 14, 3:00 pm.");
        if (Object.keys(err).length) return { done: false, err };
        await api("POST", at(jobId, "/closeout-checks"), { idempotencyKey: key, lineKey: "customer_walkthrough", done: true, note: walkNote(who, when, clean(F.said)) });
        return { done: true, notice: t("Walkthrough recorded. The checklist line is done.") };
      }
      case "rec": {
        const kind = ui.which;
        await api("POST", at(jobId, "/completion"), ackBody({ idempotencyKey: key, kind, ...(kind === "physical" ? { completedOn: env.today } : {}) }, ui.ack));
        return { done: true, notice: kind === "paperwork" ? t("Paperwork complete. Paid status is tracked separately.") : t("Physical work complete. Paid status is tracked separately.") };
      }
      case "doc": {
        const kind = ui.doc === "warranty" ? "warranty" : "completion_certificate";
        const head = c.documents.find((d) => d.kind === kind);
        await api("POST", at(jobId, "/closeout-documents"), { idempotencyKey: key, kind, ...(ui.rep && head ? { supersedesId: head.id } : {}) });
        return { done: true, notice: kind === "warranty" ? t("Warranty stored") : t("Completion certificate stored") };
      }
      case "reg": {
        const value = clean(F.num);
        if (!value) return { done: false, err: { num: ui.regWhat === "num" ? t("Enter the registration number.") : ui.regWhat === "product" ? t("Enter the product.") : t("Enter the color.") } };
        await api("POST", at(jobId, "/warranty-records"), warrantyBody(c, ui.regWhat, value, key));
        return { done: true, notice: ui.regWhat === "num" ? t("Registration number saved") : ui.regWhat === "product" ? t("Product saved") : t("Color saved") };
      }
      case "rev": {
        const text = clean(F.text);
        if (!text) return { done: false, err: { text: t("Write the request first.") } };
        if (/\$/.test(text)) return { done: false, err: { text: t("Take the amount out. A review request carries no money.") } };
        const pointId = env.contact && env.contact !== "skipped" ? env.contact.pointId : null;
        if (!pointId) return { done: false, msg: t("The customer's phone number could not be read, so the request cannot be handed over.") };
        const out = await api<{ reviewRequest: { handedToName: string | null } }>("POST", at(jobId, "/review-request"), { body: text, contactPointId: pointId });
        const to = out.reviewRequest.handedToName;
        return { done: true, notice: to ? tp("Review request handed over to {1}. They send it from their own phone, then log the result.", to) : t("Review request handed over. It is sent from a person's own phone, then the result is logged.") };
      }
      case "close": {
        const out = await api<{ followUp?: { assignee: { name: string | null }; due: string } | null; followUpReason?: string }>("POST", at(jobId, "/completion"), ackBody({ idempotencyKey: key, kind: "closed" }, ui.ack));
        const f = out.followUp;
        return { done: true, notice: f ? tp("Job closed and moved to Paid. Follow-up task for {1} on {2}.", f.assignee.name ?? t("unknown"), env.dayText(f.due)) : t("Job closed and moved to Paid. No follow-up task was written.") };
      }
      case "punch": {
        const what = clean(F.what);
        const where = clean(F.where);
        const err: Record<string, string> = {};
        if (!what) err.what = t("Say what needs doing.");
        if (!where) err.where = t("Say where it is.");
        if (Object.keys(err).length) return { done: false, err };
        await api("POST", at(jobId, "/punch-items"), { idempotencyKey: key, text: `${what}, ${where}`.slice(0, 500), status: "open" });
        return { done: true, notice: tp("Punch item added: {1}", `${what}, ${where}`) };
      }
      case "fix": {
        const item = c.punch.find((p) => p.id === ui.punchId);
        if (!item || item.status !== "open") return { done: false, msg: t("This punch item changed since the page was read."), reload: true };
        const note = clean(F.note);
        await api("POST", at(jobId, "/punch-items"), { idempotencyKey: key, text: (note ? `${item.text} · ${note}` : item.text).slice(0, 500), status: "done", supersedesId: item.id });
        return { done: true, notice: tp("Resolved: {1}", item.text) };
      }
      case "cb": {
        const what = clean(F.what);
        const date = clean(F.date);
        const err: Record<string, string> = {};
        if (!what) err.what = t("Say what the customer reported.");
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) err.date = t("Enter the day like 2026-12-01, or leave it empty for today.");
        if (Object.keys(err).length) return { done: false, err };
        await api("POST", at(jobId, "/callbacks"), ackBody({ idempotencyKey: key, nextAction: what.slice(0, 500), ...(date ? { nextActionDue: date } : {}) }, ui.ack));
        return { done: true, notice: t("Callback opened, linked to this job.") };
      }
      default:
        return { done: false };
    }
  } catch (e) {
    return failed(e);
  }
}

/** The storm-watch switch: start a watch on the job's property (POST /api/maps/watched) or stop the one running (POST /api/maps/watched/:id/stop). The page reads the watch again after. */
export async function runWatch(storm: StormRead, start: boolean): Promise<Outcome> {
  try {
    if (start) {
      await api("POST", "/api/maps/watched", { propertyId: storm.propertyId });
      return { done: true, notice: t("Storm watch started for this address.") };
    }
    if (!storm.id) return { done: false, msg: t("This address is not watched."), reload: true };
    await api("POST", `/api/maps/watched/${encodeURIComponent(storm.id)}/stop`, {});
    return { done: true, notice: t("Storm watch stopped for this address.") };
  } catch (e) {
    return failed(e);
  }
}

export interface StormPress {
  storm: StormRead;
  /** True to start the watch, false to stop the running one. */
  start: boolean;
  online: boolean;
  /** The page's one-press-at-a-time flag: a press while one is running sends nothing. */
  busy: { current: boolean };
  say: (text: string) => void;
  reload: () => void;
}

/**
 * One press of the storm-watch switch. Offline it sends nothing and says so (every sheet's Save is off offline too); while an earlier press is still running it sends nothing
 * (two quick presses would send two stops, and the second answer, "not watching", would replace the first one's); otherwise it saves, says the answer, and reads again.
 */
export async function pressStorm(p: StormPress): Promise<void> {
  if (p.busy.current) return;
  if (!p.online) {
    p.say(tp("{1} needs a connection. Nothing was saved.", t("Changing the storm watch")));
    return;
  }
  p.busy.current = true;
  try {
    const o = await runWatch(p.storm, p.start);
    p.say(o.done ? o.notice : (o.msg ?? ""));
    if (o.done || o.reload) p.reload();
  } finally {
    p.busy.current = false;
  }
}
