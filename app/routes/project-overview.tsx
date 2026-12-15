import { useEffect, useState } from "react";
import { Navigate, useParams, useSearchParams } from "react-router";

import { api } from "../lib/api";
import { useJobZone } from "../lib/job-zone";
import { useViewer } from "../lib/viewer";
import { Overview } from "../pages/project/overview/Overview";
import { useOffice } from "../shell/office-context";
import page from "../styles/pages/Survey2-Project.css?url";

// The job's Overview (A28): the office layout's page at /projects/:id, the project frame and the Summary, Photos and History tabs on the
// job's real data (app/pages/project/overview/). The other job tabs are still the old screens (app/shell/ProjectFrame.tsx, projectTabHref).
// No text here: every word is the page's own (app/pages/project/overview/words.ts) so the word sweep of app/routes finds none.
export function meta() {
  return [{ title: "Project · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

// A29: a job in a lead step opens its Lead page (/projects/:id/lead, routes/project-lead.tsx), which has its own stylesheet. Any address with a `tab`
// (?tab=summary, photos, history) is the Overview, which is how the Overview of a lead job is reached. The step is read on the client; until it is, nothing is drawn.
const LEAD_STEPS = new Set(["opportunity-leads", "leads"]);

export default function ProjectOverviewRoute() {
  const { bag: office, openLogCall } = useOffice();
  const viewer = useViewer();
  const { id = "" } = useParams();
  const zone = useJobZone(id, viewer.timeZone);
  const [params] = useSearchParams();
  const wantsOverview = params.has("tab");
  const [step, setStep] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (wantsOverview) return undefined;
    const ctl = new AbortController();
    setStep(undefined);
    api<{ step?: { id?: string } }>("GET", `/api/projects/${id}/overview`, undefined, ctl.signal)
      .then((o) => setStep(o?.step?.id ?? null))
      .catch(() => !ctl.signal.aborted && setStep(null));
    return () => ctl.abort();
  }, [id, wantsOverview]);
  if (!wantsOverview && step === undefined) return null;
  if (!wantsOverview && step && LEAD_STEPS.has(step)) return <Navigate to={`/projects/${encodeURIComponent(id)}/lead`} replace />;
  return <Overview office={office} openLogCall={openLogCall} jobId={id} userId={viewer.userId} companyId={viewer.companyId} role={viewer.role} timeZone={zone} />;
}
