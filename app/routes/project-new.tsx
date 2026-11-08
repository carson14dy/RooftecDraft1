import { Link } from "react-router";

import { PageHead } from "../components/PageHead";
import { Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";

export function meta() {
  return [{ title: "New project · Rooftec" }];
}

/**
 * New project (template 27): built in stage 8 from the existing POST /api/projects.
 * Stage 0 of design draft 1 (Cream) registers the route so later stages have the file; until then it shows the
 * first-use state and the sidebar's right item, nothing more.
 */
export default function NewProjectPage() {
  return (
    <Shell where="New project">
      {() => (
        <main className="canvas">
          <PageHead crumbs={[{ label: "Pipeline", to: "/pipeline" }, { label: "New project" }]} title="New project" />
          <StatePanel
            kind="first-use"
            title="New project"
            message="Start a project from the map for now"
            actions={
              <Link className="btn" to="/map?new=1">
                Open Maps
              </Link>
            }
          />
        </main>
      )}
    </Shell>
  );
}
