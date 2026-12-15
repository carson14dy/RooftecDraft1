import { redirect, type LoaderFunctionArgs } from "react-router";

// The old Measurements screen (/projects/:id/measurements) was retired in A30 T5; its place is the job's Measure tab. An old bookmark goes
// there with its query kept (owner 11, 2026-12-15; open-items "Owner: an A30 follow-up if wanted"). The office layout signs the visitor in
// and the Measure tab decides what they may see; this route only moves the address.
export function loader({ params, request }: LoaderFunctionArgs) {
  throw redirect(`/projects/${encodeURIComponent(params.id ?? "")}/measure` + new URL(request.url).search);
}

export default function ProjectMeasurementsRoute() {
  return null;
}
