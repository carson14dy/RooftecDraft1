import { useOutletContext, useParams } from "react-router";

import { useViewer } from "../lib/viewer";
import { Payments } from "../pages/project/payments/Payments";
import type { Bag } from "../ui/runtime";
import page from "../styles/pages/Project-Payments.css?url";

// The job's Payments page on the new screen (A34c): the office layout's page at /projects/:id/payments-next, the project frame, the schedule, the ledger, the
// documents and the hand-overs on the job's real payments (app/pages/project/payments/). It is the test address of the new screen: the job's Payments tab
// (/projects/:id/payments) stays on the old screen until A34d switches it and removes this route. No text here: every word is the page's own
// (app/pages/project/payments/words.ts) so the word sweep of app/routes finds none.
export function meta() {
  return [{ title: "Payments · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function ProjectPaymentsNextRoute() {
  const office = useOutletContext<Bag>();
  const viewer = useViewer();
  const { id = "" } = useParams();
  return <Payments office={office} jobId={id} role={viewer.role} timeZone={viewer.timeZone} />;
}
