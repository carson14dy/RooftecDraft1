// The New menu (P-09), worded and ordered as the design has it (_Shell.dc.html S9). New lead is offered to a person the server says may add leads
// and opens the New lead sheet (P-15, A29); Log a contact opens Log a call (P-17) for a person who may log one. New appointment (P-20) has no sheet in the app yet
// (it needs the visit kind, G9 held), so it is not drawn: no dead button. New task and New note open their rail tool, for everyone.
import type { Bag } from "../../ui/runtime";
import type { PopupManager } from "./manager";

export interface NewMenuInput {
  /** Whether the server says this person may add leads (../help.ts useMayFromAccess). */
  mayAddLead: boolean;
  /** Opens the New lead sheet (P-15); the item is not drawn without it. */
  openNewLead?: () => void;
  /** Opens Log a call (P-17); the item is not drawn without it. The layout passes it only where the server says the person may log a call (../help.ts mayLogCall). */
  openLogCall?: () => void;
}

export function newMenuValues(m: PopupManager, i: NewMenuInput): Bag {
  const items: Bag[] = [];
  // The pick opens the sheet straight from the menu (one open, the menu's trigger kept as the place focus returns to), never close then open.
  if (i.mayAddLead && i.openNewLead) items.push({ label: "New lead", icon: "shg-lead", key: "N", popup: "dialog", pick: i.openNewLead });
  if (i.openLogCall) items.push({ label: "Log a contact", icon: "shg-call", key: "", popup: "dialog", pick: i.openLogCall });
  items.push({ label: "New task", icon: "shg-tasks", key: "", popup: "dialog", pick: () => m.railOpen("P-12", "#sh-task-in") });
  items.push({ label: "New note", icon: "shg-note", key: "", popup: "dialog", pick: () => m.railOpen("P-11", "#sh-note-in") });
  return { shNewItems: items };
}
