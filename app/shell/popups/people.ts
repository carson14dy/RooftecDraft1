// The company and team switchers and their four sheets (A13: P-03, P-04, P-03a, P-03b, P-04a, P-04b), drawn from the real
// viewer and acting through the real API (../people.ts). Worded as the shell template words them; the design's own logic
// for the same menus (the sample registry's companies and teams) stays in the sample build only.
//
// Rules, from the design's own sheet: the name is trimmed, not empty, and at most 60 characters ("60 characters is the
// limit. Nothing past it is kept."); one company holds no two teams with the same name, and none of the person's
// companies has another's name, in any letter case. Only the Owner (the Owner/Admin seat) renames, adds or switches a
// company or a team, as the design has it (the server lets any member switch among their own companies; the shell offers
// it to the Owner, A14 may widen it). Offline, Enter saves nothing.
import { checkName, NAME_MAX, nextTeamDraft, sameName } from "../../lib/people";
import { initials, type Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";
import type { PeopleActions, PeopleResult } from "../people";
import type { PopupManager } from "./manager";

/** The sheet's typing and message (kept by the office layout between renders). */
export interface SheetState {
  draft: string;
  /** The draft when the sheet opened: typing that differs from it makes the sheet ask before it closes. */
  draft0: string;
  err: string;
  busy: boolean;
}

export const NO_SHEET: SheetState = { draft: "", draft0: "", err: "", busy: false };

/** The sheets by popup id: title, field, button, hint (the shell template's own words). */
export const SHEETS: Readonly<Record<string, readonly [title: string, field: string, ok: string, hint: string]>> = {
  "P-03a": ["Rename company", "Company name", "Save", ""],
  "P-03b": ["Add a company", "Company name", "Add", "You switch to it right away. It starts empty."],
  "P-04a": ["Rename team", "Team name", "Save", ""],
  "P-04b": ["Add a team", "Team name", "Add team", "You switch to it right away. It starts empty."],
};

export interface PeopleInput {
  viewer: Viewer;
  offline: boolean;
  sheet: SheetState;
  onSheet: (patch: Partial<SheetState>) => void;
  act: PeopleActions;
}

/** What a sheet's save is refused for before any call: the design's messages. Null when the name may go to the server. */
export function sheetRefusal(kind: string, name: string, viewer: Viewer): string | null {
  const isCo = kind === "P-03a" || kind === "P-03b";
  const checked = checkName(name, isCo ? "company" : "team");
  if (!checked.ok) return checked.message;
  if (isCo && viewer.companies.some((c) => sameName(c.name, checked.name) && !(kind === "P-03a" && c.current))) return "A company with that name already exists.";
  if (!isCo && viewer.teams.some((t) => sameName(t.name, checked.name) && !(kind === "P-04a" && t.current))) return "A team with that name already exists.";
  return null;
}

/** The values the two switchers and the four sheets read. */
export function peopleValues(m: PopupManager, i: PeopleInput): Bag {
  const me = i.viewer;
  const canEdit = me.seat === "owner";
  const companies = me.companies;
  const teams = me.teams;
  const open = m.state.open ?? "";
  const sh = SHEETS[open];
  const { sheet } = i;

  const openSheet = (id: string, draft: string, e?: { currentTarget: EventTarget | null }) => {
    i.onSheet({ draft, draft0: draft, err: "", busy: false });
    m.open(id, (e?.currentTarget as Element | null | undefined) ?? null);
  };
  // A failed call keeps the sheet open with its message under the field; a good one closes it without the discard question.
  const finish = (r: PeopleResult) => {
    if (r.ok) {
      i.onSheet({ busy: false, err: "" });
      m.close(true);
      return;
    }
    i.onSheet({ busy: false, err: r.message });
    const field = typeof document === "undefined" ? null : document.getElementById("sh-sheet-in");
    (field as HTMLElement | null)?.focus();
  };
  const save = () => {
    if (!sh || sheet.busy) return;
    const refusal = sheetRefusal(open, sheet.draft, me);
    if (refusal) {
      i.onSheet({ err: refusal });
      const field = typeof document === "undefined" ? null : document.getElementById("sh-sheet-in");
      (field as HTMLElement | null)?.focus();
      return;
    }
    const name = sheet.draft.trim();
    const current = teams.find((t) => t.current);
    i.onSheet({ busy: true, err: "" });
    const go: Promise<PeopleResult> =
      open === "P-03a" ? i.act.renameCompany(name)
      : open === "P-03b" ? i.act.addCompany(name)
      : open === "P-04a" && current ? i.act.renameTeam(current.id, current.revision, name)
      : open === "P-04b" ? i.act.addTeam(name)
      : Promise.resolve({ ok: false, message: "Nothing to save." });
    void go.then(finish);
  };

  return {
    shOrgEdit: canEdit,
    shCompanies: companies.map((o) => {
      const on = o.current;
      return {
        name: o.name,
        init: initials(o.name),
        on,
        pen: on && canEdit,
        checked: on ? "true" : "false",
        popup: on && canEdit ? "dialog" : "false",
        aria: on ? o.name + ", current company" + (canEdit ? ". Rename company" : "") : (canEdit ? "Switch to " : "") + o.name,
        tip: on ? (canEdit ? "Rename company" : "Current company") : canEdit ? "Switch company" : o.name,
        pick: (e?: { currentTarget: EventTarget | null }) => {
          if (on && canEdit) return openSheet("P-03a", o.name, e);
          m.close(true);
          if (!on && canEdit) void i.act.switchCompany(o.id).then((r) => !r.ok && m.toast.show(r.message));
        },
      };
    }),
    shTeams: teams.map((t) => {
      const on = t.current;
      return {
        label: t.name,
        on,
        pen: on && canEdit,
        checked: on ? "true" : "false",
        popup: on && canEdit ? "dialog" : "false",
        aria: on ? t.name + ", current team" + (canEdit ? ". Rename team" : "") : (canEdit ? "Switch to " : "") + t.name,
        tip: on ? (canEdit ? "Rename team" : "Current team") : canEdit ? "Switch team" : t.name,
        pick: (e?: { currentTarget: EventTarget | null }) => {
          if (on && canEdit) return openSheet("P-04a", t.name, e);
          m.close(true);
          if (!on && canEdit) void i.act.switchTeam(t.id).then((r) => !r.ok && m.toast.show(r.message));
        },
      };
    }),
    shAddCompany: (e?: { currentTarget: EventTarget | null }) => openSheet("P-03b", "", e),
    shAddTeam: (e?: { currentTarget: EventTarget | null }) => openSheet("P-04b", nextTeamDraft(teams.length), e),

    shSheetName: !!sh,
    shSheetId: open,
    shSheetTitle: sh ? sh[0] : "",
    shSheetField: sh ? sh[1] : "",
    shSheetOk: sh ? sh[2] : "Save",
    shSheetHint: sh ? sh[3] : "",
    shDraft: sheet.draft,
    shSheetCount: [...sheet.draft].length + " / " + NAME_MAX,
    shSheetFull: [...sheet.draft].length >= NAME_MAX,
    shErr: sheet.err,
    shSheetBad: sheet.err ? "true" : "false",
    shDraftInput: (e: { target: { value: string } }) => {
      const v = [...e.target.value].slice(0, NAME_MAX).join("");
      i.onSheet({ draft: v, err: "" });
      m.store.set({ dirty: v !== sheet.draft0 });
    },
    shDraftKey: (e: { key: string; preventDefault(): void }) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (!i.offline) save();
    },
    shSheetSave: save,
  };
}
