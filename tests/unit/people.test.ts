import { describe, expect, it } from "vitest";

import { checkName, nextTeamDraft, NAME_MAX, ROLE_LABEL, sameName } from "../../app/lib/people";
import { clearViewerStale, initials, markViewerStale, viewerIsStale, viewerFrom, type Viewer } from "../../app/lib/viewer";
import { ApiError } from "../../app/lib/api";
import { failure, makePeopleActions, SAVE_FAILED, type PeopleActions, type PeopleResult } from "../../app/shell/people";
import { PopupManager } from "../../app/shell/popups/manager";
import { NO_SHEET, peopleValues, sheetRefusal, SHEETS, type SheetState } from "../../app/shell/popups/people";
import { localStore } from "../../app/shell/popups/state";
import { shouldRevalidate } from "../../app/routes/_office";
import { viewerRecord } from "../support/viewer-record";

// A13: the rules the shell and the server share for company and team names (the design's own sheet), the viewer the shell
// draws from the server's read, and the switcher and sheet values with the calls they make. Synthetic names only.

const sixty = "x".repeat(60);

describe("the name rule (app/lib/people.ts)", () => {
  it("trims, and refuses an empty name, a name past 60 characters and control characters", () => {
    expect(checkName("  Acme Roofing  ", "company")).toEqual({ ok: true, name: "Acme Roofing" });
    expect(checkName(sixty, "team")).toEqual({ ok: true, name: sixty });
    expect(NAME_MAX).toBe(60);
    expect(checkName(sixty + "x", "company")).toEqual({ ok: false, message: "A company name is 60 characters or fewer." });
    expect(checkName(sixty + "x", "team")).toEqual({ ok: false, message: "A team name is 60 characters or fewer." });
    for (const empty of ["", "   ", undefined, null, 4]) {
      expect(checkName(empty, "company")).toEqual({ ok: false, message: "Enter a company name." });
      expect(checkName(empty, "team")).toEqual({ ok: false, message: "Enter a team name." });
    }
    expect(checkName("Two\nlines", "team").ok).toBe(false);
  });

  it("counts characters, not UTF-16 units: 60 emoji is the limit, 61 is past it", () => {
    expect(checkName("😀".repeat(60), "company").ok).toBe(true);
    expect(checkName("😀".repeat(61), "company")).toEqual({ ok: false, message: "A company name is 60 characters or fewer." });
  });

  it("names the same company when only the letter case or the outer spaces differ", () => {
    expect(sameName(" Acme ", "acme")).toBe(true);
    expect(sameName("Acme", "Acme Roofing")).toBe(false);
  });

  it("starts a new team's name as the design does", () => {
    expect(nextTeamDraft(1)).toBe("Team 2 · ");
    expect(nextTeamDraft(3)).toBe("Team 4 · ");
  });

  it("words each role as the shell does", () => {
    expect(ROLE_LABEL).toEqual({ owner_admin: "Owner", project_manager: "Project manager", estimator: "Sales", general_contractor: "General contractor", crew: "Crew" });
  });
});

describe("the viewer the shell draws (app/lib/viewer.ts)", () => {
  it("is the server's record with the seat, the role's word and the initials", () => {
    const v = viewerFrom(viewerRecord({ name: "Pat Example", role: "estimator", language: "es" }));
    expect(v).toMatchObject({ seat: "sales", roleName: "Sales", initials: "PE", language: "es", viewingAs: null, teamName: "Team 1" });
    expect(viewerFrom(viewerRecord({ name: "  " })).name).toBe("Signed in");
    expect(initials("one")).toBe("O");
  });

  it("is read again after a change the person made, however often the router asks, until the read finishes", () => {
    expect(viewerIsStale()).toBe(false);
    markViewerStale();
    expect(viewerIsStale()).toBe(true);
    expect(viewerIsStale()).toBe(true);
    clearViewerStale();
    expect(viewerIsStale()).toBe(false);
  });
});

function world(over: Partial<Parameters<typeof viewerRecord>[0]> = {}, offline = false) {
  const viewer: Viewer = viewerFrom(
    viewerRecord({
      companyId: "c1",
      companyName: "Acme Roofing",
      companyRevision: 4,
      companies: [
        { id: "c1", name: "Acme Roofing", current: true },
        { id: "c2", name: "Beta Roofing", current: false },
      ],
      teamId: "t1",
      teamName: "Team 1",
      teams: [
        { id: "t1", name: "Team 1", revision: 3, current: true },
        { id: "t2", name: "Team 2 · North", revision: 1, current: false },
      ],
      ...over,
    }),
  );
  const m = new PopupManager(localStore());
  const calls: string[] = [];
  const result: { next: PeopleResult } = { next: { ok: true } };
  const act: PeopleActions = {
    renameCompany: async (n) => (calls.push("renameCompany " + n), result.next),
    addCompany: async (n) => (calls.push("addCompany " + n), result.next),
    switchCompany: async (id) => (calls.push("switchCompany " + id), result.next),
    renameTeam: async (id, rev, n) => (calls.push(`renameTeam ${id} ${rev} ${n}`), result.next),
    addTeam: async (n) => (calls.push("addTeam " + n), result.next),
    switchTeam: async (id) => (calls.push("switchTeam " + id), result.next),
    setLanguage: async (l) => (calls.push("setLanguage " + l), result.next),
    setRevenue: async (r, on) => (calls.push("setRevenue " + r + " " + on), result.next),
    viewAs: async (id) => (calls.push("viewAs " + id), result.next),
    stopViewAs: async () => (calls.push("stopViewAs"), result.next),
  };
  let sheet: SheetState = NO_SHEET;
  const values = () =>
    peopleValues(m, { viewer, offline, sheet, onSheet: (p) => (sheet = { ...sheet, ...p }), act }) as Record<string, any>;
  return { viewer, m, calls, result, values, sheet: () => sheet };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("one viewer read per page load (app/routes/_office.tsx)", () => {
  const args = (over: object) => ({ defaultShouldRevalidate: true, ...over }) as Parameters<typeof shouldRevalidate>[0];

  it("moving between office pages never reads it again; a sent form does; a change the person made does, until it is cleared", () => {
    expect(shouldRevalidate(args({}))).toBe(false);
    expect(shouldRevalidate(args({ formMethod: "POST" }))).toBe(true);
    markViewerStale();
    expect(shouldRevalidate(args({}))).toBe(true);
    expect(shouldRevalidate(args({}))).toBe(true);
    clearViewerStale();
    expect(shouldRevalidate(args({}))).toBe(false);
  });
});

describe("the switchers and the four sheets (app/shell/popups/people.ts)", () => {
  it("lists the person's own companies and the company's teams, in the design's words, for the Owner", () => {
    const v = world().values();
    expect(v.shOrgEdit).toBe(true);
    expect(v.shCompanies).toMatchObject([
      { name: "Acme Roofing", on: true, pen: true, checked: "true", popup: "dialog", aria: "Acme Roofing, current company. Rename company", tip: "Rename company", init: "AR" },
      { name: "Beta Roofing", on: false, pen: false, checked: "false", popup: "false", aria: "Switch to Beta Roofing", tip: "Switch company" },
    ]);
    expect(v.shTeams).toMatchObject([
      { label: "Team 1", on: true, pen: true, aria: "Team 1, current team. Rename team" },
      { label: "Team 2 · North", on: false, aria: "Switch to Team 2 · North", tip: "Switch team" },
    ]);
  });

  it("offers a person who is not the Owner no editing and no switching", () => {
    const w = world({ role: "estimator" });
    const v = w.values();
    expect(v.shOrgEdit).toBe(false);
    expect(v.shCompanies[0]).toMatchObject({ pen: false, popup: "false", aria: "Acme Roofing, current company", tip: "Current company" });
    expect(v.shCompanies[1]).toMatchObject({ aria: "Beta Roofing", tip: "Beta Roofing" });
    w.m.open("P-03", null);
    v.shCompanies[1].pick();
    v.shTeams[1].pick();
    expect(w.calls).toEqual([]);
    expect(w.m.state.open).toBeNull();
  });

  it("switching to another company and another team calls the API and closes the menu", async () => {
    const w = world();
    w.m.open("P-03", null);
    w.values().shCompanies[1].pick();
    expect(w.m.state.open).toBeNull();
    w.m.open("P-04", null);
    w.values().shTeams[1].pick();
    await tick();
    expect(w.calls).toEqual(["switchCompany c2", "switchTeam t2"]);
  });

  it("a switch the server refuses says why in the toast", async () => {
    const w = world();
    w.result.next = { ok: false, message: "Not found." };
    w.values().shCompanies[1].pick();
    await tick();
    expect(w.m.state.toast).toMatchObject({ text: "Not found." });
    expect(w.calls).toEqual(["switchCompany c2"]);
  });

  it("each sheet opens with the design's title, field, button, hint and draft", () => {
    const w = world();
    w.values().shCompanies[0].pick();
    expect(w.m.state.open).toBe("P-03a");
    expect(w.values()).toMatchObject({ shSheetName: true, shSheetId: "P-03a", shSheetTitle: "Rename company", shSheetField: "Company name", shSheetOk: "Save", shDraft: "Acme Roofing", shSheetCount: "12 / 60", shSheetFull: false, shErr: "", shSheetBad: "false" });
    w.m.close(true);
    w.values().shAddCompany();
    expect(w.values()).toMatchObject({ shSheetId: "P-03b", shSheetTitle: "Add a company", shSheetOk: "Add", shSheetHint: "You switch to it right away. It starts empty.", shDraft: "", shSheetCount: "0 / 60" });
    w.m.close(true);
    w.values().shAddTeam();
    expect(w.values()).toMatchObject({ shSheetId: "P-04b", shSheetTitle: "Add a team", shSheetOk: "Add team", shDraft: "Team 3 · " });
    w.m.close(true);
    w.values().shTeams[0].pick();
    expect(w.values()).toMatchObject({ shSheetId: "P-04a", shSheetTitle: "Rename team", shDraft: "Team 1" });
    expect(Object.keys(SHEETS)).toEqual(["P-03a", "P-03b", "P-04a", "P-04b"]);
  });

  it("typing marks the sheet as holding changes, keeps at most 60 characters, and the count shows the limit", () => {
    const w = world();
    w.values().shCompanies[0].pick();
    w.values().shDraftInput({ target: { value: "Acme Roofing and more" } });
    expect(w.m.state.dirty).toBe(true);
    w.values().shDraftInput({ target: { value: "y".repeat(75) } });
    expect(w.sheet().draft).toHaveLength(60);
    expect(w.values()).toMatchObject({ shSheetCount: "60 / 60", shSheetFull: true });
    w.values().shDraftInput({ target: { value: "Acme Roofing" } });
    expect(w.m.state.dirty).toBe(false);
  });

  it("Save refuses what the design refuses before any call: empty, a name already in use, in any letter case", () => {
    const w = world();
    w.values().shAddCompany();
    w.values().shSheetSave();
    expect(w.sheet().err).toBe("Enter a company name.");
    expect(w.values()).toMatchObject({ shErr: "Enter a company name.", shSheetBad: "true" });
    w.values().shDraftInput({ target: { value: "BETA roofing" } });
    expect(w.sheet().err).toBe("");
    w.values().shSheetSave();
    expect(w.sheet().err).toBe("A company with that name already exists.");
    w.m.close(true);
    w.values().shAddTeam();
    w.values().shDraftInput({ target: { value: "team 1" } });
    w.values().shSheetSave();
    expect(w.sheet().err).toBe("A team with that name already exists.");
    expect(w.calls).toEqual([]);
    // Renaming keeps the current company's own name allowed (a change of case only).
    expect(sheetRefusal("P-03a", "ACME ROOFING", w.viewer)).toBeNull();
    expect(sheetRefusal("P-04a", "team 1", w.viewer)).toBeNull();
    expect(sheetRefusal("P-03a", "beta roofing", w.viewer)).toBe("A company with that name already exists.");
    expect(sheetRefusal("P-04b", sixty + "x", w.viewer)).toBe("A team name is 60 characters or fewer.");
  });

  it("Save calls the API with the trimmed name, the current revision and ids, then closes without the discard question", async () => {
    const w = world();
    w.values().shCompanies[0].pick();
    w.values().shDraftInput({ target: { value: "  Acme & Sons  " } });
    w.values().shSheetSave();
    await tick();
    expect(w.calls).toEqual(["renameCompany Acme & Sons"]);
    expect(w.m.state.open).toBeNull();
    w.values().shAddCompany();
    w.values().shDraftInput({ target: { value: "Gamma" } });
    w.values().shSheetSave();
    await tick();
    w.values().shTeams[0].pick();
    w.values().shDraftInput({ target: { value: "North crew" } });
    w.values().shSheetSave();
    await tick();
    w.values().shAddTeam();
    w.values().shDraftInput({ target: { value: "South crew" } });
    w.values().shSheetSave();
    await tick();
    expect(w.calls).toEqual(["renameCompany Acme & Sons", "addCompany Gamma", "renameTeam t1 3 North crew", "addTeam South crew"]);
    expect(w.m.state.ask).toBe(false);
  });

  it("a refusal from the server keeps the sheet open under the field, and the same save is not sent twice while it waits", async () => {
    const w = world();
    w.values().shAddCompany();
    w.values().shDraftInput({ target: { value: "Gamma" } });
    w.result.next = { ok: false, message: "Your role does not allow this." };
    w.values().shSheetSave();
    await tick();
    expect(w.m.state.open).toBe("P-03b");
    expect(w.values()).toMatchObject({ shErr: "Your role does not allow this.", shSheetBad: "true" });
    w.result.next = { ok: true };
    w.values().shSheetSave();
    await tick();
    expect(w.calls).toEqual(["addCompany Gamma", "addCompany Gamma"]);
    // While busy, a second press sends nothing.
    const busy = world();
    busy.values().shAddCompany();
    busy.values().shDraftInput({ target: { value: "Delta" } });
    busy.values().shSheetSave();
    busy.values().shSheetSave();
    await tick();
    expect(busy.calls).toEqual(["addCompany Delta"]);
  });

  it("Enter saves, and offline it saves nothing", async () => {
    const w = world();
    w.values().shAddTeam();
    const e = { key: "Enter", preventDefault: () => undefined };
    w.values().shDraftInput({ target: { value: "North" } });
    w.values().shDraftKey({ key: "a", preventDefault: () => undefined });
    expect(w.calls).toEqual([]);
    w.values().shDraftKey(e);
    await tick();
    expect(w.calls).toEqual(["addTeam North"]);
    const off = world({}, true);
    off.values().shAddTeam();
    off.values().shDraftInput({ target: { value: "North" } });
    off.values().shDraftKey(e);
    await tick();
    expect(off.calls).toEqual([]);
  });
});

describe("the calls the shell makes (app/shell/people.ts)", () => {
  function run() {
    const log: string[] = [];
    let refreshed = 0;
    let reloaded = 0;
    let fail: unknown = null;
    const act = makePeopleActions({
      viewer: { companyId: "c1", companyRevision: 4 },
      call: async (method, path, body) => {
        log.push(`${method} ${path} ${JSON.stringify(body)}`);
        if (fail) throw fail;
        return {};
      },
      refresh: () => void refreshed++,
      reload: () => void reloaded++,
    });
    return { act, log, counts: () => ({ refreshed, reloaded }), failWith: (e: unknown) => (fail = e) };
  }

  it("a rename or a team change reads the viewer again; adding or switching a company loads the page again", async () => {
    const r = run();
    expect(await r.act.renameCompany("New")).toEqual({ ok: true });
    await r.act.renameTeam("t2", 7, "North");
    await r.act.addTeam("South");
    await r.act.switchTeam("t3");
    expect(r.counts()).toEqual({ refreshed: 4, reloaded: 0 });
    await r.act.addCompany("Gamma");
    await r.act.switchCompany("c9");
    expect(r.counts()).toEqual({ refreshed: 4, reloaded: 2 });
    expect(r.log).toEqual([
      'PATCH /api/companies/c1 {"name":"New","revision":4}',
      'PATCH /api/teams/t2 {"name":"North","revision":7}',
      'POST /api/teams {"name":"South"}',
      "POST /api/teams/t3/switch {}",
      'POST /api/companies {"name":"Gamma"}',
      "POST /api/companies/c9/switch {}",
    ]);
  });

  it("Show revenue totals: turning a role on carries the confirm's yes, turning it off carries none, and the viewer is read again (A16a)", async () => {
    const r = run();
    expect(await r.act.setRevenue("general_contractor", true)).toEqual({ ok: true });
    await r.act.setRevenue("general_contractor", false);
    expect(r.log).toEqual([
      'POST /api/company/revenue-switch {"role":"general_contractor","on":true,"confirmed":true}',
      'POST /api/company/revenue-switch {"role":"general_contractor","on":false,"confirmed":false}',
    ]);
    expect(r.counts()).toEqual({ refreshed: 2, reloaded: 0 });
  });

  it("View as: starting and stopping call the server's own routes and load the page again, since every answer is the person's (A16b)", async () => {
    const r = run();
    expect(await r.act.viewAs("m7")).toEqual({ ok: true });
    await r.act.stopViewAs();
    expect(r.log).toEqual(['POST /api/view-as {"membershipId":"m7"}', "DELETE /api/view-as undefined"]);
    expect(r.counts()).toEqual({ refreshed: 0, reloaded: 2 });
  });

  it("a failed call changes nothing and answers the server's own sentence, or the connection message when nothing answered", async () => {
    const r = run();
    r.failWith(new ApiError(409, "duplicate_name", "A company with that name already exists."));
    expect(await r.act.addCompany("Beta")).toEqual({ ok: false, message: "A company with that name already exists." });
    r.failWith(new TypeError("fetch failed"));
    expect(await r.act.renameCompany("New")).toEqual({ ok: false, message: SAVE_FAILED });
    expect(r.counts()).toEqual({ refreshed: 0, reloaded: 0 });
    expect(failure(new Error("x"))).toEqual({ ok: false, message: SAVE_FAILED });
  });
});
