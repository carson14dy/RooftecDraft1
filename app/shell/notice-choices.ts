// The notices a person has chosen (A50b): the rows of Settings' "Notifications for me" in the shell, read from
// GET /api/notifications/choices, which answers only the kinds the server says the person may receive (mayReceive in
// server/notifications.ts). There is no per-seat list on the client. The words of each kind are ./notice-labels.ts.
// The popup's rows are read when the person is known and again each time the Settings popup opens (not when it closes), so a
// choice made on the Settings page is there the next time it is looked at; no timer reads it. The Owner's popup draws no rows
// (its switches are the revenue ones), so the Owner's seat makes no read.
import { useEffect, useRef, useState } from "react";

import { api } from "../lib/api";
import { NOTICE_LABELS } from "./notice-labels";

/** What the shell knows of the person's choices: not read yet, the read failed, or the kinds that are on. */
export type NoticeChoicesRead = { status: "unread" } | { status: "failed" } | { status: "ready"; on: string[] };

export const NO_CHOICES: NoticeChoicesRead = { status: "unread" };

/** Said when the read failed (never drawn as "none on"), and when it came back with nothing on. Both are rows of the word files. */
export const CHOICES_UNAVAILABLE = "Your notification choices are unavailable right now.";
export const CHOICES_NONE = "No notices are on for you. Choose them in your profile.";

/** The kinds that are on from the API's answer; null when the answer is not the contract. */
export function choicesOn(answer: unknown): string[] | null {
  const list = (answer as { choices?: unknown } | null)?.choices;
  if (!Array.isArray(list)) return null;
  return list.filter((c): c is { kind: string; on: boolean } => typeof c?.kind === "string" && c.on === true).map((c) => c.kind);
}

/** The popup's rows: one for each kind that is on and has words; nothing while unread; one line for a failed read (or kinds on with no words) or for none on. */
export function noticeChoiceRows(read: NoticeChoicesRead): { t: string }[] {
  if (read.status === "unread") return [];
  if (read.status === "failed") return [{ t: CHOICES_UNAVAILABLE }];
  if (read.on.length === 0) return [{ t: CHOICES_NONE }];
  // Kinds are on: one with no words is skipped, and when none has words the line is "unavailable", never a false "none on".
  const rows = read.on.flatMap((k) => (NOTICE_LABELS[k] ? [{ t: NOTICE_LABELS[k]! }] : []));
  return rows.length ? rows : [{ t: CHOICES_UNAVAILABLE }];
}

/** The office layout's hook: read once for the person, and again each time the Settings popup (P-08) opens; the Owner's seat reads nothing. */
export function useNoticeChoices(who: { userId: string; companyId: string; seat: string }, open: string | null, offline: boolean): NoticeChoicesRead {
  const [held, setHeld] = useState<{ who: string; read: NoticeChoicesRead }>({ who: "", read: NO_CHOICES });
  const key = who.userId + " " + who.companyId;
  // Counts the times the popup has opened, so closing it is not a reason to read again.
  const opens = useRef(0);
  const was = useRef(false);
  const opened = open === "P-08";
  if (opened && !was.current) opens.current += 1;
  was.current = opened;
  const read = opens.current;
  const draws = who.seat !== "owner";
  useEffect(() => {
    if (offline || !draws) return;
    const ctl = new AbortController();
    api<unknown>("GET", "/api/notifications/choices", undefined, ctl.signal)
      .then((a) => {
        if (ctl.signal.aborted) return;
        const on = choicesOn(a);
        setHeld({ who: key, read: on ? { status: "ready", on } : { status: "failed" } });
      })
      .catch(() => {
        if (!ctl.signal.aborted) setHeld({ who: key, read: { status: "failed" } });
      });
    return () => ctl.abort();
  }, [key, read, offline, draws]);
  // Another person's choices are never shown to this one.
  return held.who === key ? held.read : NO_CHOICES;
}
