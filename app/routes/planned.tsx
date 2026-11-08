import { Link, useParams } from "react-router";

import { Icon } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { backing, plannedItem } from "../components/Planned";
import { Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";

export function meta({ params }: { params: { item?: string } }) {
  const p = plannedItem(params.item);
  return [{ title: `${p ? p.label : "Not found"} · Rooftec` }];
}

/**
 * The one honest page behind each item Carson's templates show that Rooftec has not built (design-system.md 4.3): its
 * name, what it will hold, and the task that backs it, or "Not in the plan: Carson decides". No mock data, no empty
 * table and no control that looks usable.
 */
export default function PlannedPage() {
  const { item } = useParams();
  const p = plannedItem(item);
  return (
    <Shell where={p ? p.label : "Not found"}>
      {() => (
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
                  <Link className="text-link" to="/pipeline">
                    <Icon name="arrowLeft" size={20} />
                    Back to Pipeline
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
                <Link className="btn" to="/pipeline">
                  Back to Pipeline
                </Link>
              }
            />
          )}
        </main>
      )}
    </Shell>
  );
}
