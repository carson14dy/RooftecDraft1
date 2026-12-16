import { useParams } from "react-router";

import { useJobZone } from "../lib/job-zone";
import { useOffice } from "../shell/office-context";
import { useViewer } from "../lib/viewer";
import { Closeout } from "../pages/project/closeout/Closeout";
import page from "../styles/pages/Project-Closeout.css?url";

// The job's Closeout tab (A37): the office layout's page at /projects/:id/closeout, the project frame, the trio, the close gate, the checklist, the documents and the callbacks on
// the job's real closeout (app/pages/project/closeout/). No text here: every word is the page's own (app/pages/project/closeout/words.ts) so the word sweep of app/routes finds none.
export function meta() {
  return [{ title: "Closeout · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function ProjectCloseoutRoute() {
  // The office layout hands { bag, m, …openers } (app/shell/office-context.ts); the page takes the frame bag, whose shell keys carry $link.
  const { bag: office, m } = useOffice();
  const viewer = useViewer();
  const { id = "" } = useParams();
  const zone = useJobZone(id, viewer.timeZone);
  return <Closeout office={office} toast={m.toast} jobId={id} role={viewer.role} timeZone={zone} viewing={!!viewer.viewingAs} />;
}
