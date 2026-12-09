import { useOutletContext } from "react-router";

import { useViewer } from "../lib/viewer";
import { Dashboard } from "../pages/dashboard/Dashboard";
import type { Bag } from "../ui/runtime";
import page from "../styles/pages/Artboard-brj7.css?url";

// The Dashboard (A25a): the office layout's home page at /. Its three cards (the pipeline strip, Projects and Opportunity leads) read the
// real API; the other cards show their first-use state until A25b and A26 (app/pages/dashboard/bag.ts).
// Who reaches it: Crew never (the office layout sends them to /crew) and Sales go on to /map (A24's landing, a recorded reading: the Dashboard is the
// Owner's view). The General contractor does reach it: the role holds project.read (the Pipeline's read cell), so the strip and Projects answer 200
// (a job's amounts left out) and only Opportunity leads, which needs lead.create, answers 403 and is left off the page (bag.ts, pgMapOn).
export function meta() {
  return [{ title: "Dashboard · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function DashboardRoute() {
  const office = useOutletContext<Bag>();
  const viewer = useViewer();
  return <Dashboard office={office} userId={viewer.userId} companyId={viewer.companyId} timeZone={viewer.timeZone} />;
}
