import { useParams } from "react-router";

import { useJobZone } from "../lib/job-zone";
import { useOffice } from "../shell/office-context";
import { useViewer } from "../lib/viewer";
import { Production } from "../pages/project/production/Production";
import page from "../styles/pages/Project-Production.css?url";

// The job's Production tab (A36a-1): the office layout's page at /projects/:id/production, the project frame, the readiness card, the schedule, the work days, the crew and work order on
// the job's real reads (app/pages/project/production/). No text here: every word is the page's own (app/pages/project/production/words.ts) so the word sweep of app/routes finds none.
export function meta() {
  return [{ title: "Production · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function ProjectProductionRoute() {
  // The office layout hands { bag, m, …openers } (app/shell/office-context.ts); the page takes the frame bag, whose shell keys carry $link.
  const { bag: office, m } = useOffice();
  const viewer = useViewer();
  const { id = "" } = useParams();
  const zone = useJobZone(id, viewer.timeZone);
  return <Production office={office} toast={m.toast} jobId={id} role={viewer.role} timeZone={zone} />;
}
