import { useOutletContext, useParams } from "react-router";

import { useJobZone } from "../lib/job-zone";
import { useViewer } from "../lib/viewer";
import { Agreement } from "../pages/project/agreement/Agreement";
import type { Bag } from "../ui/runtime";
import page from "../styles/pages/Project-Agreement.css?url";

// The job's Agreement page (A33c2): the office layout's page at /projects/:id/agreement, the project frame, the signing flow and the agreement record on the job's real agreement
// (app/pages/project/agreement/). No text here: every word is the page's own (app/pages/project/agreement/words.ts)
// so the word sweep of app/routes finds none.
export function meta() {
  return [{ title: "Agreement · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function ProjectAgreementRoute() {
  const office = useOutletContext<Bag>();
  const viewer = useViewer();
  const { id = "" } = useParams();
  const zone = useJobZone(id, viewer.timeZone);
  return <Agreement office={office} jobId={id} role={viewer.role} timeZone={zone} />;
}
