// The Lead page's sheets (A29 T3, T4): what the board's popups PG-CONF (confirm the visit), PG-CONS (consent for a channel), PG-LF (Lead from) and PG-LANG (Sales
// language) read, and what Save does, from the job's own data. Pure: no I/O of its own (a save is a function of an injected `fetch`, ./writes.ts), no clock and no
// design logic imported (the meaning of each key follows the sample board's app/sample/lead-design.ts, once app/ui/legacy/Project-Lead.logic.ts, pgSheetVals, read and not imported).
//
// A sheet never accepts a field the server drops:
//   * Confirm the visit: the server keeps one note, so "How they confirmed" leads it ("By text: ...").
//   * Consent: the server holds yes or no, who recorded it and when. "Unknown" is not offered (a recorded answer is not set back), and the words typed in "How we
//     know" are not kept: the sheet says so.
// Held: the visit kind, the lead source, the roof history entry and the address (their sheets are drawn by the board; nothing here opens them).
import type { Bag } from "../../../ui/runtime";
import { kitLive } from "../../../shell/kit-text";
import type { AppointmentV, LeadHead, PointV } from "./bag";
import { stamp } from "./bag";
import { t, tp } from "./words";
import { type Channel, CONFIRM_HOWS, type Done, type Fetch, type Gate, confirmVisit, isStale, recordConsent, setLeadFrom, setSalesLanguage } from "./writes";

export type Pop = "PG-CONF" | "PG-CONS" | "PG-LF" | "PG-LANG";
export type Fields = Record<string, string>;
export interface Stale {
  changedBy: string | null;
  changedAt: string | null;
}
/** What the person has open: one sheet, what is typed in it, what is wrong with it, and whether a save is running or met a 409. */
export interface Sheet {
  pop: Pop | null;
  F: Fields;
  E: Fields;
  msg: string;
  busy: boolean;
  stale: Stale | null;
  staleOk: boolean;
  anchor: string;
}
export const NO_SHEET: Sheet = { pop: null, F: {}, E: {}, msg: "", busy: false, stale: null, staleOk: false, anchor: "" };

const FIELDS = ["how", "note", "val", "year", "work", "detail", "kind", "given", "says", "q", "srcName"];
const noop = () => {};
const trim = (s: string | undefined) => (s ?? "").trim();

// ---------- reading the job ----------

/** The visit the card draws: the latest that is not cancelled (the bag's own reading). */
export function currentVisit(h: LeadHead): AppointmentV | null {
  const visits = [...(h.appointments ?? [])].sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1));
  return [...visits].reverse().find((a) => a.state !== "cancelled") ?? null;
}
/** The visit the card shows as cancelled: the latest cancelled one, when no visit stands (the bag's own reading). */
export function cancelledVisit(h: LeadHead): AppointmentV | null {
  if (currentVisit(h)) return null;
  const visits = [...(h.appointments ?? [])].sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1));
  return [...visits].reverse().find((a) => a.state === "cancelled") ?? null;
}
/** The primary contact's phone and email points. */
export function pointsOf(h: LeadHead): { phone: PointV | null; email: PointV | null } {
  const c = (h.contacts ?? []).find((x) => x.is_primary) ?? (h.contacts ?? [])[0] ?? null;
  return { phone: c?.points.find((p) => p.kind === "phone") ?? null, email: c?.points.find((p) => p.kind === "email") ?? null };
}
const pointFor = (h: LeadHead, ch: Channel): PointV | null => (ch === "email" ? pointsOf(h).email : pointsOf(h).phone);
/** The recorded answer, or "" when none was ever recorded. */
const answerOf = (p: PointV | null, ch: Channel): string => (!p ? "" : p[ch] === true ? "yes" : p.consentRecordedAt ? "no" : "");

// ---------- opening a sheet ----------

const BLANK: Fields = Object.fromEntries(FIELDS.map((k) => [k, ""]));
export const confFields = (): Fields => ({ ...BLANK });
export const consFields = (h: LeadHead, ch: Channel): Fields => ({ ...BLANK, ch, val: answerOf(pointFor(h, ch), ch) });
export const leadFromFields = (): Fields => ({ ...BLANK });
export const languageFields = (): Fields => ({ ...BLANK });

/** The fields a sheet opens with from the latest data: what "Reload" puts back (the typing dropped). */
export const refillFields = (pop: Pop, h: LeadHead, F: Fields): Fields =>
  pop === "PG-CONS" ? consFields(h, (F.ch ?? "call") as Channel) : pop === "PG-CONF" ? confFields() : pop === "PG-LF" ? leadFromFields() : languageFields();

// ---------- what a save does ----------

export type Outcome =
  | { kind: "ok"; done: string }
  | { kind: "errors"; E: Fields; msg: string }
  | { kind: "stale"; stale: Stale }
  | { kind: "refused"; message: string };

/** Each channel and answer is a whole sentence of its own (a row with a free value this short would match what a person typed). */
const MAY_DONE: Record<Channel, Record<"yes" | "no", string>> = {
  call: { yes: t("May call: yes"), no: t("May call: no") },
  text: { yes: t("May text: yes"), no: t("May text: no") },
  email: { yes: t("May email: yes"), no: t("May email: no") },
};
const nameOfLang = (l: "en" | "es") => (l === "es" ? t("Spanish") : t("English"));

/** Validate what is typed (nothing is sent when it is wrong), then send the sheet's one write on the latest data. */
export async function saveSheet(s: Sheet, h: LeadHead, f: Fetch, g: Gate, zone: string): Promise<Outcome> {
  const F = s.F;
  const E: Fields = {};
  let run: (() => Promise<Done>) | null = null;
  let done = "";
  if (s.pop === "PG-CONF") {
    const v = currentVisit(h);
    if (!(CONFIRM_HOWS as readonly string[]).includes(F.how ?? "")) E.how = t("Choose how they confirmed.");
    if (!v || v.state !== "proposed") return { kind: "refused", message: t("This visit is not waiting to be confirmed. Reload the page.") };
    run = () => confirmVisit(f, g, { id: v.id, revision: v.revision }, { how: F.how ?? "", note: F.note });
    done = tp("Visit confirmed: {1}", stamp(v.starts_at, zone));
  } else if (s.pop === "PG-CONS") {
    const ch = (F.ch ?? "call") as Channel;
    const p = pointFor(h, ch);
    if (F.val !== "yes" && F.val !== "no") E.val = t("Choose yes or no.");
    if (!p) return { kind: "refused", message: t("There is no number or address on file for this choice.") };
    run = () => recordConsent(f, g, { id: p.id, kind: p.kind, revision: p.revision }, ch, F.val === "yes");
    done = MAY_DONE[ch][F.val === "yes" ? "yes" : "no"];
  } else if (s.pop === "PG-LF") {
    const cur = h.leadFrom ?? "company";
    if (F.val !== "company" && F.val !== "found") E.val = t("Choose the other value to make a change.");
    else if (F.val === cur) E.val = t("Choose the other value to make a change.");
    if (!trim(F.note)) E.note = t("Enter the reason.");
    run = () => setLeadFrom(f, g, h.id, F.val as "company" | "found", trim(F.note));
    done = F.val === "found" ? tp("Lead changed to Found by {1}", h.soldByName ?? "") : t("Lead changed to Company lead");
  } else if (s.pop === "PG-LANG") {
    const cur = h.sales_language ?? "en";
    if (F.val !== "en" && F.val !== "es") E.val = t("Choose the other language to make a change.");
    else if (F.val === cur) E.val = t("Choose the other language to make a change.");
    if (!trim(F.note)) E.note = t("Enter a short note.");
    run = () => setSalesLanguage(f, g, { id: h.id, revision: h.revision }, F.val as "en" | "es", trim(F.note));
    done = tp("Sales language changed to {1}", nameOfLang((F.val as "en" | "es") ?? "en"));
  }
  if (!run) return { kind: "refused", message: "" };
  if (Object.keys(E).length) return { kind: "errors", E, msg: "" };
  const r = await run();
  if (r.ok) return { kind: "ok", done };
  if (isStale(r)) return { kind: "stale", stale: { changedBy: r.details?.changedBy ?? null, changedAt: r.details?.changedAt ?? null } };
  return { kind: "refused", message: r.message };
}

/**
 * The refusal the sheet cannot draw itself. The generated sheets for the visit, consent, Lead from and language have no message line (pgMsg is drawn only on
 * the roof history sheet, which this page does not open), so the page says the refusal in the shell's toast: the sheet stays open, its typing kept.
 * "" when there is nothing to say.
 */
export function refusalAside(pop: Pop | null, r: Outcome): string {
  return r.kind === "refused" && pop ? r.message : "";
}

/** "This changed since you opened it. <person> edited it at <time>." from what the server gave; without a name, the first sentence only. */
export function staleText(st: Stale | null, zone: string): string {
  if (!st) return "";
  let time = "";
  try {
    if (st.changedAt) time = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(st.changedAt)).toLowerCase();
  } catch {
    time = "";
  }
  const lead = t("This changed since you opened it.");
  return st.changedBy ? `${lead} ${time ? tp("{1} edited it at {2}.", st.changedBy, time) : tp("It was edited by {1}.", st.changedBy)}` : lead;
}

// ---------- the popups' values, laid over the page's bag ----------

export interface SheetIn {
  s: Sheet;
  head: LeadHead;
  offline: boolean;
  zone: string;
  setField: (k: string, v: string) => void;
  close: () => void;
  save: () => void;
  reload: () => void;
  keep: () => void;
}

/** The popups' values. Empty when no sheet is open, so the shell's own sh keys stay. */
export function sheetBag(i: SheetIn): Bag {
  const { s, head: h, offline } = i;
  const F = s.F;
  const pop = s.pop;
  if (!pop) return {};
  const pick = (k: string, v: string) => () => {
    if ((F[k] ?? "") !== v) i.setField(k, v);
  };
  const inF = (k: string) => (e: { target?: { value?: string } } | string) => i.setField(k, typeof e === "string" ? e : (e?.target?.value ?? ""));
  const opts = (key: string, list: ReadonlyArray<readonly [string, string]>) => list.map(([v, label]) => ({ label, pressed: F[key] === v ? "true" : "false", pick: pick(key, v) }));
  const off: Record<Pop, string> = { "PG-CONF": t("Confirming the visit"), "PG-CONS": t("Saving consent"), "PG-LF": t("Changing where the lead came from"), "PG-LANG": t("Changing the sales language") };
  const ch = (F.ch ?? "call") as Channel;
  const v = currentVisit(h);
  const found = h.soldByName ? tp("Found by {1}", h.soldByName) : t("Found by the seller");
  return {
    shp: { PGCONF: pop === "PG-CONF", PGCONS: pop === "PG-CONS", PGLF: pop === "PG-LF", PGLANG: pop === "PG-LANG" },
    shCloseBtn: i.close, shScrim: i.close, kitAnch: s.anchor,
    ...kitLive(null, staleText(s.stale, i.zone)), kitStale: !!s.stale, pgStaleText: staleText(s.stale, i.zone), pgStaleReload: i.reload, kitStaleKeep: i.keep,
    pgF: Object.fromEntries(FIELDS.map((k) => [k, F[k] ?? ""])), pgErr: s.E, pgBadA: Object.fromEntries(FIELDS.map((k) => [k, s.E[k] ? "true" : "false"])),
    pgIn: Object.fromEntries(FIELDS.map((k) => [k, inF(k)])),
    pgMsg: s.msg, pgMsgOn: !!s.msg, pgSaveOff: offline || s.busy,
    pgOffLine: offline ? tp("{1} needs a connection. Nothing was saved.", off[pop]) : "", pgLabel: s.busy ? t("Saving…") : t("Save"),
    pgConfHows: opts("how", CONFIRM_HOWS.map((x) => [x, x === "By phone" ? t("By phone") : x === "By text" ? t("By text") : x === "By email" ? t("By email") : t("In person")] as const)),
    pgConfWhat: v ? `${t("Visit")} · ${stamp(v.starts_at, i.zone)}` : "", pgConfLabel: s.busy ? t("Confirming…") : t("Confirm"),
    pgConsT: ch === "call" ? t("May call") : ch === "text" ? t("May text") : t("May email"),
    pgConsOpts: opts("val", [["yes", t("Yes")], ["no", t("No")]]),
    pgConsHint: t("Who recorded the answer and when are kept. The words typed in How we know are not kept."),
    pgLfJob: h.jobNumber, pgLfOpts: opts("val", [["company", t("Company lead")], ["found", found]]),
    pgSlOpts: opts("val", [["en", t("English")], ["es", t("Spanish")]]),
    pgSlHint: t("The agreement and the notice of cancellation print in this language. The change is kept in the history."),
  };
}
