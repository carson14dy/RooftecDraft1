// Where a signed-in person lands (A24). The old screens' map, kept: Crew work from the crew phone, an Estimator opens Maps
// (the project list is for owners), everyone else the Pipeline. One place, read by the index page and by sign-in.

/** The page a role opens first. */
export function landingFor(role: string | undefined): string {
  return role === "crew" ? "/crew" : role === "estimator" ? "/map" : "/pipeline";
}

/** `?next=` only when it is a path on this app: one slash, never `//host` or a backslash trick. */
export function safeNext(next: string | null | undefined): string | null {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : null;
}
