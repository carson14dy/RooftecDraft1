/**
 * API authorization: the first layer (permissions.md, invariant 1). Row-level security is the second.
 * Pure: the actor comes from the session's membership, read fresh on every request, so a role change
 * applies at the next authenticated action (FX02).
 */

export type Role = "owner_admin" | "estimator" | "crew";

export interface Actor {
  userId: string;
  /** From the session's membership, never from the request (invariant 8). */
  companyId: string;
  membershipId: string;
  role: Role;
  /** The authorized-PM grant (Stage C); only ever on an Estimator. */
  readinessGrant: boolean;
}

export const ACTIONS = [
  "company.read",
  "company.configure",
  "member.read",
  "member.manage",
  "rates.read", // Carson's recorded labor and selling rates: money, never shown to Crew (FX02)
  "audit.read",
  "source.read",
  "source.manage",
  "evidence.read",
  "evidence.append",
  "project.read", // leads and Projects (T7); Crew gets its assigned work through work orders later
  "project.manage",
  "export.create", // the company's record export (T9): Owner/Admin manages exports (permissions.md)
  "property.read", // properties, the map and address search (T6)
  "property.manage",
  "history.confirm", // confirming a roof-history conflict: Owner/Admin (Dec. 9); an Estimator only with explicit permission
  "crew.assign", // assigning Crew to a job: Owner/Admin manages assignments (permissions.md)
  "job.read", // the crew job view (T8): Crew see only their assigned jobs, without prices or contact details
  "photo.upload", // capturing and uploading photos (T8): Crew only on an assigned job, and only their own captures
  "photo.read", // the company's photos and their originals: Owner/Admin
  "backup.read", // the nightly backups' state (T9): Owner/Admin is warned when one fails, is overdue or stays local
] as const;

export type Action = (typeof ACTIONS)[number];

/**
 * The starting matrix. Owner/Admin and Crew arrive in Stage B; the Estimator's cells are a conservative
 * start that Stage C (P03–P05) settles and tests.
 */
const MATRIX: Record<Role, ReadonlySet<Action>> = {
  owner_admin: new Set<Action>(ACTIONS),
  estimator: new Set<Action>(["company.read", "source.read", "evidence.read", "evidence.append"]),
  // Crew: assigned work, with photos (permissions.md). Which job and which photo is checked in the route.
  crew: new Set<Action>(["company.read", "evidence.append", "job.read", "photo.upload"]),
};

export function can(actor: Actor, action: Action): boolean {
  return MATRIX[actor.role].has(action);
}

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Throws 401 without a session's actor and 403 when the role lacks the action. */
export function authorize(actor: Actor | null, action: Action): Actor {
  if (!actor) throw new HttpError(401, "unauthenticated", "Sign in first.");
  if (!can(actor, action)) throw new HttpError(403, "forbidden", "Your role does not allow this.");
  return actor;
}
