// The Log a call sheet (P-17), A29 T5. Pure: no I/O of its own. The server keeps one thing per call: who, when (it stamps the time), the outcome and one note
// (POST /api/projects/:id/calls, server/projects.ts). So the sheet offers Call only, "I called" only (G8 held: texts, emails, visits and inbound contacts), the five
// outcomes the server has, and one note: "Their own words" is folded into it after "What was said". "Time, Central" is not kept (the server stamps it) and is left undrawn
// (app/shell/popups/live.css). The write is the Lead page's own (app/pages/project/lead/writes.ts logCall), gated by the server's `may` for that job.
import type { Bag } from "../../ui/runtime";
import { type Fetch, type Gate, logCall } from "../../pages/project/lead/writes";
import { t } from "./words";

export const OUTCOMES: ReadonlyArray<{ label: string; value: string }> = [
  { label: t("Answered"), value: "answered" },
  { label: t("No answer"), value: "no_answer" },
  { label: t("Left message"), value: "left_message" },
  { label: t("Wrong number"), value: "wrong_number" },
  { label: t("Call back requested"), value: "call_back_requested" },
];

export interface CallForm {
  job: string;
  outcome: string;
  note: string;
  words: string;
}
export const blankCall = (job = ""): CallForm => ({ job, outcome: "", note: "", words: "" });
export interface JobOption {
  id: string;
  label: string;
}
export type CallErrs = Partial<Record<"job" | "outcome", string>>;

export function callErrors(F: CallForm): CallErrs {
  const e: CallErrs = {};
  if (!F.job) e.job = t("Choose the job.");
  if (!F.outcome) e.outcome = t("Choose how it went.");
  return e;
}
/** The one note the server keeps: what was said, then their own words. */
export const noteOf = (F: CallForm): string => [F.note, F.words].map((s) => s.trim()).filter(Boolean).join(" — ");

export async function saveCall(f: Fetch, g: Gate, F: CallForm): Promise<{ ok: true } | { ok: false; message: string }> {
  const errs = callErrors(F);
  if (errs.job || errs.outcome) return { ok: false, message: errs.job ?? errs.outcome ?? "" };
  const r = await logCall(f, g, F.job, { outcome: F.outcome, note: noteOf(F) });
  return r.ok ? { ok: true } : { ok: false, message: r.message };
}

export interface CallView {
  F: CallForm;
  errs: CallErrs;
  msg: string;
  busy: boolean;
  jobs: JobOption[];
}
export interface CallActs {
  set: (k: keyof CallForm, v: string) => void;
  pickOutcome: (value: string) => void;
  save: () => void;
}
const noop = () => {};

/** The values the generated Sheets block (P-17) reads. */
export function callValues(v: CallView, a: CallActs): Bag {
  const field = (k: keyof CallForm) => (e: { target?: { value?: string } }) => a.set(k, e?.target?.value ?? "");
  return {
    kitSheetS: true, kitSheetId: "P-17", kitSheetTitle: t("Log a contact"), kitSheetW: "width:460px", kitCloseAria: t("Close log a contact"), kitOn: { P17: true },
    kitF: { job: v.F.job, note: v.F.note, words: v.F.words, time: "" },
    kitIn: { job: field("job"), note: field("note"), words: field("words"), time: noop },
    kitBad: { job: v.errs.job ? "true" : "false", time: "false" }, kitErr: { job: v.errs.job ?? "", outcome: v.errs.outcome ?? v.msg, time: "" },
    kitJobsOpt: [{ v: "", label: t("No job") }, ...v.jobs.map((j) => ({ v: j.id, label: j.label }))],
    kitC: {
      vias: [{ label: t("Call"), pressed: "true", pick: noop }],
      dirs: [{ label: t("I called"), pressed: "true", pick: noop }],
      outcomes: OUTCOMES.map((o) => ({ label: o.label, pressed: v.F.outcome === o.value ? "true" : "false", pick: () => a.pickOutcome(o.value) })),
      label: v.busy ? t("Saving…") : t("Save"),
    },
    kitCSave: a.save, kitMsg: "", kitBusy: v.busy, kitOffline: false, kitStale: false, kitStaleReload: noop, kitStaleKeep: noop, kitChips: {},
  };
}
