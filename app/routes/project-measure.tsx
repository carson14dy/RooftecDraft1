import { useParams } from "react-router";

import { useJobZone } from "../lib/job-zone";
import { useOffice } from "../shell/office-context";
import { useViewer } from "../lib/viewer";
import { Measure } from "../pages/project/measure/Measure";
import page from "../styles/pages/Project-Measure.css?url";

// The job's Measure tab (A30): the office layout's page at /projects/:id/measure, the project frame and the sections, edges, takeoff and
// inspection on the job's real data (app/pages/project/measure/). No text here: every word is the page's own (app/pages/project/measure/words.ts)
// so the word sweep of app/routes finds none.
export function meta() {
  return [{ title: "Project · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function ProjectMeasureRoute() {
  // The office layout hands { bag, m, …openers } (app/shell/office-context.ts); the page takes the frame bag, whose shell keys carry $link.
  const { bag: office } = useOffice();
  const viewer = useViewer();
  const { id = "" } = useParams();
  const zone = useJobZone(id, viewer.timeZone);
  return <Measure office={office} jobId={id} userId={viewer.userId} role={viewer.role} timeZone={zone} />;
}
