import { ReportsPage } from "../pages/reports/ReportsPage";
import reportsSheet from "../styles/pages/Reports.css?url";

// Reports and exports (A48b): the route holds the page's address, title and style sheet; the page is app/pages/reports/ReportsPage.tsx (A21's pattern).
// Who reaches it: the Owner and Admin draw the full board; a member with a stored Reports Read draws the Sales board; everyone else the refusal panel
// (the person's level is GET /api/me/access `may.reports`). Crew never reach the office layout.

export const links = () => [{ rel: "stylesheet", href: reportsSheet }];

export function meta() {
  return [{ title: "Reports and exports · Rooftec" }];
}

export default function ReportsRoute() {
  return <ReportsPage />;
}
