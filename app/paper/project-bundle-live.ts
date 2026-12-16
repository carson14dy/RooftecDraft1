// The Owner/Admin's "Download project bundle" control in Settings (Sample 7): the plain words. Live only.
// POST /api/bundles?scope=sample|all (server), Owner/Admin only; the answer is a zip attachment.

export const PB = {
  all: "All jobs",
  button: "Download project bundle",
  lead: "Download a zip of the jobs' records and files, to keep or to move.",
  sample: "Sample jobs",
  scopeLabel: "Which jobs",
} as const;

/** The form action for a scope: "sample" is the default, so anything else but "all" falls back to it. */
export function bundleAction(scope: string): string {
  return `/api/bundles?scope=${scope === "all" ? "all" : "sample"}`;
}
