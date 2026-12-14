import type pg from "pg";

import type { ViewerRecord } from "../app/lib/viewer";
import type { Auth } from "./auth";
import { withTenant } from "./db";
import { isOwnerOnly, viewableMembers } from "./auth";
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
  const viewId = (found.session as { viewAsMembershipId?: string | null }).viewAsMembershipId;
  return withTenant(db, { companyId, userId }, async (c) => {
    const p = await readPerson(c, userId, companyId);
    if (!p) return null;
    // Owner-only mode: the same gate as resolveActor, on the real person, before any View as.
    if (isOwnerOnly(auth) && !p.isOwner) return null;
    const own = viewerRecordOf({ ...p, name: p.name || found.user.name || "" });
    if (p.role !== "owner_admin") return own;
    // View as (A16b): an Owner/Admin sees the people they may preview; while previewing, the record is the previewed person's own,
    // read the way that person's own session reads it (the same readPerson, in that person's tenant context).
    const people = await viewableMembers(c);
    const as = people.find((v) => v.id === viewId);
    const seen = as && (await withTenant(db, { companyId, userId: as.userId }, (c2) => readPerson(c2, as.userId, companyId)));
    if (seen) return { ...viewerRecordOf(seen), previewing: true };
    return { ...own, viewAsChoices: people.map((v) => ({ id: v.id, name: v.name, role: v.role })) };
  });
}
