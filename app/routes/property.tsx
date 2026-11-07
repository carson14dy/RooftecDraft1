import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { AddSectionForm } from "../components/measurements/MeasureForm";
import { pitchLabelText, SYSTEM_LABELS } from "../components/measurements/view";
import { ProjectCrew } from "../components/ProjectCrew";
import { addressOf, locationText, type PropertyDetail, type SectionSummary } from "../components/PropertyPanel";
import { Shell } from "../components/Shell";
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

  if (!p) return <main className="canvas">{error ? <p className="error" role="alert">{error}</p> : <p className="loading">Loading…</p>}</main>;
  return (
    <main className="canvas">
      <div className="page">
        <div className="crumbs"><Link to={`/map?property=${p.id}`}>Map</Link><span aria-hidden="true">/</span><span>{addressOf(p)}</span></div>
        <div className="title-row">
          <div>
            <h1>{addressOf(p)}</h1>
            <p className="sub">{locationText(p)}</p>
          </div>
        </div>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div className="two-col">
          <div className="stack">
            <section className="panel" aria-labelledby="history-h">
              <header><div><h2 id="history-h">Roof history</h2><p>Contractor-entered, newest first. A missing permit never means no work.</p></div></header>
              <div className="stack">
                {p.history.length === 0 ? <p className="muted">No entries yet.</p> : null}
                {p.history.map((h) => (
                  <article key={h.id} className="stack" style={{ gap: 8 }}>
                    <h3 style={{ fontSize: "var(--fs-body)" }}>{h.year} · {h.work} {h.sources.length > 1 ? <span className="pill warn">Sources disagree</span> : null}</h3>
                    {h.detail ? <p>{h.detail}</p> : null}
                    <div className="claims">
                      {h.sources.map((s) => (
                        <div key={s.id} className={`claim${h.selected_source_id === s.id ? " picked" : ""}`}>
                          <b>{s.kind}{h.selected_source_id === s.id ? " · Selected" : ""}</b>
                          {s.claim ? <p>{s.claim}</p> : null}
                          <p className="muted">{s.givenBy}{s.evidence ? ` · ${s.evidence}` : ""}</p>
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
                    <form className="row2" onSubmit={(e) => act(() => api("POST", `/api/history/${h.id}/sources`, { kind: field(e, "kind"), givenBy: field(e, "givenBy"), claim: field(e, "claim") || undefined }))(e)}>
                      <input className="input" name="kind" aria-label="Another source: kind" placeholder="Another source, e.g. Rooftec inspection" required />
                      <input className="input" name="givenBy" aria-label="Given by" placeholder="Given by" required />
                      <input className="input" name="claim" aria-label="What it says" placeholder="What it says" />
                      <button className="btn" type="submit">Add source</button>
                    </form>
                    ) : null}
                  </article>
                ))}
                {isOwner ? (
                <form className="form" onSubmit={(e) => act(() => api("POST", `/api/properties/${p.id}/history`, {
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
                  <button className="btn primary" type="submit">Add entry</button>
                </form>
                ) : null}
              </div>
            </section>
          </div>
          <aside className="stack" aria-label="Structures and projects">
            <section>
              <h2 className="rail-head">Structures and roof sections</h2>
              <div className="panel stack">
                {p.structures.map((s) => (
                  <div key={s.id} className="stack" style={{ gap: 8 }}>
                    <b>{s.name} <span className="muted">({s.kind.replace("_", " ")})</span></b>
                    <ul className="section-lines">{s.sections.map((r) => <li key={r.id} className={r.excluded ? "muted" : undefined}>{sectionLine(r)}</li>)}</ul>
                    <details className="fold add-fold">
                      <summary><span className="btn-like">+ Add a section to {s.name}</span></summary>
                      <AddSectionForm structure={s} onDone={load} />
                    </details>
                  </div>
                ))}
                <form className="row2" onSubmit={(e) => act(() => api("POST", `/api/properties/${p.id}/structures`, { name: field(e, "name"), kind: field(e, "kind") }))(e)}>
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
            <section>
              <h2 className="rail-head">Projects</h2>
              <div className="panel rows">
                {p.projects.map((x) => (
                  <div className="row" key={x.id}>
                    <b>{x.work_type}{x.repeat_of ? " (repeat)" : ""}</b>
                    <span className="r">{x.status}</span>
                    {x.next_action ? <p>{x.next_action} · due {x.next_action_due}</p> : null}
                    <div className="row-links">
                      <Link className="btn" to={`/projects/${x.id}/measurements`}>Measurements</Link>
                      <Link className="btn" to={`/projects/${x.id}/quote`}>Quote</Link>
                    </div>
                    {isOwner && x.status === "open" ? (
                      <div style={{ gridColumn: "1 / -1", marginTop: 8 }}>
                        <ProjectCrew projectId={x.id} />
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
