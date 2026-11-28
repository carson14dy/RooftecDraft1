import type pg from "pg";

import type { ViewerRecord } from "../app/lib/viewer";
import type { Auth } from "./auth";
import type { Role } from "./authorize";
import { withTenant } from "./db";

/**
 * The signed-in person for the office layout (A4; app/routes/_office.tsx): their name, their membership role and the
 * company's display name, or null when the request has no session, no active company or no live membership. The same
 * reading as resolveActor (server/auth.ts): the company comes from the session, the role from the membership, inside
 * the tenant context, so row-level security answers only this company's rows (invariant 8). It changes nothing.
 */
export async function readViewer(auth: Auth, db: pg.Pool, headers: Headers): Promise<ViewerRecord | null> {
  const found = await auth.api.getSession({ headers });
  if (!found) return null;
  const userId = found.user.id;
  const companyId = (found.session as { activeCompanyId?: string | null }).activeCompanyId;
  if (!companyId) return null;
  return withTenant(db, { companyId, userId }, async (c) => {
    const m = await c.query<{ role: Role }>("select role from membership where user_id = app_user_id() and revoked_at is null");
    const co = await c.query<{ name: string }>("select name from company");
    const role = m.rows[0]?.role;
    const companyName = co.rows[0]?.name;
    return role && companyName ? { userId, name: found.user.name ?? "", role, companyName } : null;
  });
}
