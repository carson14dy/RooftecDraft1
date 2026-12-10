// The Pipeline's sheet values (A27b): the keys the shell's sheet block (P-23, Move to a step) and the kit's reason dialog (K6, Retire and Restore) read.
// Pure: no I/O. The keys follow the design logic's own (kitM, kitR, kitErr, kitSheet*); nothing here is sample text. Errors go in kitMsg or kitErr,
// never kitStale (the design draws a person's name and a time there).
import { RETIREMENT_REASONS } from "@rooftec/domain";

import { reasonView } from "../../kit/ReasonDialog";
import type { Bag } from "../../ui/runtime";
import { moveSteps, staysOpenLines, type PreviewInput } from "./moves";

export interface MoveSheetIn {
  /** The job number ("P-1001"). */
  job: string;
  role: string | undefined;
  current: string;
  chosen: string;
  /** The job as read for the preview; null until it has been read, and when it could not be. */
  preview: PreviewInput | null;
  /** The job's read failed: the sheet says what stays open could not be shown. */
  previewFailed: boolean;
  err: string;
  busy: boolean;
  pick: (step: string) => void;
  save: () => void;
}

/** P-23: Move a job to a step. Save is disabled while a move is out, and the sheet's own error line shows a refusal as the server worded it. */
export function moveSheetBag(i: MoveSheetIn): Bag {
  const blockers = staysOpenLines(i.preview, i.chosen).map((t) => ({ t }));
  return {
    kitSheetS: true, kitSheetId: "P-23", kitSheetTitle: `Move ${i.job} to a step`, kitSheetW: "width:460px", kitCloseAria: "Close move to a step",
    kitOn: { P23: true },
    kitM: { steps: moveSteps(i.role, i.current, i.chosen, i.preview, i.pick), blockers, hasBlockers: blockers.length > 0, missing: i.previewFailed ? "What stays open could not be read. The move is still checked when you confirm." : "", label: i.busy ? "Moving…" : "Move" },
    kitErr: { step: i.err }, kitBad: { step: i.err ? "true" : "false" }, kitMsg: "", kitStale: false,
    kitBusy: i.busy, kitMSave: i.save,
  };
}

export type ReasonKind = "retire" | "restore";
export interface ReasonSheetIn {
  kind: ReasonKind;
  job: string;
  /** The reason chosen (a label of RETIREMENT_REASONS) and the words typed. */
  list: string;
  text: string;
  err: { list?: string; text?: string };
  msg: string;
  busy: boolean;
  pick: (label: string) => void;
  type: (text: string) => void;
  confirm: () => void;
}

/** The reasons offered, in the domain's order: the label is shown, the key is stored. */
export const RETIRE_LABELS: string[] = Object.values(RETIREMENT_REASONS);
export const retireKeyOf = (label: string): string | undefined => (Object.entries(RETIREMENT_REASONS).find(([, l]) => l === label) ?? [])[0];

/** The errors that stop Confirm. Retire needs a reason from the list (the route stores the chosen reason; typed words are not stored). Restore needs words. */
export function reasonErrs(kind: ReasonKind, f: { list: string; text: string }): { list?: string; text?: string } {
  if (kind === "retire") return f.list ? {} : { list: "Choose a reason." };
  return f.text.trim() ? {} : { text: "Enter a reason." };
}

/** K6: the reason dialog, for Retire (a list of reasons) and Restore (words). */
export function reasonSheetBag(i: ReasonSheetIn): Bag {
  const retire = i.kind === "retire";
  const ask = retire
    ? { title: `Retire ${i.job}`, confirm: "Retire", list: RETIRE_LABELS, hint: "The job leaves the open list and is kept in the Archive. The reason you choose is kept. Words typed here are not kept yet." }
    : { title: `Restore ${i.job}`, label: "Why is it coming back", confirm: "Restore", list: null, hint: "The job goes back to the open list at the step its records show." };
  const view = reasonView(ask, { list: i.list, text: i.text }, (x) => () => i.pick(x));
  return {
    kitSheetK: true, kitSheetId: "K6", kitSheetTitle: ask.title, kitSheetW: "width:420px", kitCloseAria: retire ? "Close retire" : "Close restore",
    kitOn: { K6: true }, kitR: view, kitF: { text: i.text }, kitBad: { text: i.err.text ? "true" : "false" }, kitErr: { list: i.err.list ?? "", text: i.err.text ?? "" },
    kitIn: { text: (e: { target?: { value?: string } }) => i.type(e?.target?.value ?? "") }, kitMsg: i.msg, kitStale: false, kitOffHold: i.busy, kitOffLine: "",
    kitRConfirm: i.confirm,
  };
}
