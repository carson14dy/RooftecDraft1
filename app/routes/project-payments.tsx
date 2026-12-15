import { useParams } from "react-router";

import { useJobZone } from "../lib/job-zone";
import { useOffice } from "../shell/office-context";
import { useViewer } from "../lib/viewer";
import { Payments } from "../pages/project/payments/Payments";
import page from "../styles/pages/Project-Payments.css?url";

// The job's Payments page (A34c, A34d2): the office layout's page at /projects/:id/payments, the project frame, the schedule, the ledger, the
// documents and the hand-overs on the job's real payments (app/pages/project/payments/). No text here: every word is the page's own
// (app/pages/project/payments/words.ts) so the word sweep of app/routes finds none.
export function meta() {
  return [{ title: "Payments · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function ProjectPaymentsRoute() {
  // The office layout hands { bag, m, …openers } (app/shell/office-context.ts); the page takes the frame bag, whose shell keys carry $link.
  const { bag: office, m } = useOffice();
  const viewer = useViewer();
  const { id = "" } = useParams();
  const zone = useJobZone(id, viewer.timeZone);
  return <Payments office={office} toast={m.toast} jobId={id} role={viewer.role} timeZone={zone} />;
}
