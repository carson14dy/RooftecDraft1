import { Link } from "react-router";

import { PageHead } from "../components/PageHead";
import { Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";

export function meta() {
  return [{ title: "All projects · Rooftec" }];
}

/**
 * The Pipeline list (template 2): built in stage 8 from GET /api/projects.
 * Stage 0 of design draft 1 (Cream) registers the route so later stages have the file; until then it shows the
 * first-use state and the sidebar's right item, nothing more.
 */
export default function PipelinePage() {
  return (
    <Shell where="Pipeline">
      {() => (
        <main className="canvas">
          <PageHead title="All projects" />
          <StatePanel
            kind="first-use"
            title="First project"
            message="No project list yet"
            actions={
              <Link className="btn" to="/map">
                Open Maps
              </Link>
            }
          />
        </main>
      )}
    </Shell>
  );
}
