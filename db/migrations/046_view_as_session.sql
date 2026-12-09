-- 046: View as (A16b; plan 1.4). The Owner's read-only preview lives on the server's own session record, beside the active company
-- (activeCompanyId): the membership the Owner is previewing, or null. Better Auth keeps it (additionalFields, input: false), so the
-- browser cannot set it through any session endpoint; it is read with the session on every request, ends with the session, and the
-- server only honours it for an active Owner/Admin previewing an active Project manager, Sales or General contractor member of the
-- same company (server/auth.ts). The start and stop are audit rows written by the route (server/view-as.ts).
alter table auth_session add column "viewAsMembershipId" text;
