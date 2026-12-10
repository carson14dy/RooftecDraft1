// Who the office pages are for (A4; plan 1.1, 1.4): the signed-in person, their role and their company, read once by
// the office layout (app/routes/_office.tsx) and handed to every office page beneath it. The server reads it from the
// session (server/viewer.ts) and passes the reader to the layout's loader through the router context, so no office
// page loads it again (useViewer below).
//
// Pure types and functions apart from the two hooks; no request, no storage.
import { createContext, useRouteLoaderData } from "react-router";

import { type Language, ROLE_LABEL, type RoleKey } from "./people";

/** The five membership roles (permissions.md): the Owner or an Admin, the Project manager, Sales (stored as estimator), the General contractor and Crew. */
export type MemberRole = RoleKey;

/** The design's seats, which decide what the shell draws (the role rules of the shell template). */
export type ShellRole = "owner" | "pm" | "sales" | "gc";

/** A company the person belongs to, for the company switcher (A13). */
export interface CompanyChoice {
  id: string;
  name: string;
  current: boolean;
}

/** A team of the current company, for the team switcher (A13). */
export interface TeamChoice {
  id: string;
  name: string;
  revision: number;
  current: boolean;
}

/**
 * What the server reads for the signed-in person (server/people.ts, one read inside the tenant context): the shell's
 * header, profile menu and switchers draw from this and from nothing else.
 */
export interface ViewerRecord {
  userId: string;
  /** The person's membership in this company. */
  id: string;
  /** The person's display name (the account's name). */
  name: string;
  role: MemberRole;
  /** Whether this Owner/Admin is the Owner (false for an Admin). Absent for any other role. */
  isOwner?: boolean;
  /** The person's language: English by default (W39); it sets the language of every screen for them (W57, A39a). */
  language: Language;
  companyId: string;
  /** The company's display name (the company record; E5: screens show the display name, never the legal name). */
  companyName: string;
  /** The revision a rename quotes (invariant 7). */
  companyRevision: number;
  /** The company's IANA time zone (company.time_zone; the Dashboard's date line and "Last worked" read it). Absent in the sample build: Central. */
  timeZone?: string;
  teamId: string;
  /** The person's team in this company; every company starts with "Team 1". */
  teamName: string;
  /** The companies the person belongs to, and only those. */
  companies: CompanyChoice[];
  /** The teams of the current company. */
  teams: TeamChoice[];
  /** Whether company totals are on for the person's role (A16a): the server leaves them out when not; a screen draws them only when true. */
  revenueTotals: boolean;
  /** Show revenue totals, one row per role: sent to the Owner or an Admin only (A16a). */
  revenueSwitches?: RevenueSwitch[];
  /** View as (A16b): true when the server answers this record for the person an Owner/Admin is previewing; the record is that person's own. */
  previewing?: boolean;
  /** View as (A16b): the people an Owner/Admin may preview, sent to them only, and only while not previewing. */
  viewAsChoices?: ViewAsChoice[];
}

/** One person the Owner or an Admin may view as. */
export interface ViewAsChoice {
  id: string;
  name: string;
  role: MemberRole;
}

/** One role's Show revenue totals switch and the people who hold the role. */
export interface RevenueSwitch {
  role: "owner_admin" | "project_manager" | "estimator" | "general_contractor";
  on: boolean;
  who: string;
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
  /** View as (A16b): the person the Owner is previewing, or null. The view-as bar shows only when this is set. */
  viewingAs: { name: string; roleName: string } | null;
}

const SEAT: Record<MemberRole, ShellRole> = { owner_admin: "owner", project_manager: "pm", estimator: "sales", general_contractor: "gc", crew: "gc" };

/** Up to two initials, as the shell template makes them (the first letter of the first two words). */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** The viewer the shell draws from what the server read. While previewing, the bar names the previewed person (the record is theirs). */
export function viewerFrom(r: ViewerRecord): Viewer {
  const name = r.name.trim() || "Signed in";
  const roleName = r.role === "owner_admin" && r.isOwner === false ? "Admin" : ROLE_LABEL[r.role];
  return { ...r, name, seat: SEAT[r.role], roleName, initials: initials(name), viewingAs: r.previewing ? { name, roleName } : null };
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

let stale = false;

/**
 * The office layout keeps the viewer between pages (one read per page load). A change the person just made to what the
 * header shows (a name, a team, the language) marks it stale, and the revalidation that follows reads it again.
 */
export function markViewerStale(): void {
  stale = true;
}

/**
 * True from markViewerStale() until clearViewerStale(): the layout's shouldRevalidate lets the read through. Asking does not
 * clear it, because one revalidation asks more than once (the router's own match of the loaders, then the single-fetch
 * request's per-route check); a flag taken by the first ask left the later ones false, so the loader never re-ran.
 */
export function viewerIsStale(): boolean {
  return stale;
}

/** Ends the stale mark once the revalidation it asked for has finished. */
export function clearViewerStale(): void {
  stale = false;
}
