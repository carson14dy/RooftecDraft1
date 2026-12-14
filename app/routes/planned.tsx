import { redirect, type LoaderFunctionArgs } from "react-router";

import { notFound } from "./not-found";

// The old Planned page is gone (Carson, 2026-12-14: no parked or "planned" pages for the Owner): every item that had one now redirects to its live
// page, so this route is redirect-only, outside every layout. An item with no row is answered 404 on the not-found page.
// A23: the old Calendar and Planner pages are the live Tools page now; A25a/A48b: Dashboard is / and Productivity is Reports.
// A51 step 1: the job tabs (A30 Measure and inspect, A35a Materials, A36a-1 Production, A37 Closeout) are live but need a job, so these
// addresses, which name none, go to the Pipeline (the rule newAddress keeps for a project link without a job); Documents is the Index's
// Documents tab (A47). Team is the live Team Hub (A45) and Aerial is the aerial photo view on Maps (A41b).
export const MOVED: Record<string, string> = {
  calendar: "/tools/cal",
  planner: "/tools/tasks",
  dashboard: "/",
  productivity: "/reports",
  inspection: "/pipeline",
  materials: "/pipeline",
  production: "/pipeline",
  closeout: "/pipeline",
  documents: "/index#tab=documents",
  team: "/team",
  aerial: "/maps",
};

export function loader({ params }: LoaderFunctionArgs) {
  const to = params.item && Object.hasOwn(MOVED, params.item) ? MOVED[params.item] : undefined;
  if (to) throw redirect(to);
  return notFound();
}

export { default, links, meta } from "./not-found";
