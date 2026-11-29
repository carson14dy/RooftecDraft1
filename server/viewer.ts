import type pg from "pg";

import type { ViewerRecord } from "../app/lib/viewer";
import type { Auth } from "./auth";
import { withTenant } from "./db";
import { readPerson, viewerRecordOf } from "./people";

/**
 * The signed-in person for the office layout (A4, A13; app/routes/_office.tsx): their name, membership role and language,
 * the company's display name and revision, their team, and the companies and teams the shell's switchers list, or null
 * when the request has no session, no active company or no live membership. One read inside one tenant transaction
 * (server/people.ts, readPerson): the company comes from the session, the role from the membership, so row-level security
 * answers only this company's rows (invariant 8). It changes nothing.
 */
export async function readViewer(auth: Auth, db: pg.Pool, headers: Headers): Promise<ViewerRecord | null> {
  const found = await auth.api.getSession({ headers });
  if (!found) return null;
  const userId = found.user.id;
  const companyId = (found.session as { activeCompanyId?: string | null }).activeCompanyId;
  if (!companyId) return null;
  return withTenant(db, { companyId, userId }, async (c) => {
    const p = await readPerson(c, userId, companyId);
    return p ? viewerRecordOf({ ...p, name: p.name || found.user.name || "" }) : null;
  });
}
