// K6, the reason dialog (A6): an action that needs a reason (decline, withdraw, mark failed, retire, return to the
// preparer) asks for one first, and nothing happens until it is given. A list of reasons may be offered; "Other", or a
// dialog without a list, needs the person's own words. 500 characters is the limit. Ported from the shell template's
// kit (kitReasonOpen, the kitR values and kitRConfirm) as behaviour only; the markup is the kit block's (`#kit-k-K6`).
import { useState } from "react";

import { useOncePerTap } from "./OncePerTap";

/** What the opener asks: the dialog's title, the field's label, the confirm button, an optional list and a hint. */
export interface ReasonAsk {
  title: string;
  label?: string;
  confirm?: string;
  list?: string[] | null;
  hint?: string;
}

/** What the person has chosen and typed. */
export interface ReasonFields {
  list?: string;
  text?: string;
}

/** The longest reason kept (the dialog says "500 characters is the limit. Nothing past it is kept."). */
export const REASON_MAX = 500;

/** The defaults the template's kitReasonOpen gives a dialog that names fewer. */
export function reasonAsk(cfg: Partial<ReasonAsk>): ReasonAsk {
  return { title: "Give a reason", label: "Reason", confirm: "Confirm", ...cfg };
}

/** Whether the person's own words are needed: always without a list, and with a list when "Other" is chosen. */
export function needsText(ask: Pick<ReasonAsk, "list">, f: ReasonFields): boolean {
  return !ask.list || f.list === "Other";
}

/** The dialog's values (`kitR`): the field's label, the counter, the list with the chosen reason pressed. */
export function reasonView(ask: ReasonAsk | null, f: ReasonFields, pick: (reason: string) => () => void) {
  const rc = ask ?? { title: "", label: "Reason", confirm: "Confirm", list: null };
  const text = String(f.text || "");
  const need = needsText(rc, f);
  return {
    title: rc.title,
    label: rc.list ? (need ? "What happened" : "Note (optional)") : rc.label,
    confirm: rc.confirm,
    hint: rc.hint || "",
    hasList: !!rc.list,
    count: text.length + " / " + REASON_MAX,
    full: text.length >= REASON_MAX,
    list: (rc.list || []).map((x) => ({ label: x, on: f.list === x, pressed: f.list === x ? "true" : "false", pick: pick(x) })),
  };
}

/** The errors that stop Confirm: no reason chosen from the list; no words where words are needed. Empty when it may go. */
export function reasonErrors(ask: Pick<ReasonAsk, "list"> | null, f: ReasonFields): { list?: string; text?: string } {
  const list = ask?.list ?? null;
  const t = String(f.text || "").trim();
  const errs: { list?: string; text?: string } = {};
  if (list && !f.list) errs.list = "Choose a reason.";
  if ((!list || f.list === "Other") && !t) errs.text = list ? "Say what happened." : "Enter a reason.";
  return errs;
}

/** The first field of `order` that has an error, or null: where focus goes after a refused press. */
export function firstBad<K extends string>(errs: Partial<Record<K, string>>, order: readonly K[]): K | null {
  return order.find((k) => !!errs[k]) ?? null;
}

/** The reason handed to the action once Confirm may go: the chosen reason and the trimmed words (cut at REASON_MAX). */
export function reasonGiven(f: ReasonFields): { reason: string; text: string } {
  return { reason: f.list || "", text: String(f.text || "").trim().slice(0, REASON_MAX) };
}

/**
 * The dialog for a React screen: the fields, the errors, and confirm(), which runs `done` once with the reason when
 * none stops it (a second press while what `done` returns is still settling does nothing: K5). As in the design,
 * picking a reason clears every error (the field under it may now be optional), and typing clears the words' error.
 * `focus` names the first bad field in the dialog's order ("list", then "text"), or null: the screen moves focus there
 * after a refused Confirm (the design's kitBad asks for `kit-f-list`, which no element has; open items, found by A6).
 */
export function useReasonDialog(ask: ReasonAsk, done: (reason: string, text: string) => unknown) {
  const [f, setF] = useState<ReasonFields>({ list: "", text: "" });
  const [errs, setErrs] = useState<{ list?: string; text?: string }>({});
  const [busy, press] = useOncePerTap();
  return {
    fields: f,
    errors: errs,
    focus: firstBad(errs, ["list", "text"]),
    busy,
    view: reasonView(ask, f, (x) => () => {
      setF((o) => ({ ...o, list: x }));
      setErrs({});
    }),
    type: (text: string) => {
      setF((o) => ({ ...o, text: text.slice(0, REASON_MAX) }));
      setErrs((e) => {
        const { text: _gone, ...rest } = e;
        return rest;
      });
    },
    confirm: () => {
      const e = reasonErrors(ask, f);
      setErrs(e);
      if (Object.keys(e).length) return false;
      const g = reasonGiven(f);
      return press(() => done(g.reason, g.text));
    },
  };
}
