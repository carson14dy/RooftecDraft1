import { useOutletContext, useParams } from "react-router";

import { useViewer } from "../lib/viewer";
import { Overview } from "../pages/project/overview/Overview";
import type { Bag } from "../ui/runtime";
import page from "../styles/pages/Survey2-Project.css?url";

// The job's Overview (A28): the office layout's page at /projects/:id, the project frame and the Summary, Photos and History tabs on the
// job's real data (app/pages/project/overview/). The other job tabs are still the old screens (app/shell/ProjectFrame.tsx, projectTabHref).
// No text here: every word is the page's own (app/pages/project/overview/words.ts) so the word sweep of app/routes finds none.
export function meta() {
  return [{ title: "Project · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function ProjectOverviewRoute() {
  const office = useOutletContext<Bag>();
  const viewer = useViewer();
  const { id = "" } = useParams();
  return <Overview office={office} jobId={id} userId={viewer.userId} role={viewer.role} timeZone={viewer.timeZone} />;
}
