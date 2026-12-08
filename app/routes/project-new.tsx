import { Link, useNavigate } from "react-router";

import { NewProjectForm } from "../components/NewLeadForm";
import { PageHead } from "../components/PageHead";
import { Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";

export function meta() {
  return [{ title: "New project · Rooftec" }];
}

const ROLE_LABEL = { owner_admin: "Owner/Admin", project_manager: "Project manager", estimator: "Estimator", general_contractor: "General contractor", crew: "Crew" } as const;

/**
 * New project (template 27): the "+ Project" target. It sends what the map's New lead form sends (POST /api/projects,
 * idempotent) and then opens the project. There is no draft project in the plan, so there is no "Save draft".
 * An Estimator has no project.read or project.manage: the page says so and points back to Maps.
 */
export default function NewProjectPage() {
  const navigate = useNavigate();
  return (
    <Shell where="New project">
      {(me) => (
        <main className="canvas">
          <PageHead crumbs={[{ label: "Pipeline", to: "/pipeline" }, { label: "Create project" }]} title="Create a project" sub="Keep every job connected to its property record." />
          {me.role === "owner_admin" ? (
            <NewProjectForm userId={me.userId} roleLabel={ROLE_LABEL[me.role]} onCreated={(id) => navigate(`/projects/${id}`)} />
          ) : (
            <StatePanel kind="permission" title="New project" message="Starting a project is for owners" actions={<Link className="btn" to="/map">Back to Maps</Link>} />
          )}
        </main>
      )}
    </Shell>
  );
}
