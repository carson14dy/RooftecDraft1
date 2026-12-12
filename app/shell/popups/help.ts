// Help (P-05) drawn from the real state (../help.ts) and worded as the design words it (_Shell.dc.html, "Help and shortcuts"
// S6): the topic select, the message, Send (off while empty or offline), the sent line, the copy row, the single-key switch
// and its list. The sample build feeds the same markup from the design's own values, so the pixel gate compares this code
// with the pinned design.
import type { Bag } from "../../ui/runtime";
import { NO_HELP, NO_HELP_ACTIONS, SUPPORT_TOPICS, sendOff, sentLine, type Help } from "../help";
import type { PopupManager } from "./manager";

export interface HelpInput {
  help?: Help;
  offline: boolean;
  keys: boolean;
  onKeys: () => void;
  /** N opens New lead (the shortcut list says so only when it does). */
  newLead?: boolean;
}

/** The shortcut rows: the keys that work now, or only Esc once the switch is off (the design's rule). */
export function keyRows(keys: boolean, newLead = false): { key: string; does: string }[] {
  const esc = { key: "Esc", does: "Close a menu or popup" };
  // N opens New lead where the person may add one and the sheet is there (A29 T5); the design lists it between Search and Tasks.
  return keys ? [{ key: "/", does: "Search" }, ...(newLead ? [{ key: "N", does: "New lead" }] : []), { key: "T", does: "Tasks for today" }, { key: "?", does: "This list" }, esc] : [esc];
}

export function helpValues(m: PopupManager, i: HelpInput): Bag {
  const h = i.help?.state ?? NO_HELP;
  const act = i.help?.act ?? NO_HELP_ACTIONS;
  const label = SUPPORT_TOPICS.find((t) => t.key === h.topic)?.label ?? SUPPORT_TOPICS[0]!.label;
  return {
    shSupForm: !h.sent,
    shSupSent: h.sent,
    shSupTopic: label,
    shSupText: h.text,
    shSupTopics: SUPPORT_TOPICS.map((t) => ({ v: t.label })),
    shSupNo: sendOff(i.offline, h.text) || h.sending,
    shSupTopicIn: (e: { target: { value: string } }) => {
      const t = SUPPORT_TOPICS.find((x) => x.label === e.target.value);
      if (t) act.setTopic(t.key);
    },
    shSupTextIn: (e: { target: { value: string } }) => act.setText(e.target.value),
    shSupSend: () => void act.send().then((r) => {
      if (!r.ok && r.message) m.toast.show(r.message);
    }),
    // The copy row is drawn only when the company has stored an address (the Owner or an Admin sets it): with none, the text is empty
    // and live.css leaves the row, its Copy button and its separator undrawn, so there is no control that does nothing.
    shSupAddr: h.contact.email ?? "",
    shSupLine: sentLine(h.contact),
    shCopyAddrLabel: h.copied ? "Copied" : "Copy",
    shCopyAddrAria: h.copied ? "Copied the support address" : "Copy the support address",
    shCopyAddr: act.copy,
    shKeysChecked: i.keys ? "true" : "false",
    shKeysWord: i.keys ? "On" : "Off",
    shKeysToggle: i.onKeys,
    shKeyRows: keyRows(i.keys, i.newLead),
  };
}
