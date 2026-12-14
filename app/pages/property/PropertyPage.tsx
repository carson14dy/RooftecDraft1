import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";

import { api, ApiError, newKey } from "../../lib/api";
import { useViewer } from "../../lib/viewer";
import {
  addressOf, ageReason, entryBody, evidenceCounts, LAYERS, locationText, ROOF_SYSTEMS, sectionBody, sectionFacts, type SectionFields, selectBody, sourceBody, STORIES,
  structureKindText, SYSTEM_LABELS, type Entry, type Fact, type Property,
} from "./values";

// One property on the new frame (owner-map part 1, 2026-12-14): its location, structures and sections, roof history with its sources, and related jobs.
// A plain kit-class page in the office layout (the maps-credits precedent): no artboard draws it. Everything it shows is the Owner's; the controls
// are drawn for the Owner/Admin only and the server keeps its own role checks. Fixed words are in the word files (app.* rows); typed values (an
// address, a year, a claim, a name) are marked data-sh-nw so the word walk leaves them as typed.

/** What the page's forms do. Each answers whether it saved, so a form clears only when it did. */
export interface Actions {
  addEntry(f: FormData): Promise<boolean>;
  addSource(entryId: string, f: FormData): Promise<boolean>;
  selectSource(entry: Entry, sourceId: string, f: FormData): Promise<boolean>;
  addStructure(f: FormData): Promise<boolean>;
  addSection(structureId: string, key: string, f: SectionFields): Promise<boolean>;
}

const submit = (fn: (f: FormData) => Promise<boolean>) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const form = e.currentTarget;
  void fn(new FormData(form)).then((saved) => {
    if (saved) form.reset();
  });
};

const Val = ({ children }: { children: string }) => <span data-sh-nw="">{children}</span>;
const Facts = ({ facts }: { facts: Fact[] }) => (
  <>
    {facts.map((x, i) => (
      <span key={i}>
        {i ? " · " : ""}
        {x.typed ? <Val>{x.text}</Val> : x.text}
      </span>
    ))}
  </>
);

export function PropertyView({ p, owner, error, addOpen, setAddOpen, act }: { p: Property; owner: boolean; error: string | null; addOpen: boolean; setAddOpen: (open: boolean) => void; act: Actions }) {
  const { evidence, several, selected } = evidenceCounts(p.history);
  const openProject = p.projects.find((x) => x.status === "open") ?? p.projects[0];
  return (
    <div className="kit-fr" data-sh-words="">
      <nav className="kit-crumb" aria-label="Breadcrumb">
        <a href={`/maps#property=${p.id}`}>Maps</a>
        <span aria-current="page"><Val>{addressOf(p)}</Val></span>
      </nav>
      <div className="kit-fr-hd">
        <div className="kit-fr-t">
          <h1 id="pg-h1" tabIndex={-1} data-testid="property-address" data-sh-nw="">{addressOf(p)}</h1>
          <p>{locationText(p)}</p>
        </div>
        {owner && openProject ? (
          <div className="kit-row"><Link className="kit-act" to={`/projects/${openProject.id}`}>Open project</Link></div>
        ) : null}
      </div>
      {error ? <p className="kit-p" role="alert"><Val>{error}</Val></p> : null}
      <dl className="kit-dl" aria-label="Roof age and evidence">
        <div><dt>Roof age</dt><dd>Unknown</dd></div>
        <div><dt>Why</dt><dd>{ageReason(p.history.length)}</dd></div>
        <div><dt>Evidence records</dt><dd><Val>{String(evidence)}</Val></dd></div>
        <div><dt>Related projects</dt><dd><Val>{String(p.projects.length)}</Val></dd></div>
        <div><dt>Entries with several sources</dt><dd><Val>{String(several)}</Val></dd></div>
        <div><dt>Source selected</dt><dd>{selected}</dd></div>
        <div><dt>Verification</dt><dd>{evidence ? "Unverified" : "No evidence yet"}</dd></div>
      </dl>

      <section aria-labelledby="history-h" className="kit-form">
        <h2 id="history-h" className="kit-h3">Roof history and evidence</h2>
        <p className="kit-p">Contractor-entered, newest first. A missing permit never means no work.</p>
        {p.history.length === 0 ? <p className="kit-p">No entries yet.</p> : null}
        <ol className="kit-form" aria-label="Roof history">
          {p.history.map((h) => (
            <li key={h.id} className="kit-check" data-testid="history-entry">
              <h3 className="kit-h3">
                {h.year.trim() ? <Val>{h.year.trim()}</Val> : "Date unknown"} · <Val>{h.work}</Val>{" "}
                {h.sources.length > 1 ? <span className="kit-pill">Sources disagree</span> : null}
              </h3>
              {h.detail ? <p className="kit-p"><Val>{h.detail}</Val></p> : null}
              <ul className="kit-form" aria-label="Sources">
                {h.sources.map((s) => (
                  <li key={s.id} className="kit-p">
                    <b><Val>{s.kind}</Val></b>
                    {h.selected_source_id === s.id ? <> · <span className="kit-pill">Selected</span></> : null}
                    {s.claim ? <> · <Val>{s.claim}</Val></> : null}
                    <br />
                    <span className="kit-muted">Source: </span><Val>{s.givenBy}</Val>
                    {s.evidence ? <> · <Val>{s.evidence}</Val></> : null}
                    {owner && h.sources.length > 1 && h.selected_source_id !== s.id ? (
                      <details>
                        <summary className="kit-act">Select this source</summary>
                        <form className="kit-form" onSubmit={submit((f) => act.selectSource(h, s.id, f))}>
                          <label className="sv-lab">Why this source? Both stay on file.
                            <input className="sv-fld" name="reason" maxLength={1000} required />
                          </label>
                          <div className="kit-row"><button className="kit-act" type="submit">Select source</button></div>
                        </form>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
              {h.selection_reason ? <p className="kit-p"><span className="kit-muted">Reviewer's reason: </span><Val>{h.selection_reason}</Val></p> : null}
              {owner ? (
                <details>
                  <summary className="kit-act">+ Add another source</summary>
                  <form className="kit-form" onSubmit={submit((f) => act.addSource(h.id, f))}>
                    <input className="sv-fld" name="kind" aria-label="Another source: kind" placeholder="Another source, e.g. Rooftec inspection" required />
                    <input className="sv-fld" name="givenBy" aria-label="Given by" placeholder="Given by" required />
                    <input className="sv-fld" name="claim" aria-label="What it says" placeholder="What it says" />
                    <div className="kit-row"><button className="kit-act" type="submit">Add source</button></div>
                  </form>
                </details>
              ) : null}
            </li>
          ))}
        </ol>
        <p className="kit-notice" role="note">Roof age stays unknown until evidence is recorded and a reviewer confirms it. A missing permit never means no work.</p>
        {owner ? (
          <details open={addOpen} onToggle={(e) => setAddOpen(e.currentTarget.open)}>
            <summary className="kit-act">+ Add an entry</summary>
            <form id="add-entry" className="kit-form" onSubmit={submit(act.addEntry)}>
              <h3 className="kit-h3">Add an entry</h3>
              <input className="sv-fld" name="year" aria-label="Year" placeholder="Year, e.g. 2009" inputMode="numeric" required />
              <input className="sv-fld" name="work" aria-label="Work" placeholder="Work, e.g. Reroof" required />
              <input className="sv-fld" name="detail" aria-label="Detail" placeholder="Detail" />
              <input className="sv-fld" name="kind" aria-label="Source" placeholder="Source, e.g. Homeowner statement" required />
              <input className="sv-fld" name="givenBy" aria-label="Source given by" placeholder="Given by" required />
              <input className="sv-fld" name="claim" aria-label="Source says" placeholder="What the source says" />
              <div className="kit-row"><button className="kit-act" type="submit">Add entry</button></div>
            </form>
          </details>
        ) : null}
      </section>

      <section aria-labelledby="structures-h" className="kit-form">
        <h2 id="structures-h" className="kit-h3">Structures and roof sections</h2>
        {p.structures.length === 0 ? <p className="kit-p">No structures yet.</p> : null}
        {p.structures.map((s) => (
          <div key={s.id} className="kit-check" data-testid="structure" data-structure={s.name}>
            <h3 className="kit-h3"><Val>{s.name}</Val> <span className="kit-muted">({structureKindText(s.kind)})</span></h3>
            {s.sections.length === 0 ? <p className="kit-p">No sections yet.</p> : null}
            <ul>
              {s.sections.map((r) => (
                <li key={r.id} className="kit-p" data-testid="section-line">
                  <b><Val>{r.name}</Val></b> · <Facts facts={sectionFacts(r)} />
                </li>
              ))}
            </ul>
            {owner ? (
              <details>
                <summary className="kit-act">+ Add a section</summary>
                <AddSectionForm onSave={(key, f) => act.addSection(s.id, key, f)} />
              </details>
            ) : null}
          </div>
        ))}
        {owner ? (
          <form className="kit-row" onSubmit={submit(act.addStructure)}>
            <input className="sv-fld" name="name" aria-label="New structure" placeholder="New structure, e.g. Detached garage" required />
            <select className="sv-fld" name="kind" aria-label="Kind" defaultValue="house">
              <option value="house">House</option>
              <option value="detached_garage">Detached garage</option>
              <option value="other">Other</option>
            </select>
            <button className="kit-act" type="submit">Add structure</button>
          </form>
        ) : null}
      </section>

      <section aria-labelledby="projects-h" className="kit-form">
        <h2 id="projects-h" className="kit-h3">Related projects</h2>
        {p.projects.length === 0 ? <p className="kit-p">No projects on this property yet.</p> : null}
        <ul className="kit-form" aria-label="Related projects">
          {p.projects.map((x) => (
            <li key={x.id} className="kit-check">
              <b><Val>{x.work_type}</Val>{x.repeat_of ? " (repeat)" : ""}</b>
              <span className="kit-p"><span className="kit-muted">Status: </span><Val>{x.status}</Val></span>
              {x.next_action ? <span className="kit-p"><Val>{x.next_action}</Val>{x.next_action_due ? <> · <span>due</span> <Val>{x.next_action_due}</Val></> : null}</span> : null}
              <div className="kit-row">
                {owner ? <Link className="kit-act" to={`/projects/${x.id}`}>Open project</Link> : null}
                <Link className="kit-act" to={`/projects/${x.id}/measure`}>Measurements</Link>
                <Link className="kit-act" to={`/projects/${x.id}/quote`}>Quote</Link>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <p className="kit-notice" role="note">Weather exposure is not confirmed roof damage. Conflicting records remain visible.</p>
    </div>
  );
}

const BLANK: SectionFields = { name: "", ranged: false, pitch: "", pitchLow: "", pitchHigh: "", pitchHighInclusive: true, pitchLabel: "measured", stories: "", layers: "", system: "asphalt_shingle" };

/** A new section on a structure. It sends one key per intent, kept until it saves (invariant 4), and pitch as typed text. */
function AddSectionForm({ onSave }: { onSave: (key: string, f: SectionFields) => Promise<boolean> }) {
  const [f, setF] = useState<SectionFields>(BLANK);
  const [key, setKey] = useState(newKey);
  const set = <K extends keyof SectionFields>(k: K, v: SectionFields[K]) => setF((o) => ({ ...o, [k]: v }));
  return (
    <form
      className="kit-form"
      aria-label="Add a section"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(key, f).then((saved) => {
          if (saved) {
            setF(BLANK);
            setKey(newKey());
          }
        });
      }}
    >
      <label className="sv-lab">Section name
        <input className="sv-fld" name="name" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. A · Main house, rear" required />
      </label>
      <label className="sv-lab">Pitch
        <select className="sv-fld" value={f.ranged ? "range" : "exact"} onChange={(e) => set("ranged", e.target.value === "range")}>
          <option value="exact">One pitch</option>
          <option value="range">A range</option>
        </select>
      </label>
      <label className="sv-lab">How it was taken
        <select className="sv-fld" value={f.pitchLabel} onChange={(e) => set("pitchLabel", e.target.value)}>
          <option value="measured">Gauge on the roof (measured)</option>
          <option value="entered">Typed from a report (entered)</option>
        </select>
      </label>
      {f.ranged ? (
        <>
          <label className="sv-lab">From, rise per 12
            <input className="sv-fld" inputMode="decimal" value={f.pitchLow} onChange={(e) => set("pitchLow", e.target.value)} placeholder="e.g. 6.50" />
          </label>
          <label className="sv-lab">To, rise per 12
            <input className="sv-fld" inputMode="decimal" value={f.pitchHigh} onChange={(e) => set("pitchHigh", e.target.value)} placeholder="e.g. 7.50" />
          </label>
          <label className="kit-p"><input type="checkbox" checked={f.pitchHighInclusive} onChange={(e) => set("pitchHighInclusive", e.target.checked)} /> Top of the range included</label>
        </>
      ) : (
        <label className="sv-lab">Pitch, rise per 12
          <input className="sv-fld" inputMode="decimal" value={f.pitch} onChange={(e) => set("pitch", e.target.value)} placeholder="e.g. 6.00 (blank if not known)" />
        </label>
      )}
      <p className="kit-p">Up to 2 decimals; never rounded. Leave blank if not known: the pitch then stays unknown.</p>
      <label className="sv-lab">Stories
        <select className="sv-fld" value={f.stories} onChange={(e) => set("stories", e.target.value)}>
          <option value="">Not recorded</option>
          {STORIES.map((n) => <option key={n} value={String(n)}>{n}</option>)}
        </select>
      </label>
      <label className="sv-lab">Layers to tear off
        <select className="sv-fld" value={f.layers} onChange={(e) => set("layers", e.target.value)}>
          <option value="">Not recorded</option>
          {LAYERS.map((n) => <option key={n} value={String(n)}>{n}</option>)}
        </select>
      </label>
      <label className="sv-lab">Roof system
        <select className="sv-fld" value={f.system} onChange={(e) => set("system", e.target.value)}>
          <option value="">Not recorded</option>
          {ROOF_SYSTEMS.map((s) => <option key={s} value={s}>{SYSTEM_LABELS[s]}</option>)}
        </select>
      </label>
      <div className="kit-row"><button className="kit-act" type="submit">Add section</button></div>
    </form>
  );
}

/** The property page: reads the property, draws it, and reads it again after each write. */
export function PropertyPage({ id }: { id: string }) {
  const owner = useViewer().role === "owner_admin";
  const [p, setP] = useState<Property | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  const load = useCallback(() => {
    api<Property>("GET", `/api/properties/${id}`).then(
      (x) => setP(x),
      (e: unknown) => {
        setFailed(true);
        setError(e instanceof Error ? e.message : "Could not load.");
      },
    );
  }, [id]);
  useEffect(() => {
    setP(null);
    setFailed(false);
    setError(null);
    load();
  }, [load]);

  const write = async (fn: () => Promise<unknown>): Promise<boolean> => {
    setError(null);
    try {
      await fn();
      load();
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That did not save.");
      return false;
    }
  };
  const act: Actions = {
    addEntry: (f) => write(() => api("POST", `/api/properties/${id}/history`, entryBody(f))),
    addSource: (entryId, f) => write(() => api("POST", `/api/history/${entryId}/sources`, sourceBody(f))),
    selectSource: (entry, sourceId, f) => write(() => api("POST", `/api/history/${entry.id}/select`, selectBody(sourceId, entry.revision, f))),
    addStructure: (f) => write(() => api("POST", `/api/properties/${id}/structures`, { key: newKey(), name: String(f.get("name") ?? "").trim(), kind: String(f.get("kind") ?? "house") })),
    addSection: (structureId, key, f) => write(() => api("POST", `/api/structures/${structureId}/sections`, sectionBody(key, f))),
  };

  if (!p) {
    return (
      <div className="kit-fr" data-sh-words="">
        {failed ? (
          <>
            <h1 id="pg-h1" tabIndex={-1}>Property unavailable</h1>
            <p className="kit-p" role="alert"><Val>{error ?? ""}</Val></p>
            <p className="kit-p"><a href="/maps">Back to Maps</a></p>
          </>
        ) : (
          <p className="kit-p" role="status">Loading the property.</p>
        )}
      </div>
    );
  }
  return <PropertyView p={p} owner={owner} error={error} addOpen={addOpen} setAddOpen={setAddOpen} act={act} />;
}
