// What the Production page's sheets send (A36a-1 screen, ticket 2). Each sheet's Save is one request on one idempotency key (invariant 4): the page makes a new key when a sheet opens,
// when a field changes and after a refusal that says the record moved, so a second press on the same text replays the first answer and a changed text is a new intent. The server's answer
// is the page's: its refusal sentence shows under the sheet, and a 409 asks for a new read. The page adds nothing the server did not send. Every superseding schedule entry carries the head's
// own crew (an entry that dropped it would unassign the install crew), and every body names the head it was read on.
import { acknowledgeRequired, withAcknowledged, type WarningView } from "../../../lib/acknowledge";
import { api, ApiError, noAnswer } from "../../../lib/api";
import { parseDay } from "../materials/actions";
import type { EntryView, PageData, WorkOrderView } from "./data";
import { NO_UI, type UiState } from "./ui";
import { t, tp } from "./words";

export type Outcome = { done: true; notice: string } | { done: false; err?: Record<string, string>; msg?: string; reload?: boolean; close?: boolean; warnings?: WarningView[] };

export interface SaveEnv {
  jobId: string;
  ui: UiState;
  /** The reads the sheet was opened on. */
  data: PageData;
  /** Today's day in the company's zone (YYYY-MM-DD). */
  today: string;
  key: string;
  /** The role as the server holds it; the Owner or an Admin records a decision for the crew member, the General contractor for himself. */
  role: string;
  /** The signed-in person: the name a decision is typed under. */
  me: { userId: string; name: string } | null;
  /** Gates 3: the fingerprints of the warnings the person acknowledged on this sheet; they go with the same request (docs/spec/acknowledge.md). */
  ack?: readonly string[];
}

/** The body with the acknowledged fingerprints; with none it is the body unchanged. */
export const withAck = <T extends Record<string, unknown>>(body: T, env: Pick<SaveEnv, "ack">): T | (T & { acknowledge: string[] }) => (env.ack?.length ? withAcknowledged(body, env.ack) : body);

const at = (jobId: string, tail: string) => `/api/projects/${encodeURIComponent(jobId)}${tail}`;

export function failed(e: unknown): Outcome {
  // A warning is not a refusal: the page shows it with Acknowledge and sends the same request again. The key and the sheet stay as they are.
  const warnings = acknowledgeRequired(e);
  // `msg` is the first sentence, for a page that does not show the warnings itself; Production shows the warnings and hides it.
  if (warnings) return { done: false, warnings, msg: warnings.find((w) => !w.acknowledged)?.text ?? warnings[0]?.text };
  if (e instanceof ApiError) return { done: false, msg: e.message, reload: e.status === 409 };
  if (noAnswer(e)) return { done: false, msg: t("There was no answer from the server. Nothing was saved.") };
  // Anything else is unexpected: it still ends the press (the page's busy flag clears) and says the generic sentence, so no press can leave the page busy for good.
  return { done: false, msg: t("That could not be saved. Try again.") };
}

const clean = (s: string | undefined): string => String(s ?? "").trim();
const REASONS = ["weather", "crew", "materials", "customer"];
const addDays = (day: string, n: number): string => new Date(Date.parse(day + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
const span = (e: EntryView): number => Math.round((Date.parse(e.endsOn) - Date.parse(e.startsOn)) / 86_400_000);

/** The head of each kind, as the schedule read names it (a cancelled head is still the head). */
export function headEntry(d: PageData, kind: "install" | "delivery"): EntryView | null {
  if (typeof d.schedule === "string") return null;
  const id = d.schedule.heads[kind];
  return d.schedule.entries.find((e) => e.id === id) ?? null;
}
/** The work order that heads the job's chain. */
export function headWorkOrder(d: PageData): WorkOrderView | null {
  const wos = d.workOrders;
  if (typeof wos === "string") return null;
  return wos.workOrders.find((w) => w.id === wos.headId) ?? null;
}

/** A schedule write: the head it was read on, the dates, the status, the head's crew and, only where they apply, a note and a reason. */
function entryBody(key: string, kind: "install" | "delivery", head: EntryView | null, o: { startsOn: string; endsOn: string; status: "tentative" | "confirmed"; note?: string; reason?: string }): Record<string, unknown> {
  const b: Record<string, unknown> = { idempotencyKey: key, kind, expectedHeadEntryId: head?.id ?? null, startsOn: o.startsOn, endsOn: o.endsOn, status: o.status };
  if (head?.crewMemberId) b.crewMemberId = head.crewMemberId;
  if (o.note) b.confirmationNote = o.note;
  if (o.reason) b.rescheduleReason = o.reason;
  return b;
}

const NO_READ = (msg: string): Outcome => ({ done: false, msg, reload: true });

export async function runSave(env: SaveEnv): Promise<Outcome> {
  const { ui, data, key, jobId } = env;
  const F = ui.f;
  try {
    switch (ui.sheet) {
      case "sign": {
        if (!ui.sha) return NO_READ(t("Readiness was not read, so nothing was saved."));
        await api("POST", at(jobId, "/readiness-signoffs"), withAck({ idempotencyKey: key, expectedFactsSha256: ui.sha }, env));
        return { done: true, notice: t("Readiness signed off.") };
      }
      case "ent": {
        if (ui.mode === "confirm") {
          const head = headEntry(data, "install");
          if (!head || head.id !== ui.entId) return { done: false, msg: t("This entry changed since the page was read."), reload: true };
          const note = clean(F.note);
          if (!note) return { done: false, err: { note: t("Say how you know the customer agreed.") } };
          await api("POST", at(jobId, "/schedule-entries"), withAck(entryBody(key, head.kind, head, { startsOn: head.startsOn, endsOn: head.endsOn, status: "confirmed", note }), env));
          return { done: true, notice: t("Install date confirmed with the customer.") };
        }
        const kind = F.kind === "install" || F.kind === "delivery" ? F.kind : null;
        const day = parseDay(clean(F.day), env.today);
        const note = clean(F.note);
        const stat = F.stat === "confirmed" ? "confirmed" : "tentative";
        const err: Record<string, string> = {};
        if (!kind) err.kind = t("Choose the kind.");
        if (!day) err.day = t("Enter the day, like Thu Nov 19.");
        if (clean(F.time)) err.time = t("Times are not kept on this page yet. Leave this empty.");
        if (stat === "confirmed" && !note) err.note = t("Say how you know the customer agreed.");
        if (Object.keys(err).length) return { done: false, err };
        const head = headEntry(data, kind!);
        if (head) return { done: false, msg: t("This kind already has an entry. Use Reschedule on it."), reload: true };
        await api("POST", at(jobId, "/schedule-entries"), withAck(entryBody(key, kind!, null, { startsOn: day!, endsOn: day!, status: stat, note }), env));
        return { done: true, notice: tp("Entry added: {1}", day!) };
      }
      case "move": {
        const head = headEntry(data, "install");
        if (!head || head.id !== ui.entId || head.status === "cancelled") return { done: false, msg: t("This entry changed since the page was read."), reload: true };
        const day = parseDay(clean(F.date), env.today);
        const reason = clean(F.reason);
        const err: Record<string, string> = {};
        if (!day) err.date = t("Enter the day, like Thu Nov 19.");
        else if (day === head.startsOn) err.date = t("Pick a different day from the one it has now.");
        // No reason is the server's warning (Gates 3); a value that is not one of the four is still the page's to refuse.
        if (reason && !REASONS.includes(reason)) err.reason = t("Choose why it moves.");
        if (Object.keys(err).length) return { done: false, err };
        await api("POST", at(jobId, "/schedule-entries"), withAck(entryBody(key, head.kind, head, { startsOn: day!, endsOn: addDays(day!, span(head)), status: "tentative", note: clean(F.note), reason }), env));
        return { done: true, notice: t("Install moved. A move clears the confirmation, the site review and the schedule line.") };
      }
      case "wo": {
        if (typeof data.workOrders === "string") return NO_READ(t("The work orders were not read, so nothing was saved."));
        const notes = clean(F.notes).split("\n").map((s) => s.trim()).filter(Boolean);
        if (notes.some((n) => n.includes("$"))) return { done: false, err: { notes: t("Take the amount out. A work order carries no money.") } };
        await api("POST", at(jobId, "/work-orders"), withAck({ idempotencyKey: key, expectedHeadWorkOrderId: data.workOrders.headId ?? null, notes }, env));
        return { done: true, notice: t("Work order published. The crew member answers again.") };
      }
      case "dec": {
        const head = headWorkOrder(data);
        const state = F.state === "accepted" || F.state === "rejected" ? F.state : null;
        const reason = clean(F.note);
        const err: Record<string, string> = {};
        if (!state) err.state = t("Choose what was answered.");
        else if (state === "rejected" && !reason) err.note = t("Enter the reason.");
        if (Object.keys(err).length) return { done: false, err };
        if (!head) return NO_READ(t("The work orders were not read, so nothing was saved."));
        if (!env.me?.name) return { done: false, msg: t("Your name could not be read, so the answer cannot be recorded.") };
        const owner = env.role === "owner_admin";
        const crew = headEntry(data, "install")?.crewMemberId ?? null;
        if (owner && !crew) return { done: false, msg: t("No crew member is assigned to the install, so there is no one to record for.") };
        await api("POST", `/api/work-orders/${encodeURIComponent(head.id)}/decisions`, withAck({
          idempotencyKey: key, decision: state, typedName: env.me.name, ...(state === "rejected" ? { reason } : {}), ...(owner ? { crewMemberId: crew } : {}),
        }, env));
        return { done: true, notice: state === "accepted" ? t("Answer recorded: accepted.") : t("Answer recorded: declined.") };
      }
      case "crew": {
        const pick = clean(F.pick);
        if (!pick) return { done: false, err: { pick: t("Choose a crew record.") } };
        // The assignment route takes no idempotency key (the same phone assigned twice answers the same assignment); the page's busy flag stops a double press.
        await api("POST", at(jobId, "/crew"), { userId: pick });
        return { done: true, notice: t("Crew assigned.") };
      }
      case "wd": {
        const day = parseDay(clean(F.day), env.today);
        if (!day) return { done: false, err: { day: t("Enter the day, like Thu Nov 19.") } };
        const note = clean(F.note);
        await api("POST", at(jobId, "/work-day-proposals"), withAck({ idempotencyKey: key, day, ...(note ? { note } : {}) }, env));
        return { done: true, notice: t("Work day proposed. It counts once the Owner accepts it.") };
      }
      default:
        return { done: false };
    }
  } catch (e) {
    return failed(e);
  }
}

/** The proposer takes back an open work-day proposal. */
export async function runWorkDayWithdraw(id: string, key: string): Promise<Outcome> {
  try {
    await api("POST", `/api/work-day-proposals/${encodeURIComponent(id)}/withdraw`, { idempotencyKey: key });
    return { done: true, notice: t("Proposal withdrawn.") };
  } catch (e) {
    return failed(e);
  }
}

/** The Owner or an Admin accepts a proposal, or returns it with a reason. */
export async function runWorkDayDecision(id: string, decision: "accepted" | "returned", reason: string, key: string): Promise<Outcome> {
  const why = clean(reason);
  if (decision === "returned" && !why) return { done: false, err: { reason: t("Enter the reason.") } };
  try {
    await api("POST", `/api/work-day-proposals/${encodeURIComponent(id)}/decision`, { idempotencyKey: key, decision, ...(decision === "returned" ? { reason: why } : {}) });
    return { done: true, notice: decision === "accepted" ? t("Work day accepted.") : t("Work day returned.") };
  } catch (e) {
    return failed(e);
  }
}

/** End a crew phone's assignment on the job. */
export async function runCrewEnd(jobId: string, userId: string): Promise<Outcome> {
  try {
    await api("DELETE", at(jobId, `/crew/${encodeURIComponent(userId)}`));
    return { done: true, notice: t("Assignment ended.") };
  } catch (e) {
    return failed(e);
  }
}

export interface Press {
  /** What is being done, as the offline sentence says it ("Signing off"). */
  what: string;
  online: boolean;
  /** The page's one-press-at-a-time flag: a press while one is running sends nothing. */
  busy: { current: boolean };
  run: () => Promise<Outcome>;
}

/**
 * One press of a Save. Offline it sends nothing and says so; while an earlier press is still running it sends nothing and answers null (two quick presses would send two writes, and
 * the second answer would replace the first's); otherwise it runs, and the busy flag clears however the run ends.
 */
export async function press(p: Press): Promise<Outcome | null> {
  if (p.busy.current) return null;
  if (!p.online) return { done: false, msg: tp("{1} needs a connection. Nothing was saved.", p.what) };
  p.busy.current = true;
  try {
    return await p.run();
  } catch (e) {
    return failed(e);
  } finally {
    p.busy.current = false;
  }
}

/**
 * What an answer does to the page's sheet state. `live` is true while the sheet the press was made on is still the open one: an answer for a sheet that was closed (Escape) or
 * replaced changes nothing. A press that sent nothing (null: another press was running) changes nothing: the busy flag stays on until the first press answers, and that answer clears it.
 */
export function afterAnswer(u: UiState, o: Outcome | null, live: boolean): UiState {
  if (!live) return u;
  if (!o) return u;
  if (o.done) return NO_UI;
  // A change order's Apply sheet keeps its warnings on the sheet (gates 2): the next press sends the request again with them acknowledged.
  if (o.warnings && u.apply) return { ...u, busy: false, err: {}, msg: "", apply: { ...u.apply, warnings: o.warnings } };
  // Every other sheet shows the warnings with Acknowledge (gates 3).
  return { ...u, busy: false, err: o.err ?? {}, msg: o.warnings?.length ? "" : (o.msg ?? ""), warnings: o.warnings ?? [] };
}

export interface PressAct extends Press {
  say: (text: string) => void;
  reload: () => void;
}

/** A control with no sheet (withdraw, end an assignment): one press, then the answer in words and a new read after a save or a refusal that says the record moved. */
export async function pressAct(p: PressAct): Promise<void> {
  const o = await press(p);
  if (!o) return;
  p.say(o.done ? o.notice : (o.msg ?? ""));
  if (o.done || o.reload) p.reload();
}
