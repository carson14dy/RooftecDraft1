// The New menu (P-09), worded and ordered as the design has it (_Shell.dc.html S9). New lead is offered to a person the server
// says may add leads, and opens the existing form (/projects/new) until its sheet exists. Log a contact and New appointment
// have no sheet and no screen in the app yet (their own tasks), so they are not drawn: no dead button. New task and New note
// open their rail tool, for everyone.
import type { Bag } from "../../ui/runtime";
import type { PopupManager } from "./manager";

export interface NewMenuInput {
  /** Whether the server says this person may add leads (../help.ts useMayAddLead). */
  mayAddLead: boolean;
  /** Opens an app address (the office layout's navigate). */
  go: (to: string) => void;
}

export const NEW_LEAD_PATH = "/projects/new";

export function newMenuValues(m: PopupManager, i: NewMenuInput): Bag {
  const items: Bag[] = [];
  if (i.mayAddLead)
    items.push({
      label: "New lead",
      icon: "shg-lead",
      key: "",
      popup: "dialog",
      pick: () => {
        m.close();
        i.go(NEW_LEAD_PATH);
      },
    });
  items.push({ label: "New task", icon: "shg-tasks", key: "", popup: "dialog", pick: () => m.railOpen("P-12", "#sh-task-in") });
  items.push({ label: "New note", icon: "shg-note", key: "", popup: "dialog", pick: () => m.railOpen("P-11", "#sh-note-in") });
  return { shNewItems: items };
}
