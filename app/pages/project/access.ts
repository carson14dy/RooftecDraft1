// What a person may do on a job page, asked of the server's own answers, shared by the job pages that gate on it (A37 Closeout, A36a-1 Production).
// Moved out of app/pages/project/closeout/data.ts; the rules did not change. Pure: no I/O.
import { gcMayWriteJob } from "@rooftec/domain";

/** One area of GET /api/me/access: its level, and the Full actions the person holds while the area as a whole is not Full (server/permissions.ts partialRights). */
export interface AccessArea {
  area: string;
  level: string;
  partial?: string[];
}

/** May the person use this action: the area is Full, or the action is one of the Full actions the person holds anyway. The server's own key (server/authorize.ts AREA_ACTIONS) is the one asked. */
export function mayDoAction(areas: AccessArea[] | undefined, area: string, action: string): boolean {
  const a = Array.isArray(areas) ? areas.find((x) => x?.area === area) : undefined;
  return !!a && (a.level === "full" || (Array.isArray(a.partial) && a.partial.includes(action)));
}

/**
 * Whether a General contractor's controls are drawn: the server's count rule (gcMayWriteJob), with one General contractor covering every job. While the assignment is unread the
 * controls stay (the server decides on a write); a count that is not read counts as two or more, so a failed read never opens a control the rule might refuse.
 */
export function gcMayWrite(d: { assignedToMe: boolean | null; generalContractors: number | null }): boolean {
  return d.assignedToMe === null || gcMayWriteJob({ generalContractors: d.generalContractors ?? 2, assignedToActor: d.assignedToMe });
}
