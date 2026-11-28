// Who the office pages are for (A4; plan 1.1, 1.4): the signed-in person, their role and their company, read once by
// the office layout (app/routes/_office.tsx) and handed to every office page beneath it. The server reads it from the
// session (server/viewer.ts) and passes the reader to the layout's loader through the router context, so no office
// page loads it again (useViewer below).
//
// Pure types and functions apart from the two hooks; no request, no storage.
import { createContext, useRouteLoaderData } from "react-router";

/** The membership roles the server knows today (permissions.md). The design's other seats arrive with A14. */
export type MemberRole = "owner_admin" | "estimator" | "crew";

/** The design's seats, which decide what the shell draws (the role rules of the shell template). */
export type ShellRole = "owner" | "pm" | "sales" | "gc";

/** What the server reads for the signed-in person: nothing more than the shell needs. */
export interface ViewerRecord {
  userId: string;
  /** The person's display name (the account's name). */
  name: string;
  role: MemberRole;
  /** The company's display name (the company record; E5: screens show the display name, never the legal name). */
  companyName: string;
}

export interface Viewer extends ViewerRecord {
  /**
   * The design's seat for this role: Owner/Admin is the Owner's seat; an Estimator prepares as Sales does (the design's
   * other seats arrive with A14). Crew never reach the office layout, which sends them to the crew phone; their seat
   * is the narrowest one.
   */
  seat: ShellRole;
  /** The role as the shell words it (the profile button). */
  roleName: string;
  /** Up to two letters for the avatar. */
  initials: string;
  /**
   * The team the header names. Teams arrive with A13; until then a company has one team, named as the design names a
   * new company's first team ("Team 1").
   */
  teamName: string;
  /** View as (A16b): the person the Owner is previewing, or null. The view-as bar shows only when this is set. */
  viewingAs: { name: string; roleName: string } | null;
}

const SEAT: Record<MemberRole, ShellRole> = { owner_admin: "owner", estimator: "sales", crew: "gc" };
const ROLE_NAME: Record<MemberRole, string> = { owner_admin: "Owner", estimator: "Estimator", crew: "Crew" };

/** The design's first team of a new company (the shell template's "Add a company" starts it with this one team). */
export const FIRST_TEAM = "Team 1";

/** Up to two initials, as the shell template makes them (the first letter of the first two words). */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** The viewer the shell draws from what the server read. */
export function viewerFrom(r: ViewerRecord): Viewer {
  const name = r.name.trim() || "Signed in";
  return { ...r, name, seat: SEAT[r.role], roleName: ROLE_NAME[r.role], initials: initials(name), teamName: FIRST_TEAM, viewingAs: null };
}

/** Reads the signed-in person for one request, or null when nobody is signed in (the server sets it; server/viewer.ts). */
export type ViewerSource = () => Promise<ViewerRecord | null>;

/** The router context key the server fills for every request (server/app.ts, getLoadContext). Unset: nobody. */
export const viewerSource = createContext<ViewerSource>(async () => null);

/** The office layout's route id: its loader data is the viewer. */
export const OFFICE_ROUTE_ID = "routes/_office";

/** The viewer, from the office layout's loader: every office page reads it here and never loads it again. */
export function useViewer(): Viewer {
  const v = useRouteLoaderData(OFFICE_ROUTE_ID) as Viewer | undefined;
  if (!v) throw new Error("useViewer is for pages inside the office layout (app/routes/_office.tsx)");
  return v;
}
