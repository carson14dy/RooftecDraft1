import { useParams } from "react-router";

import { useOffice } from "../shell/office-context";

import { useJobZone } from "../lib/job-zone";
import { useViewer } from "../lib/viewer";
import { Lead } from "../pages/project/lead/Lead";
import page from "../styles/pages/Project-Lead.css?url";

// The lead step of a job (A29): the office layout's page at /projects/:id/lead, the project frame and the lead on the job's real data
// (app/pages/project/lead/). /projects/:id sends a job in a lead step here (routes/project-overview.tsx). No text here: every word is the page's own
// (app/pages/project/lead/words.ts) so the word sweep of app/routes finds none. Its own stylesheet: the Overview's has rules of the same names.
export function meta() {
  return [{ title: "Lead · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function ProjectLeadRoute() {
  const { bag: office, m, openLogCall } = useOffice();
  const viewer = useViewer();
  const { id = "" } = useParams();
  const zone = useJobZone(id, viewer.timeZone);
  return <Lead office={office} toast={(text) => m.toast.show(text)} openLogCall={openLogCall} jobId={id} userId={viewer.userId} role={viewer.role} timeZone={zone} viewing={viewer.viewingAs !== null} />;
}
