import { Link } from "react-router";

import { PageHead } from "../components/PageHead";
import { Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";

export function meta() {
  return [{ title: "Project · Rooftec" }];
}

/**
 * The Project overview hub (template 10): built in stage 7 from GET /api/projects/:id.
 * Stage 0 of design draft 1 (Cream) registers the route so later stages have the file; until then it shows the
 * first-use state and the sidebar's right item, nothing more.
 */
export default function ProjectPage() {
  return (
    <Shell where="Project">
      {() => (
        <main className="canvas">
          <PageHead crumbs={[{ label: "Pipeline", to: "/pipeline" }, { label: "Project" }]} title="Project" />
          <StatePanel
            kind="first-use"
            title="Project workspace"
            message="No overview yet"
            actions={
              <Link className="btn" to="/pipeline">
                Back to Pipeline
              </Link>
            }
          />
        </main>
      )}
    </Shell>
  );
}
