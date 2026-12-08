import { type ReactNode, useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { Icon, type IconName } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { canReadPayments } from "../components/payments/PaymentsEntry";
import { plannedItem } from "../components/Planned";
import { ProjectTabs } from "../components/ProjectTabs";
import { type Me, Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";
import { api, ApiError } from "../lib/api";

export function meta() {
  return [{ title: "Project · Rooftec" }];
}

interface Stage {
  key: string;
  label: string;
  position: number;
  state: "not_started" | "in_progress" | "held" | "done";
  revision: number;
}
interface ProjectData {
  id: string;
  work_type: string;
  lead_source: string;
  status: string;
  accountable_user_id: string | null;
  next_action: string | null;
  next_action_due: string | null;
  address_line: string | null;
  unit: string | null;
  city: string | null;
  stages: Stage[];
}
interface Member {
  user_id: string;
  role: Me["role"];
  revoked_at: string | null;
}

const titleCase = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1).replaceAll("_", " ") : s);
const ROLE_NAME: Record<Me["role"], string> = { owner_admin: "Owner/Admin", project_manager: "Project manager", estimator: "Estimator", general_contractor: "General contractor", crew: "Crew" };
/** A stored date (YYYY-MM-DD) shown as a date with no time-zone shift, as the Pipeline list shows it. */
const dueDate = (due: string) => {
  const [y, m, d] = due.split("-").map(Number);
  return y && m && d ? new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : due;
};
const STATE_WORD: Record<Stage["state"], string> = { not_started: "Not started", in_progress: "In progress", held: "On hold", done: "Done" };

/**
 * The Project overview hub (template 10), built only from GET /api/projects/:id. It shows what is stored: each of the
 * eight stage statuses stands alone (CG1, invariant 10), nothing here is a figure, and what is not recorded says so.
 */
export default function ProjectPage() {
  const { id = "" } = useParams();
  return <Shell where="Project">{(me) => <Hub id={id} me={me} />}</Shell>;
}

type Load = { kind: "loading" } | { kind: "ready"; project: ProjectData } | { kind: "denied" } | { kind: "missing" } | { kind: "error"; message: string };

function Hub({ id, me }: { id: string; me: Me }) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [members, setMembers] = useState<Member[] | null>(null);

  useEffect(() => {
    let live = true;
    setLoad({ kind: "loading" });
    api<ProjectData>("GET", `/api/projects/${id}`)
      .then((project) => live && setLoad({ kind: "ready", project }))
      .catch((e) => {
        if (!live) return;
        if (e instanceof ApiError && e.status === 403) setLoad({ kind: "denied" });
        else if (e instanceof ApiError && e.status === 404) setLoad({ kind: "missing" });
        else setLoad({ kind: "error", message: e instanceof Error ? e.message : "Could not load." });
      });
    return () => {
      live = false;
    };
  }, [id]);

  // Only the Owner/Admin may read members; one request, to name the accountable person.
  useEffect(() => {
    if (me.role !== "owner_admin") return;
    let live = true;
    api<Member[]>("GET", "/api/members")
      .then((rows) => live && setMembers(rows))
      .catch(() => live && setMembers(null));
    return () => {
      live = false;
    };
  }, [me.role]);

  const back = me.role === "estimator" ? { to: "/map", label: "Back to Maps" } : { to: "/pipeline", label: "Back to Pipeline" };

  if (load.kind === "loading") {
    return (
      <main className="canvas">
        <StatePanel kind="loading" title="Loading" message="Loading the project..." />
      </main>
    );
  }
  if (load.kind === "denied") {
    return (
      <main className="canvas">
        <StatePanel
          kind="permission"
          headingLevel={1}
          title="Permission needed"
          message="Your role does not open the project overview."
          actions={
            <Link className="btn" to={back.to}>
              {back.label}
            </Link>
          }
        />
      </main>
    );
  }
  if (load.kind === "missing" || load.kind === "error") {
    return (
      <main className="canvas">
        <StatePanel
          kind="unavailable"
          headingLevel={1}
          icon="folder"
          title={load.kind === "missing" ? "Project not found" : "Could not load"}
          message={load.kind === "missing" ? "This project does not exist, or it belongs to another company." : load.message}
          actions={
            <Link className="btn" to={back.to}>
              {back.label}
            </Link>
          }
        />
      </main>
    );
  }

  const p = load.project;
  const address = p.address_line ? [p.address_line, p.unit].filter(Boolean).join(", ") : "Property without an address";
  const stages = [...p.stages].sort((a, b) => a.position - b.position);
  const current = stages.filter((s) => s.state === "in_progress");

  let person = "Not set";
  if (p.accountable_user_id) {
    if (p.accountable_user_id === me.userId) person = "You";
    else {
      const m = members?.find((x) => x.user_id === p.accountable_user_id && !x.revoked_at);
      person = m ? ROLE_NAME[m.role] : "Assigned";
    }
  }
  const money = canReadPayments(me);

  return (
    <main className="canvas">
      <div className="page hub-page">
        <PageHead
          crumbs={[{ label: "Pipeline", to: me.role === "estimator" ? undefined : "/pipeline" }, { typed: true, label: address }]}
          title={address}
          titleTyped
          sub={`${titleCase(p.work_type)} · ${titleCase(p.lead_source)}`}
        />
        <ProjectTabs projectId={p.id} current="overview" me={me} />

        <section className="panel hub-workflow" aria-labelledby="workflow-h">
          <header>
            <h2 id="workflow-h">Workflow</h2>
            <span className="muted hub-note">stage names proposed</span>
          </header>
          <ol className="tracker" data-testid="stage-tracker">
            {stages.map((s, i) => (
              <li key={s.key} className={`step ${s.state}${i > 0 && (s.state === "done" || s.state === "in_progress") ? " lit" : ""}`} data-stage={s.key} data-state={s.state}>
                <span className="dot" aria-hidden="true">
                  {s.state === "done" ? <Icon name="check" size={16} /> : s.state === "in_progress" ? <i /> : null}
                </span>
                <span className="step-text">
                  <span className="step-label">
                    {s.label}
                    <span className="visually-hidden">: {s.state === "in_progress" ? "current, in progress" : STATE_WORD[s.state].toLowerCase()}</span>
                  </span>
                  <span className="step-state" aria-hidden="true">
                    {STATE_WORD[s.state]}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </section>

        <div className="hub-stats">
          <Stat icon="clipboard" label="Current stage" testid="stat-stage" value={current.length ? current.map((s) => s.label).join(", ") : "Not set"} />
          <Stat
            icon="calendar"
            label="Next action"
            testid="stat-next"
            value={p.next_action?.trim() ? p.next_action : "Not set"}
            note={p.next_action_due ? `Due ${dueDate(p.next_action_due)}` : "Due date: unknown"}
          />
          <Stat icon="user" label="Accountable person" testid="stat-person" value={person} />
        </div>

        <section className="hub-workspace" aria-labelledby="workspace-h">
          <h2 id="workspace-h">Project workspace</h2>
          <div className="tiles">
            <Tile to={`/projects/${p.id}/measurements`} icon="map" title="Measurements" sub="Sections, pitch and area" />
            <Tile to={`/projects/${p.id}/quote`} icon="documents" title="Quote" sub="Versions and approval" />
            <Tile to={`/projects/${p.id}/agreement`} icon="clipboard" title="Agreement" sub="Documents and signing clocks" />
            {money ? <Tile to={`/projects/${p.id}/payments`} icon="bars" title="Payments" sub="The ledger and installments" /> : null}
            {(["inspection", "materials", "production", "closeout"] as const).map((key) => {
              const item = plannedItem(key)!;
              return <Tile key={key} to={`/planned/${key}`} icon={item.icon} title={item.label} sub="Not built yet" planned />;
            })}
          </div>
        </section>

        <div className="hub-stats hub-trio">
          <Stat icon="house" label="Physical work" value="Not recorded" note="T15" />
          <Stat icon="documents" label="Paperwork" value="Not recorded" note="T15" />
          <Stat icon="list" label="Balance" value="Not recorded" note="T15" />
        </div>
      </div>
    </main>
  );
}

function Stat({ icon, label, value, note, testid }: { icon: IconName; label: string; value: ReactNode; note?: string; testid?: string }) {
  return (
    <div className="hub-stat" data-testid={testid}>
      <span className="icon-tile">
        <Icon name={icon} />
      </span>
      <div className="hub-stat-text">
        <div className="stat-label">{label}</div>
        <div className="stat-value">{value}</div>
        {note ? <div className="stat-note">{note}</div> : null}
      </div>
    </div>
  );
}

function Tile({ to, icon, title, sub, planned }: { to: string; icon: IconName; title: string; sub: string; planned?: boolean }) {
  return (
    <Link to={to} className={`nav-tile${planned ? " planned" : ""}`} data-tile={to.split("/").pop()}>
      <span className="icon-tile sm">
        <Icon name={icon} />
      </span>
      <span className="tile-text">
        <span className="tile-title">{title}</span>
        <span className="tile-sub">{sub}</span>
      </span>
      {planned ? <span className="planned-chip">Planned</span> : null}
      <Icon name="chevronRight" size={20} className="tile-chevron" />
    </Link>
  );
}
