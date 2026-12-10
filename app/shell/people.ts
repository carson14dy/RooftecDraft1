// The shell's people actions (A13): the company switcher's and the team switcher's calls to the real API, in place of the
// design's own sample logic (the sample registry's companies and teams stay in the sample build only). Each call answers
// ok or the sentence the sheet shows under its field. A change of a name or a team is read back through the office
// layout's one viewer read (refresh); a change of company reloads the page, because every record on it is the other
// company's. Pure but for the injected calls: tests/unit/people.test.ts runs it with fakes.
import { useCallback, useMemo } from "react";
import { useRevalidator } from "react-router";

import { api, ApiError } from "../lib/api";
import type { Language } from "../lib/people";
import type { RevenueSwitch, Viewer } from "../lib/viewer";
import { clearViewerStale, markViewerStale } from "../lib/viewer";

export type PeopleResult = { ok: true } | { ok: false; message: string };

export interface PeopleActions {
  renameCompany(name: string): Promise<PeopleResult>;
  addCompany(name: string): Promise<PeopleResult>;
  switchCompany(id: string): Promise<PeopleResult>;
  renameTeam(id: string, revision: number, name: string): Promise<PeopleResult>;
  addTeam(name: string): Promise<PeopleResult>;
  switchTeam(id: string): Promise<PeopleResult>;
  /** The person's own language (A39a): saved on their membership; the viewer is read again. */
  setLanguage(language: Language): Promise<PeopleResult>;
  /** Show revenue totals for one role (A16a): the Owner or an Admin; turning it on carries the confirm's yes. */
  setRevenue(role: RevenueSwitch["role"], on: boolean): Promise<PeopleResult>;
  /** View as (A16b): the Owner or an Admin previews one person, read only; the page loads again, since every answer is theirs. */
  viewAs(membershipId: string): Promise<PeopleResult>;
  /** The view-as bar's "Back to ...": ends the preview and loads the page again. */
  stopViewAs(): Promise<PeopleResult>;
}

export const SAVE_FAILED = "Could not save. Check the connection and try again.";

export interface PeopleDeps {
  viewer: Pick<Viewer, "companyId" | "companyRevision">;
  call: (method: string, path: string, body?: unknown) => Promise<unknown>;
  /** Reads the viewer again (names and teams changed in this company). */
  refresh: () => void;
  /** Loads the page again (another company). */
  reload: () => void;
}

/** The sentence for a failed call: the server's own words for a refusal, a connection message for no answer. */
export function failure(error: unknown): PeopleResult {
  if (error instanceof ApiError) return { ok: false, message: error.message };
  return { ok: false, message: SAVE_FAILED };
}

export function makePeopleActions(d: PeopleDeps): PeopleActions {
  const run = async (go: () => Promise<unknown>, then: () => void): Promise<PeopleResult> => {
    try {
      await go();
    } catch (error) {
      return failure(error);
    }
    then();
    return { ok: true };
  };
  return {
    renameCompany: (name) => run(() => d.call("PATCH", `/api/companies/${d.viewer.companyId}`, { name, revision: d.viewer.companyRevision }), d.refresh),
    addCompany: (name) => run(() => d.call("POST", "/api/companies", { name }), d.reload),
    switchCompany: (id) => run(() => d.call("POST", `/api/companies/${id}/switch`, {}), d.reload),
    renameTeam: (id, revision, name) => run(() => d.call("PATCH", `/api/teams/${id}`, { name, revision }), d.refresh),
    addTeam: (name) => run(() => d.call("POST", "/api/teams", { name }), d.refresh),
    switchTeam: (id) => run(() => d.call("POST", `/api/teams/${id}/switch`, {}), d.refresh),
    setLanguage: (language) => run(() => d.call("PUT", "/api/me/language", { language }), d.refresh),
    setRevenue: (role, on) => run(() => d.call("POST", "/api/company/revenue-switch", { role, on, confirmed: on }), d.refresh),
    viewAs: (membershipId) => run(() => d.call("POST", "/api/view-as", { membershipId }), d.reload),
    stopViewAs: () => run(() => d.call("DELETE", "/api/view-as"), d.reload),
  };
}

/** The office layout's hook: the actions against the real API for the viewer on screen. */
export function usePeopleActions(viewer: Viewer): PeopleActions {
  const revalidator = useRevalidator();
  const refresh = useCallback(() => {
    markViewerStale();
    void revalidator.revalidate().finally(clearViewerStale);
  }, [revalidator]);
  const reload = useCallback(() => window.location.reload(), []);
  const { companyId, companyRevision } = viewer;
  return useMemo(
    () => makePeopleActions({ viewer: { companyId, companyRevision }, call: (m, p, b) => api(m, p, b), refresh, reload }),
    [companyId, companyRevision, refresh, reload],
  );
}
