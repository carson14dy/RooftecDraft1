import { Link, redirect, useParams, type LoaderFunctionArgs } from "react-router";

import { Icon } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { backing, plannedItem } from "../components/Planned";
import { type Me, Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";

// A23: the old Calendar and Planner pages are the live Tools page now; A25a/A48b: Dashboard is / and Productivity is Reports.
// A51 step 1: the job tabs (A30 Measure and inspect, A35a Materials, A36a-1 Production, A37 Closeout) are live but need a job, so these
// addresses, which name none, go to the Pipeline (the rule newAddress keeps for a project link without a job); Documents is the Index's
// Documents tab (A47). Aerial (no live page) and Team (A46, A44b, parked) stay Planned pages.
export const MOVED: Record<string, string> = {
  calendar: "/tools/cal",
  planner: "/tools/tasks",
  dashboard: "/",
  productivity: "/reports",
  inspection: "/pipeline",
  materials: "/pipeline",
  production: "/pipeline",
  closeout: "/pipeline",
  documents: "/index#tab=documents",
};

export function loader({ params }: LoaderFunctionArgs) {
  const to = params.item ? MOVED[params.item] : undefined;
  if (to) throw redirect(to);
  return null;
}

export function meta({ params }: { params: { item?: string } }) {
  const p = plannedItem(params.item);
  return [{ title: `${p ? p.label : "Not found"} · Rooftec` }];
}

/**
 * The one honest page behind each item Carson's templates show that Rooftec has not built (design-system.md 4.3): its
 * name, what it will hold, and the task that backs it, or "Not in the plan: Carson decides". No mock data, no empty
 * table and no control that looks usable.
 */
/** Where "Back" leads: the office home for Owner/Admin, the map for an Estimator (Pipeline is Owner/Admin-only). */
const homeOf = (me: Me): string => (me.role === "estimator" ? "/maps" : "/pipeline");
const homeNameOf = (me: Me): string => (me.role === "estimator" ? "Maps" : "Pipeline");

export default function PlannedPage() {
  const { item } = useParams();
  const p = plannedItem(item);
  return (
    <Shell where={p ? p.label : "Not found"}>
      {(me) => (
        <main className="canvas planned-page">
          {p ? (
            <>
              <PageHead title={p.label} sub="Planned: not built yet" />
              <section className="panel planned-card" aria-labelledby="planned-what">
                <span className="icon-tile">
                  <Icon name={p.icon} />
                </span>
                <div className="planned-text">
                  <h2 id="planned-what">What it will hold</h2>
                  <p>{p.holds}</p>
                  <p className="planned-task" data-testid="planned-task">
                    <span className="pill">{backing(p)}</span>
                  </p>
                  <p className="muted">{p.note}</p>
                  <Link className="text-link" to={homeOf(me)} data-testid="planned-back">
                    <Icon name="arrowLeft" size={20} />
                    Back to {homeNameOf(me)}
                  </Link>
                </div>
              </section>
            </>
          ) : (
            <StatePanel
              kind="unavailable"
              icon="list"
              headingLevel={1}
              title="Not found"
              message="There is no planned item with this name."
              actions={
                <Link className="btn" to={homeOf(me)} data-testid="planned-back">
                  Back to {homeNameOf(me)}
                </Link>
              }
            />
          )}
        </main>
      )}
    </Shell>
  );
}
