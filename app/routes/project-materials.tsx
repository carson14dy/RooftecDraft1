import { useParams } from "react-router";

import { useJobZone } from "../lib/job-zone";
import { useOffice } from "../shell/office-context";
import { useViewer } from "../lib/viewer";
import { Materials } from "../pages/project/materials/Materials";
import page from "../styles/pages/Project-Materials.css?url";

// The job's Materials tab (A35a): the office layout's page at /projects/:id/materials, the project frame and the pick list, the Order card and
// the other tabs on the job's real orders (app/pages/project/materials/). No text here: every word is the page's own
// (app/pages/project/materials/words.ts) so the word sweep of app/routes finds none.
export function meta() {
  return [{ title: "Materials · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function ProjectMaterialsRoute() {
  // The office layout hands { bag, m, …openers } (app/shell/office-context.ts); the page takes the frame bag, whose shell keys carry $link.
  const { bag: office, m } = useOffice();
  const viewer = useViewer();
  const { id = "" } = useParams();
  const zone = useJobZone(id, viewer.timeZone);
  return <Materials office={office} toast={m.toast} jobId={id} role={viewer.role} timeZone={zone} />;
}
