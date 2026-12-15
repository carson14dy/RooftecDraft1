// A60c: the time zone a job's pages read dates in: the job's own (its area's, else the company's; `time_zone` on GET /api/projects/:id), else the viewer's, else the page's own literal.
// The job read is made once per job and kept for the session, so the nine job tabs share one answer between them.
import { useEffect, useState } from "react";

import { api } from "./api";

const cache = new Map<string, Promise<string | null>>();

const usable = (z: unknown): z is string => {
  if (typeof z !== "string" || !z) return false;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: z });
    return true;
  } catch {
    return false;
  }
};

/** The zone to read in: the job's when known and usable, else the viewer's (a zone the browser cannot use counts as unknown); undefined leaves the page's own fallback. */
export const pickZone = (job: string | null | undefined, viewer: string | undefined): string | undefined => (usable(job) ? job : usable(viewer) ? viewer : undefined);

/** The job's zone, or null when the read gave none or failed (a failure is not kept, so the next page tries again). */
export function jobZoneFor(jobId: string): Promise<string | null> {
  let p = cache.get(jobId);
  if (!p) {
    p = api<{ time_zone?: unknown }>("GET", `/api/projects/${jobId}`)
      .then((b) => (usable(b?.time_zone) ? b.time_zone : null))
      .catch(() => null);
    cache.set(jobId, p);
    void p.then((z) => z === null && cache.get(jobId) === p && cache.delete(jobId));
  }
  return p;
}

/** Test seam: forget every kept zone. */
export const forgetJobZones = (): void => cache.clear();

/** The zone a job page passes down: the viewer's until the job's arrives. */
export function useJobZone(jobId: string, viewerZone: string | undefined): string | undefined {
  const [got, setGot] = useState<{ id: string; zone: string } | null>(null);
  useEffect(() => {
    let live = true;
    void jobZoneFor(jobId).then((z) => live && z !== null && setGot({ id: jobId, zone: z }));
    return () => {
      live = false;
    };
  }, [jobId]);
  return pickZone(got?.id === jobId ? got.zone : null, viewerZone);
}
