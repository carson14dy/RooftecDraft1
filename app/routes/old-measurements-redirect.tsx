import { redirect, type LoaderFunctionArgs } from "react-router";

// The old Measurements screen (/projects/:id/measurements) was retired in A30 T5; its place is the job's Measure tab. An old bookmark goes
// there with its query kept (owner 11, 2026-12-15; open-items "Owner: an A30 follow-up if wanted"). The file is not named project-measurements:
// the A30 guard (tests/unit/a30-measure-writes.test.ts) keeps that old screen gone, and this is a redirect only. On the next hop the office layout
// sends a visitor who is not signed in to sign-in
// (React Router runs the layout and this loader together, and the deeper redirect wins); the target holds only the id typed, so nothing leaks.
export function loader({ params, request }: LoaderFunctionArgs) {
  throw redirect(`/projects/${encodeURIComponent(params.id ?? "")}/measure` + new URL(request.url).search);
}

export default function OldMeasurementsRedirect() {
  return null;
}
