import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";

import { Icon } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { StatePanel } from "../components/StatePanel";

import { AddStructureForm, StructureEntry } from "../components/measurements/MeasureForm";
import { PricingPanel, ReadinessBar } from "../components/measurements/PricingPanel";
import { SectionsTable } from "../components/measurements/SectionsTable";
import { TakeoffCards } from "../components/measurements/TakeoffCards";
import { TakeoffTable } from "../components/measurements/TakeoffTable";
import { ModeTiles, TwoModePanel } from "../components/measurements/TwoModePanel";
import { type DraftQuoteData, firstCause, type MeasurementsData } from "../components/measurements/view";
import { WarningsSummary } from "../components/measurements/WarningsSummary";
import { ProjectTabs } from "../components/ProjectTabs";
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
        setQ((quote as { amountsWithheld?: boolean }).amountsWithheld ? null : quote); // amounts left out by the server: no quote summary here
        setError(null);
      })
      .catch((e) => {
        if (latest.current.isCurrent(ticket)) setError(e instanceof Error ? e.message : "Could not load.");
      });
  }, [id]);
  useEffect(load, [load]);

  if (!m) {
    return <main className="canvas">{error ? <p className="error" role="alert">{error}</p> : <StatePanel kind="loading" title="Loading" message="Loading the measurements…" />}</main>;
  }
  // The Pipeline and the Project overview are Owner/Admin pages: the Estimator's crumbs are plain text (review F6, F1).
  const isOwner = me.role === "owner_admin";
  const address = m.property.addressLine ? [m.property.addressLine, m.property.unit].filter(Boolean).join(", ") : "Property without an address";
  const sections = m.structures.flatMap((s) => s.sections);
  const cause = q ? firstCause(q) : null;
  // A long warnings list stacks under the two-mode panel instead of leaving an empty column beside it (review F29).
  const warningCount = (q?.warnings ?? m.warnings).length;
  const recipe = q?.recipe;
  const hasDraft = sections.some((s) => !s.excluded && s.draftBeside.draft !== null);

  return (
    <main className="canvas">
      <div className="page measure-page">
        <PageHead
          crumbs={[
            { label: "Pipeline", ...(isOwner ? { to: "/pipeline" } : {}) },
            { typed: true, label: address, ...(isOwner ? { to: `/projects/${m.project.id}` } : {}) },
            { label: "Measurements" },
          ]}
          title={address}
          titleTyped
          sub={
            <>
              {titleCase(m.project.workType)} · {m.project.status} · {sections.length} {sections.length === 1 ? "section" : "sections"}
            </>
          }
          actions={
            <>
              <Link className="btn" to="/pricebook">
                Pricebook
              </Link>
              <a className="btn primary" href="#measure">
                Measure
              </a>
            </>
          }
        />
        <ProjectTabs projectId={id} current="measurements" me={me} />
        {q && !q.complete ? (
          <p className="notice caution" data-testid="finding">
            <Icon name="warning" size={20} />
            <span>
              The draft quote is incomplete.{cause ? ` First cause: ${cause}.` : ""}
            </span>
          </p>
        ) : null}
        <div className="pill-row">
          <span className="pill">Constants v{m.constantsVersion}</span>
          {recipe ? (
            <span className={`pill${recipe.validated ? "" : " warn"}`}>
              Recipe {recipe.id} {recipe.version.replace(/-unvalidated$/, "")}, {recipe.validated ? "validated" : "unvalidated (A3 takeoff check not run)"}
            </span>
          ) : null}
        </div>
        <ModeTiles sections={sections} />
        {hasDraft ? (
          <p className="notice caution" data-testid="draft-note">
            <Icon name="warning" size={20} />
            <span>Draft values are internal only. Verify before pricing.</span>
          </p>
        ) : null}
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

        <TakeoffCards structures={m.structures} />
        {q ? <TakeoffTable quote={q} /> : null}
        {q ? <PricingPanel quote={q} projectId={m.project.id} /> : null}
        {q ? <ReadinessBar quote={q} projectId={m.project.id} /> : null}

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
