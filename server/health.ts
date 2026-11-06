export interface Queryable {
  query(sql: string): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface Health {
  status: "ok";
  db: "ok" | "not configured" | "unavailable";
  postgis: string | null;
}

/**
 * Reports whether the database answers and PostGIS is installed. The server is
 * up whenever this runs, so `status` is always "ok"; `db` carries the database state.
 */
export async function checkHealth(db: Queryable | null): Promise<Health> {
  if (!db) return { status: "ok", db: "not configured", postgis: null };
  try {
    const { rows } = await db.query("select postgis_lib_version() as postgis");
    const version = rows[0]?.postgis;
    return { status: "ok", db: "ok", postgis: typeof version === "string" ? version : null };
  } catch {
    return { status: "ok", db: "unavailable", postgis: null };
  }
}
