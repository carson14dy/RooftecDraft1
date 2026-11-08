import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";

import { AddStructureForm, StructureEntry } from "../components/measurements/MeasureForm";
import { PricingPanel } from "../components/measurements/PricingPanel";
import { SectionsTable } from "../components/measurements/SectionsTable";
import { TakeoffTable } from "../components/measurements/TakeoffTable";
import { TwoModePanel } from "../components/measurements/TwoModePanel";
import { type DraftQuoteData, firstCause, type MeasurementsData } from "../components/measurements/view";
import { WarningsSummary } from "../components/measurements/WarningsSummary";
import { PaymentsButton, canReadPayments } from "../components/payments/PaymentsEntry";
import { type Me, Shell } from "../components/Shell";
import { api } from "../lib/api";
import { createLatest } from "../lib/latest";

export function meta() {
  return [{ title: "Measurements · Rooftec" }];
}

/**
 * One Project's measurements (T11, design draft #1's Measurements screen): are the sections measured well enough
 * to price? Owner/Admin and the Estimator; the Shell sends Crew to their own page. The draft quote is computed on
 * every read, so warnings stay until their cause is fixed. Internal costs show only when the server sends them.
 */
export default function MeasurementsPage() {
  const { id = "" } = useParams();
  return <Shell where="Measurements">{(me) => <Measurements id={id} me={me} />}</Shell>;
}

const titleCase = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1).replaceAll("_", " ") : s);

function Measurements({ id, me }: { id: string; me: Me }) {
  const [m, setM] = useState<MeasurementsData | null>(null);
  const [q, setQ] = useState<DraftQuoteData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(createLatest());

  const load = useCallback(() => {
    const ticket = latest.current.next();
    Promise.all([api<MeasurementsData>("GET", `/api/projects/${id}/measurements`), api<DraftQuoteData>("GET", `/api/projects/${id}/draft-quote`)])
      .then(([measurements, quote]) => {
        if (!latest.current.isCurrent(ticket)) return;
        setM(measurements);
        setQ(quote);
        setError(null);
      })
      .catch((e) => {
        if (latest.current.isCurrent(ticket)) setError(e instanceof Error ? e.message : "Could not load.");
      });
  }, [id]);
  useEffect(load, [load]);

  if (!m) {
    return <main className="canvas">{error ? <p className="error" role="alert">{error}</p> : <p className="loading">Loading the measurements…</p>}</main>;
  }
  const address = m.property.addressLine ? [m.property.addressLine, m.property.unit].filter(Boolean).join(", ") : "Property without an address";
  const sections = m.structures.flatMap((s) => s.sections);
  const cause = q ? firstCause(q) : null;
  // A long warnings list stacks under the two-mode panel instead of leaving an empty column beside it (review F29).
  const warningCount = (q?.warnings ?? m.warnings).length;
  const recipe = q?.recipe;

  return (
    <main className="canvas">
      <div className="page measure-page">
        <div className="crumbs">
          <Link to={`/map?property=${m.property.id}`}>Map</Link>
          <span aria-hidden="true">/</span>
          <Link to={`/properties/${m.property.id}`}>{address}</Link>
          <span aria-hidden="true">/</span>
          <span>Measurements</span>
        </div>
        <div className="title-row">
          <div>
            <h1>{address}</h1>
            <p className="sub">
              {titleCase(m.project.workType)} · {m.project.status} · {sections.length} {sections.length === 1 ? "section" : "sections"}
            </p>
            {q && !q.complete ? (
              <p className="finding-line" data-testid="finding">
                <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 3 2 20h20zM12 10v4M12 17.5v.01" />
                </svg>
                <span>
                  The draft quote is incomplete.{cause ? ` First cause: ${cause}.` : ""}
                </span>
              </p>
            ) : null}
          </div>
          <div className="actions">
            <Link className="btn" to="/pricebook">
              Pricebook
            </Link>
            {canReadPayments(me) ? <PaymentsButton projectId={m.project.id} /> : null}
            <a className="btn primary" href="#measure">
              Measure
            </a>
          </div>
        </div>
        <div className="pill-row">
          <span className="pill">Constants v{m.constantsVersion}</span>
          {recipe ? (
            <span className={`pill${recipe.validated ? "" : " warn"}`}>
              Recipe {recipe.id} {recipe.version.replace(/-unvalidated$/, "")}, {recipe.validated ? "validated" : "unvalidated (A3 takeoff check not run)"}
            </span>
          ) : null}
        </div>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}

        <section className="panel sections-panel" aria-labelledby="sections-h">
          <header>
            <div>
              <h2 id="sections-h">Sections</h2>
              <p>Measured values price the quote. The draft guides the visit and never fills a number.</p>
            </div>
          </header>
          <SectionsTable structures={m.structures} quote={q} />
        </section>

        <div className={`trio${warningCount > 8 ? " stacked" : ""}`}>
          <TwoModePanel sections={sections} />
          <WarningsSummary warnings={q?.warnings ?? m.warnings} />
        </div>

        {q ? <TakeoffTable quote={q} /> : null}
        {q ? <PricingPanel quote={q} projectId={m.project.id} /> : null}

        <h2 className="section-title" id="measure">
          Measure
        </h2>
        {m.structures.map((s) => (
          <StructureEntry key={s.id} projectId={m.project.id} structure={s} onDone={load} />
        ))}
        <section className="panel" aria-labelledby="add-structure-h">
          <header>
            <div>
              <h2 id="add-structure-h">Add a structure</h2>
              <p>A detached garage is its own structure with its own sections, edges and counts.</p>
            </div>
          </header>
          <AddStructureForm propertyId={m.property.id} onDone={load} />
        </section>
      </div>
    </main>
  );
}
