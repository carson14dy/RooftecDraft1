import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";

import { AddSectionForm } from "../components/measurements/MeasureForm";
import { pitchLabelText, SYSTEM_LABELS } from "../components/measurements/view";
import { Icon } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { ProjectCrew } from "../components/ProjectCrew";
import { addressOf, locationText, type PropertyDetail, type SectionSummary } from "../components/PropertyPanel";
import { Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";
import { api, ApiError } from "../lib/api";

export function meta() {
  return [{ title: "Property · Rooftec" }];
}

interface Source {
  id: string;
  kind: string;
  givenBy: string;
  claim: string | null;
  evidence: string | null;
}
interface Entry {
  id: string;
  year: string;
  work: string;
  detail: string | null;
  selected_source_id: string | null;
  selection_reason: string | null;
  revision: number;
  sources: Source[];
}

type FullProperty = Omit<PropertyDetail, "history"> & { history: Entry[] };

/** A section's pitch exactly as stored (never rounded), its label, and its conditions (S30). */
function sectionLine(r: SectionSummary): string {
  const pitch =
    r.pitch !== null
      ? `${r.pitch}/12`
      : r.pitchLow !== null && r.pitchHigh !== null
        ? `${r.pitchLow}–${r.pitchHigh}/12, top ${r.pitchHighInclusive === false ? "excluded" : "included"}`
        : "pitch unknown";
  const label = r.pitchLabel ? `, ${pitchLabelText(r.pitchLabel, r.pitchSource)}` : "";
  const conditions = [
    r.stories === null ? "stories not recorded" : `${r.stories} ${r.stories === 1 ? "story" : "stories"}`,
    r.layers === null ? "layers not recorded" : `${r.layers} ${r.layers === 1 ? "layer" : "layers"}`,
    r.system === null ? "system not recorded" : SYSTEM_LABELS[r.system],
  ].join(", ");
  return `${r.name} · ${pitch}${label} · ${conditions}${r.excluded ? ` · not in scope: ${r.exclusionReason ?? ""}` : ""}`;
}

/** One property: its location, structures and sections, projects, and roof history (T6, Dec. 9). */
export default function PropertyPage() {
  const { id = "" } = useParams();
  return (
    <Shell where="Property">
      {(me) => <Detail id={id} isOwner={me.role === "owner_admin"} canConfirm={me.role === "owner_admin" || (me.role === "estimator" && me.historyConfirmGrant === true)} />}
    </Shell>
  );
}

function Detail({ id, isOwner, canConfirm }: { id: string; isOwner: boolean; canConfirm: boolean }) {
  const [p, setP] = useState<FullProperty | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<FullProperty>("GET", `/api/properties/${id}`).then(setP).catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, [id]);
  useEffect(load, [load]);

  const act = (fn: () => Promise<unknown>) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setError(null);
    try {
      await fn();
      form.reset();
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That did not save.");
    }
  };
  const field = (e: FormEvent<HTMLFormElement>, name: string) => String(new FormData(e.currentTarget).get(name) ?? "").trim();

  const [addOpen, setAddOpen] = useState(false);
  const addFold = useRef<HTMLDetailsElement>(null);

  if (!p) {
    return (
      <main className="canvas">
        {error ? (
          <StatePanel kind="unavailable" icon="house" title="Property unavailable" message={error} actions={<Link className="btn" to="/map">Back to Maps</Link>} />
        ) : (
          <StatePanel kind="loading" message="Loading the property..." />
        )}
      </main>
    );
  }
  const evidence = p.history.reduce((n, h) => n + h.sources.length, 0);
  const multi = p.history.filter((h) => h.sources.length > 1);
  const chosen = multi.filter((h) => h.selected_source_id).length;
  const openProject = p.projects.find((x) => x.status === "open") ?? p.projects[0];
  // Roof age is never worked out from entered years: nothing here is confirmed, so it stays unknown and says why.
  const ageReason = p.history.length === 0 ? "No roof evidence on file" : "Entries are contractor-entered and not confirmed";
  return (
    <main className="canvas property-page">
      <div className="page">
        <PageHead
          crumbs={[{ label: "Maps", to: `/map?property=${p.id}` }, { typed: true, label: addressOf(p) }]}
          title={
            <span className="prop-title">
              <span className="icon-tile"><Icon name="house" /></span>
              <span data-testid="property-address" data-sh-nw>{addressOf(p)}</span>
            </span>
          }
          sub={locationText(p)}
          actions={isOwner && openProject ? <Link className="btn" to={`/projects/${openProject.id}`}>Open project</Link> : null}
        />
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div className="stat-row">
          <article className="stat">
            <span className="icon-tile"><Icon name="house" /></span>
            <div><p className="stat-label">Roof age</p><p className="stat-value">Unknown</p><p className="stat-note">{ageReason}</p></div>
          </article>
          <article className="stat">
            <span className="icon-tile"><Icon name="documents" /></span>
            <div><p className="stat-label">Evidence records</p><p className="stat-value">{evidence}</p></div>
          </article>
          <article className="stat">
            <span className="icon-tile"><Icon name="folder" /></span>
            <div><p className="stat-label">Related projects</p><p className="stat-value">{p.projects.length}</p></div>
          </article>
        </div>
        <div className="two-col">
          <div className="stack">
            <section className="panel" aria-labelledby="history-h">
              <header><div><h2 id="history-h">Roof history and evidence</h2><p>Contractor-entered, newest first. A missing permit never means no work.</p></div></header>
              <div className="stack">
                {p.history.length === 0 ? <p className="muted">No entries yet.</p> : null}
                <ol className="timeline">
                {p.history.map((h) => (
                  <li key={h.id} className="tl-item">
                  <article className="stack" style={{ gap: 8 }}>
                    <h3 className="tl-title"><span className="tl-date">{h.year.trim() || "Date unknown"}</span> · {h.work} {h.sources.length > 1 ? <span className="pill warn">Sources disagree</span> : null}</h3>
                    {h.detail ? <p>{h.detail}</p> : null}
                    <div className="claims">
                      {h.sources.map((s) => (
                        <div key={s.id} className={`claim${h.selected_source_id === s.id ? " picked" : ""}`}>
                          <b>{s.kind}{h.selected_source_id === s.id ? " · Selected" : ""}</b>
                          {s.claim ? <p>{s.claim}</p> : null}
                          <p className="muted">Source: {s.givenBy}{s.evidence ? ` · ${s.evidence}` : ""}</p>
                          {canConfirm && h.sources.length > 1 && h.selected_source_id !== s.id ? (
                            <form onSubmit={act(async () => {
                              const reason = window.prompt("Why this source? Both stay on file.") ?? "";
                              await api("POST", `/api/history/${h.id}/select`, { sourceId: s.id, reason, revision: h.revision });
                            })}>
                              <button className="btn" type="submit">Select this source</button>
                            </form>
                          ) : null}
                        </div>
                      ))}
                    </div>
                    {h.selection_reason ? <p className="muted">Reviewer's reason: {h.selection_reason}</p> : null}
                    {isOwner ? (
                    <details className="fold">
                      <summary><span className="btn-like">+ Add another source</span></summary>
                      <form className="form" onSubmit={(e) => act(() => api("POST", `/api/history/${h.id}/sources`, { kind: field(e, "kind"), givenBy: field(e, "givenBy"), claim: field(e, "claim") || undefined }))(e)}>
                        <input className="input" name="kind" aria-label="Another source: kind" placeholder="Another source, e.g. Rooftec inspection" required />
                        <div className="row2">
                          <input className="input" name="givenBy" aria-label="Given by" placeholder="Given by" required />
                          <input className="input" name="claim" aria-label="What it says" placeholder="What it says" />
                        </div>
                        <div><button className="btn" type="submit">Add source</button></div>
                      </form>
                    </details>
                    ) : null}
                  </article>
                  </li>
                ))}
                </ol>
                <div className="notice caution" role="note">
                  <Icon name="warning" size={24} />
                  <p>Roof age stays unknown until evidence is recorded and a reviewer confirms it. A missing permit never means no work.</p>
                </div>
                {isOwner ? (
                <details className="fold" ref={addFold} open={addOpen} onToggle={(e) => setAddOpen(e.currentTarget.open)}>
                  <summary><span className="btn-like">+ Add an entry</span></summary>
                <form id="add-entry" className="form" onSubmit={(e) => act(() => api("POST", `/api/properties/${p.id}/history`, {
                  year: field(e, "year"), work: field(e, "work"), detail: field(e, "detail") || undefined,
                  source: { kind: field(e, "kind"), givenBy: field(e, "givenBy"), claim: field(e, "claim") || undefined },
                }))(e)}>
                  <h3 style={{ fontSize: "var(--fs-body)" }}>Add an entry</h3>
                  <div className="row2">
                    <input className="input" name="year" aria-label="Year" placeholder="Year, e.g. 2009" inputMode="numeric" required />
                    <input className="input" name="work" aria-label="Work" placeholder="Work, e.g. Reroof" required />
                  </div>
                  <input className="input" name="detail" aria-label="Detail" placeholder="Detail" />
                  <div className="row2">
                    <input className="input" name="kind" aria-label="Source" placeholder="Source, e.g. Homeowner statement" required />
                    <input className="input" name="givenBy" aria-label="Source given by" placeholder="Given by" required />
                  </div>
                  <input className="input" name="claim" aria-label="Source says" placeholder="What the source says" />
                  <div><button className="btn primary" type="submit">Add entry</button></div>
                </form>
                </details>
                ) : null}
              </div>
            </section>
            <section className="panel" aria-labelledby="structures-h">
              <header><div><h2 id="structures-h">Structures and roof sections</h2></div></header>
              <div className="stack">
                {p.structures.map((s) => (
                  <div key={s.id} className="struct">
                    <b>{s.name} <span className="muted">({s.kind.replace("_", " ")})</span></b>
                    <ul className="section-lines">{s.sections.map((r) => <li key={r.id} className={r.excluded ? "muted" : undefined}>{sectionLine(r)}</li>)}</ul>
                    <details className="fold add-fold">
                      <summary><span className="btn-like">+ Add a section to {s.name}</span></summary>
                      <AddSectionForm structure={s} onDone={load} />
                    </details>
                  </div>
                ))}
                <form className="row2 struct-add" onSubmit={(e) => act(() => api("POST", `/api/properties/${p.id}/structures`, { name: field(e, "name"), kind: field(e, "kind") }))(e)}>
                  <input className="input" name="name" aria-label="New structure" placeholder="New structure, e.g. Detached garage" required />
                  <select className="input" name="kind" aria-label="Kind" defaultValue="house">
                    <option value="house">House</option>
                    <option value="detached_garage">Detached garage</option>
                    <option value="other">Other</option>
                  </select>
                  <button className="btn" type="submit">Add structure</button>
                </form>
              </div>
            </section>
          </div>
          <aside className="stack" aria-label="Evidence and projects">
            <section className="panel" aria-labelledby="evidence-h">
              <h2 id="evidence-h">Evidence review</h2>
              <dl className="kv">
                <div><dt>Evidence records</dt><dd>{evidence}</dd></div>
                <div><dt>Entries with several sources</dt><dd>{multi.length}</dd></div>
                <div><dt>Source selected</dt><dd>{multi.length ? `${chosen} of ${multi.length}` : "Not needed"}</dd></div>
                <div><dt>Verification</dt><dd>{evidence ? <span className="pill accent">Unverified</span> : <span className="unknown">No evidence yet</span>}</dd></div>
              </dl>
              {isOwner ? (
                <button className="btn primary wide" type="button" onClick={() => { setAddOpen(true); setTimeout(() => addFold.current?.scrollIntoView({ block: "center" }), 0); }}>
                  <Icon name="plus" size={20} />Add evidence
                </button>
              ) : null}
            </section>
            <section className="panel" aria-labelledby="projects-h">
              <h2 id="projects-h">Related projects</h2>
              {p.projects.length === 0 ? <p className="muted">No projects on this property yet.</p> : null}
              <ul className="rel-projects">
                {p.projects.map((x) => (
                  <li key={x.id}>
                    <div className="rel-head">
                      <span className="icon-tile sm"><Icon name="folder" size={22} /></span>
                      <div className="rel-text">
                        <b>{x.work_type}{x.repeat_of ? " (repeat)" : ""}</b>
                        <span>Status: {x.status}</span>
                        {x.next_action ? <span>{x.next_action} · due {x.next_action_due}</span> : null}
                      </div>
                    </div>
                    <div className="row-links">
                      {isOwner ? <Link className="text-link" to={`/projects/${x.id}`}>Open project <span aria-hidden="true">→</span></Link> : null}
                      <Link className="btn" to={`/projects/${x.id}/measurements`}>Measurements</Link>
                      <Link className="btn" to={`/projects/${x.id}/quote`}>Quote</Link>
                    </div>
                    {isOwner && x.status === "open" ? (
                      <div className="rel-crew">
                        <ProjectCrew projectId={x.id} />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
        <div className="notice info" role="note">
          <Icon name="info" size={24} />
          <p>Weather exposure is not confirmed roof damage. Conflicting records remain visible.</p>
        </div>
      </div>
    </main>
  );
}
