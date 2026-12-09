import type { ViewerRecord } from "../../app/lib/viewer";

/** A synthetic viewer record (A13): one company with one team, English, the signed-in person alone. Override what a test needs. */
export function viewerRecord(over: Partial<ViewerRecord> = {}): ViewerRecord {
  const companyName = over.companyName ?? "Test Roofing";
  const teamName = over.teamName ?? "Team 1";
  return {
    userId: "u-1",
    id: "m-1",
    name: "Test Owner",
    role: "owner_admin",
    language: "en",
    companyId: "c-1",
    companyName,
    companyRevision: 1,
    teamId: "t-1",
    teamName,
    revenueTotals: false,
    companies: [{ id: over.companyId ?? "c-1", name: companyName, current: true }],
    teams: [{ id: over.teamId ?? "t-1", name: teamName, revision: 1, current: true }],
    ...over,
  };
}

import type { PeopleActions } from "../../app/shell/people";

/** People actions that call nothing (the frame's other tests do not switch or rename). */
export const NO_PEOPLE: PeopleActions = {
  renameCompany: async () => ({ ok: true }),
  addCompany: async () => ({ ok: true }),
  switchCompany: async () => ({ ok: true }),
  renameTeam: async () => ({ ok: true }),
  addTeam: async () => ({ ok: true }),
  switchTeam: async () => ({ ok: true }),
  setLanguage: async () => ({ ok: true }),
  setRevenue: async () => ({ ok: true }),
  viewAs: async () => ({ ok: true }),
  stopViewAs: async () => ({ ok: true }),
};
