import { LEAD_SOURCES, WORK_TYPES } from "@rooftec/domain";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { PageHead } from "../components/PageHead";
import { Icon } from "../components/Icon";
import { type Me, Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";
import { api, ApiError } from "../lib/api";

export function meta() {
  return [{ title: "Pipeline · Rooftec" }];
}

interface ProjectRow {
  id: string;
  address_line: string | null;
  unit: string | null;
  city: string | null;
  work_type: keyof typeof WORK_TYPES;
  lead_source: keyof typeof LEAD_SOURCES;
  lead_source_other: string | null;
  accountable_user_id: string | null;
  next_action: string | null;
  next_action_due: string | null;
}
interface Member {
  user_id: string;
  role: Me["role"];
  revoked_at: string | null;
}

const ROLE: Record<Me["role"], string> = { owner_admin: "Owner/Admin", project_manager: "Project manager", estimator: "Estimator", general_contractor: "General contractor", crew: "Crew" };
const addressOf = (p: ProjectRow) => (p.address_line ? `${p.address_line}${p.unit ? `, ${p.unit}` : ""}` : "Pinned property");
const sourceOf = (p: ProjectRow) =>
  p.lead_source === "other" && p.lead_source_other ? `Other: ${p.lead_source_other}` : (LEAD_SOURCES[p.lead_source] ?? String(p.lead_source));

/** A stored date (YYYY-MM-DD) as a date, with no time-zone shift. A missing one is unknown, never a made-up date. */
function dueText(due: string | null) {
  if (!due) return <span className="unknown">unknown</span>;
  const [y, m, d] = due.split("-").map(Number);
  if (!y || !m || !d) return <span className="unknown">unknown</span>;
  return <time dateTime={due}>{new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}</time>;
}

/**
 * The Pipeline list (template 2): the open projects from GET /api/projects as a table on a desk and a list on a phone.
 * The stage, a board, counts and the later-stage strip are not here: the list answer has no stage and no rule for
 * "needs attention", and no request is made per row. The accountable person shows as "You", the member's role (one
 * GET /api/members for Owner/Admin, which carries no names), or "Assigned"; none stored reads "Not set".
 */
export default function PipelinePage() {
  return (
    <Shell where="Pipeline">{(me) => <Pipeline me={me} />}</Shell>
  );
}

function Pipeline({ me }: { me: Me }) {
  const [rows, setRows] = useState<ProjectRow[] | null>(null);
  const [roles, setRoles] = useState<Map<string, Me["role"]>>(new Map());
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (me.role === "estimator") return;
    let alive = true;
    setError(null);
    api<ProjectRow[]>("GET", "/api/projects")
      .then((r) => alive && setRows(r))
      .catch((e) => alive && setError(e));
    if (me.role === "owner_admin") {
      api<Member[]>("GET", "/api/members")
        .then((m) => alive && setRoles(new Map(m.filter((x) => !x.revoked_at).map((x) => [x.user_id, x.role]))))
        .catch(() => undefined);
    }
    return () => {
      alive = false;
    };
  }, [me.role, tries]);

  const head = (
    <PageHead
      title="Projects at a glance"
      sub="One property. One project folder."
      actions={null}
    />
  );
  const forbidden = me.role === "estimator" || (error instanceof ApiError && error.status === 403);
  if (forbidden) {
    return (
      <main className="canvas">
        {head}
        <StatePanel kind="permission" title="Pipeline" message="The project list is for owners" actions={<Link className="btn" to="/map">Back to Maps</Link>} />
      </main>
    );
  }
  if (error) {
    return (
      <main className="canvas">
        {head}
        <StatePanel
          kind="unavailable"
          icon="kanban"
          title="Project list unavailable"
          message="The project list could not be loaded."
          actions={<button className="btn" type="button" onClick={() => setTries((n) => n + 1)}>Retry</button>}
        />
      </main>
    );
  }
  if (!rows) {
    return (
      <main className="canvas">
        {head}
        <StatePanel kind="loading" />
      </main>
    );
  }
  if (rows.length === 0) {
    return (
      <main className="canvas">
        {head}
        <StatePanel
          kind="first-use"
          title="First project"
          message="No projects yet"
          actions={
            <Link className="btn primary" to="/projects/new">
              <Icon name="plus" size={20} /> Project
            </Link>
          }
        />
      </main>
    );
  }

  const who = (p: ProjectRow) =>
    !p.accountable_user_id ? <span className="unknown">Not set</span> : p.accountable_user_id === me.userId ? "You" : roles.has(p.accountable_user_id) ? ROLE[roles.get(p.accountable_user_id)!] : "Assigned";
  return (
    <main className="canvas">
      {head}
      <section className="panel pl-panel" aria-labelledby="pl-h">
        <header>
          <h2 id="pl-h">All projects</h2>
        </header>
        <div className="table-wrap pl-table">
          <table>
            <caption className="visually-hidden">Open projects</caption>
            <thead>
              <tr>
                <th scope="col">Address</th>
                <th scope="col">Next action</th>
                <th scope="col">Due</th>
                <th scope="col">Lead source</th>
                <th scope="col">Accountable</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} data-testid="pipeline-row">
                  <td>
                    <Link className="pl-link" to={`/projects/${p.id}`}>
                      <b data-sh-nw={p.address_line ? "" : undefined}>{addressOf(p)}</b>
                      <span className="sub">{WORK_TYPES[p.work_type] ?? p.work_type}</span>
                    </Link>
                  </td>
                  <td data-sh-nw={p.next_action ? "" : undefined}>{p.next_action ?? <span className="unknown">unknown</span>}</td>
                  <td>{dueText(p.next_action_due)}</td>
                  <td>{sourceOf(p)}</td>
                  <td>{who(p)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="pl-cards" aria-label="Open projects">
          {rows.map((p) => (
            <li key={p.id} data-testid="pipeline-card">
              <Link className="pl-link" to={`/projects/${p.id}`}>
                <b data-sh-nw={p.address_line ? "" : undefined}>{addressOf(p)}</b>
                <span className="sub">{WORK_TYPES[p.work_type] ?? p.work_type}</span>
              </Link>
              <dl>
                <div><dt>Next action</dt><dd>{p.next_action ?? <span className="unknown">unknown</span>}</dd></div>
                <div><dt>Due</dt><dd>{dueText(p.next_action_due)}</dd></div>
                <div><dt>Lead source</dt><dd>{sourceOf(p)}</dd></div>
                <div><dt>Accountable</dt><dd>{who(p)}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
