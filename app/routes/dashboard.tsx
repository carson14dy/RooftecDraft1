import { useOutletContext } from "react-router";

import { useViewer } from "../lib/viewer";
import { Dashboard } from "../pages/dashboard/Dashboard";
import type { Bag } from "../ui/runtime";
import page from "../styles/pages/Artboard-brj7.css?url";

// The Dashboard (A25a): the office layout's home page at /. Its three cards (the pipeline strip, Projects and Opportunity leads) read the
// real API; the other cards show their first-use state until A25b and A26 (app/pages/dashboard/bag.ts).
export function meta() {
  return [{ title: "Dashboard · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function DashboardRoute() {
  const office = useOutletContext<Bag>();
  const viewer = useViewer();
  return <Dashboard office={office} userId={viewer.userId} companyId={viewer.companyId} />;
}
