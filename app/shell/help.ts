// The shell's Help (A20c, P-05): "Message support" sends the topic and text to POST /api/support, and the sent line and the
// copy row show the company's support contact (GET /api/company/support-contact); a contact the company has not set reads
// "Not set" in the sent line, and the copy row is not drawn at all until an address is stored. Every word here is English text
// that a row of the word files covers; the shell's word walk turns it into the person's language (as ./popups/notices.ts does). The New menu's gate (whether the person may add leads) is read from GET /api/me/access, the answer the server
// gives for the person's own role, never guessed from the role. The calls are injected so tests/unit/help-new.test.ts runs them
// with fakes (the pattern of ./notices.ts and ./search.ts). The single-key shortcut switch stays per device (./hooks.ts useKeys).
import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "../lib/api";
import { failure } from "./people";

export type SupportTopic = "question" | "broken" | "idea";

/** The design's three topics, in its order, with the words its select shows (rows header.a-question, header.something-is-not-working, header.an-idea). */
export const SUPPORT_TOPICS: readonly { key: SupportTopic; label: string }[] = [
  { key: "question", label: "A question" },
  { key: "broken", label: "Something is not working" },
  { key: "idea", label: "An idea" },
];

/** The message's length rule (the server's own: 1 to 2,000 characters). */
export const SUPPORT_MAX = 2000;

export interface SupportContact {
  email: string | null;
  phone: string | null;
}

export interface HelpState {
  topic: SupportTopic;
  text: string;
  sent: boolean;
  sending: boolean;
  copied: boolean;
  contact: SupportContact;
}

export const NO_CONTACT: SupportContact = { email: null, phone: null };
export const NO_HELP: HelpState = { topic: "question", text: "", sent: false, sending: false, copied: false, contact: NO_CONTACT };

/** What the popup calls: each returns nothing to draw; a refusal is the sentence for the toast. */
export interface HelpActions {
  setTopic: (topic: SupportTopic) => void;
  setText: (text: string) => void;
  send: () => Promise<{ ok: boolean; message?: string }>;
  copy: () => void;
  /** The sent line goes back to the form (a new page, a new try). */
  reset: () => void;
}

export interface Help {
  state: HelpState;
  act: HelpActions;
}

export const NO_HELP_ACTIONS: HelpActions = { setTopic: () => undefined, setText: () => undefined, send: async () => ({ ok: true }), copy: () => undefined, reset: () => undefined };

/** The contact from the API's answer: a value that is not a non-empty text is "not set". */
export function contactFrom(answer: unknown): SupportContact {
  const a = (answer ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
  return { email: text(a.supportEmail), phone: text(a.supportPhone) };
}

/**
 * The sent line's words are the word files' row app.help-sent-we-answer-at-x-or-x (the same text, tests/unit/help-new.test.ts holds
 * the two together). The shell's word walk (app/shell/words.ts) reads the filled line back through that row, so an Español person
 * reads "Enviado. Respondemos en … o …"; "Not set" is the row settings.not-set and is turned the same way.
 */
export const SENT_LINE = "Sent. We answer at {1} or {2}.";
export const NOT_SET = "Not set";

/** The sent line, the contact's own words, "Not set" for a value the company has not stored (the word file's row). */
export function sentLine(c: SupportContact, notSet = NOT_SET): string {
  return SENT_LINE.replace("{1}", c.email ?? notSet).replace("{2}", c.phone ?? notSet);
}

/** Whether Send is off: offline, or nothing typed (the design's rule), or over the length the server takes. */
export const sendOff = (offline: boolean, text: string): boolean => offline || text.trim() === "" || text.length > SUPPORT_MAX;

export interface HelpDeps {
  call: (method: string, path: string, body?: unknown) => Promise<unknown>;
  /** The latest state (a handler that outlives its render reads the newest value). */
  get: () => HelpState;
  set: (patch: Partial<HelpState>) => void;
  /** Whether the device is offline now. */
  offline: () => boolean;
  /** Puts the address on the clipboard; the default is the browser's. */
  clip?: (text: string) => void;
}

const browserClip = (text: string) => {
  try {
    const w = navigator.clipboard?.writeText(text);
    if (w && typeof w.catch === "function") w.catch(() => undefined);
  } catch {
    // no clipboard here
  }
};

export function makeHelpActions(d: HelpDeps): HelpActions & { load: () => Promise<void> } {
  const load = async () => {
    try {
      d.set({ contact: contactFrom(await d.call("GET", "/api/company/support-contact")) });
    } catch {
      // the contact stays as it was (not set until read)
    }
  };
  return {
    load,
    setTopic: (topic) => d.set({ topic }),
    setText: (text) => d.set({ text }),
    async send() {
      const s = d.get();
      if (d.offline() || s.sending || sendOff(false, s.text)) return { ok: true };
      d.set({ sending: true });
      try {
        await d.call("POST", "/api/support", { topic: s.topic, text: s.text.trim() });
      } catch (error) {
        d.set({ sending: false });
        return failure(error);
      }
      d.set({ sending: false, sent: true, text: "" });
      // The contact may have been set since the page loaded; the line reads the newest.
      await load();
      return { ok: true };
    },
    copy() {
      const email = d.get().contact.email;
      if (email === null) return;
      (d.clip ?? browserClip)(email);
      d.set({ copied: true });
    },
    reset: () => d.set({ sent: false, copied: false }),
  };
}

/** The office layout's hook: Help's form state, the contact (read again for another person or company) and its calls. */
export function useHelp(who: { userId: string; companyId: string }, resetKey: string, offline: boolean): Help {
  const [state, setState] = useState<HelpState>(NO_HELP);
  const latest = useMemo(() => ({ s: NO_HELP, offline }), []);
  latest.s = state;
  latest.offline = offline;
  const set = useCallback((patch: Partial<HelpState>) => {
    latest.s = { ...latest.s, ...patch };
    setState((s) => ({ ...s, ...patch }));
  }, [latest]);
  const act = useMemo(
    () => makeHelpActions({ call: (m, p, b) => api(m, p, b), get: () => latest.s, set, offline: () => latest.offline }),
    [latest, set],
  );
  const { userId, companyId } = who;
  useEffect(() => {
    void act.load();
  }, [act, userId, companyId]);
  useEffect(() => {
    set({ sent: false, copied: false });
  }, [resetKey, set]);
  return { state, act };
}

/** The access answer's one question: may the person add a lead (the area's Full, or the part of it that creates a lead). */
export function mayAddLead(answer: unknown): boolean {
  const areas = (answer as { areas?: unknown } | null)?.areas;
  if (!Array.isArray(areas)) return false;
  const leads = areas.find((a) => a?.area === "leads");
  if (!leads) return false;
  return leads.level === "full" || (Array.isArray(leads.partial) && leads.partial.includes("lead.create"));
}

/** The access answer's other question: may the person log a call. The server answers it (GET /api/me/access `may.logCall`, server/authorize.ts mayManageJobs), so no role name is read here. */
export function mayLogCall(answer: unknown): boolean {
  return (answer as { may?: { logCall?: unknown } } | null)?.may?.logCall === true;
}

/** The office layout's hook: both answers from one read of GET /api/me/access. False until the server has answered, and false when it refuses or does not answer. */
export function useMayFromAccess(who: { userId: string; companyId: string }): { addLead: boolean; logCall: boolean } {
  const [may, setMay] = useState({ addLead: false, logCall: false });
  const { userId, companyId } = who;
  useEffect(() => {
    const ctl = new AbortController();
    setMay({ addLead: false, logCall: false });
    api("GET", "/api/me/access", undefined, ctl.signal).then(
      (a) => {
        if (!ctl.signal.aborted) setMay({ addLead: mayAddLead(a), logCall: mayLogCall(a) });
      },
      () => undefined,
    );
    return () => ctl.abort();
  }, [userId, companyId]);
  return may;
}
