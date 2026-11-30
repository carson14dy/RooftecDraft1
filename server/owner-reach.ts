import type pg from "pg";

/**
 * Whether the owner login can read every company's rows: a superuser or BYPASSRLS role. Every payment table forces row
 * level security with a tenant policy, so any other owner sees no rows without a company set (T14 review F11). The people
 * functions my_companies() and add_company() (migration 035, A13) are security definer and need the same reach.
 */
export async function ownerReadsAllCompanies(owner: pg.Pool): Promise<boolean> {
  const { rows } = await owner.query<{ ok: boolean }>("select rolsuper or rolbypassrls as ok from pg_roles where rolname = current_user");
  return rows[0]?.ok === true;
}
