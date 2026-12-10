import { useViewer } from "../lib/viewer";
import { Pipeline } from "../pages/pipeline/Pipeline";
import page from "../styles/pages/Pipeline.css?url";

// The Pipeline (A27a): the office layout's page at /pipeline. The stage strip, the filters, the sorts and the jobs list read GET /api/pipeline
// (server/pipeline.ts); the board, the lead work list, the row menu and the Archive are A27b's. The page reads the shell's values from useOffice().
// Who reaches it: every office role with project.read. Sales (stored as estimator) open on Mine and see no amount on a job that is not theirs;
// the General contractor sees every job with no amount (the API strips them per job). A 403 is the page's permission panel.
export function meta() {
  return [{ title: "Pipeline · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function PipelineRoute() {
  const viewer = useViewer();
  return <Pipeline who={{ userId: viewer.userId, companyId: viewer.companyId, role: viewer.role, initials: viewer.initials, timeZone: viewer.timeZone }} />;
}
