import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import type { DraftQuoteData } from "../components/measurements/view";
import { PrepareForm } from "../components/quote/PrepareForm";
import { VersionDetail } from "../components/quote/VersionDetail";
import { VersionList } from "../components/quote/VersionList";
import { type QuotePageData, type VersionDetailData, type VersionHeader, STATE_TEXT, validText } from "../components/quote/view";
import { Shell } from "../components/Shell";
import { api } from "../lib/api";
import { createLatest } from "../lib/latest";

export function meta() {
  return [{ title: "Quote · Rooftec" }];
}

/**
 * One Project's quote (T12, P04): which version can go to the customer, and what holds it? Versions freeze the
 * live draft once and never change; Owner/Admin approves each one, which renders the customer PDF once, and records
 * the customer's acceptance against that PDF's hash. The Estimator prepares versions. The Shell sends Crew to their
 * own page, and the API refuses them every route here. The page, the live draft and the selected version load
 * together behind one stale-response guard (B1.1).
 */
export default function QuotePage() {
  const { id = "" } = useParams();
  return <Shell where="Quote">{() => <Quote id={id} />}</Shell>;
}

/** The leading finding: the newest version's state and what holds it, in one sentence. */
function finding(latest: VersionHeader | undefined): { text: string; tone: "warn" | "ok" | "plain" } {
  if (!latest) return { text: "No version yet. Prepare one to freeze today's inputs for approval.", tone: "plain" };
  const n = `Version ${latest.number}`;
  if (latest.state === "draft") {
    if (latest.superseded) return { text: `${n} has a newer version.`, tone: "plain" };
    return latest.total.known
      ? { text: `${n} awaits Owner/Admin approval.`, tone: "plain" }
      : { text: `${n} cannot be approved: the total is unknown (${latest.total.reason}).`, tone: "warn" };
  }
  if (latest.state === "approved") {
    if (latest.expired.known && latest.expired.value) return { text: `${n} is approved but expired on ${validText(latest.validUntil)}.`, tone: "warn" };
    return latest.validUntil.known
      ? { text: `${n} is approved; the price is valid until ${validText(latest.validUntil)}.`, tone: "ok" }
      : { text: `${n} is approved. Acceptance waits on price-hold days (CLK-10).`, tone: "warn" };
  }
  if (latest.state === "accepted") return { text: `${n} is accepted. It never changes; changes come as change orders.`, tone: "ok" };
  return { text: `${n} is ${STATE_TEXT[latest.state].toLowerCase()}: ${latest.stateReason ?? "no reason recorded"}. Prepare a new version.`, tone: "warn" };
}

function Quote({ id }: { id: string }) {
  const [params, setParams] = useSearchParams();
  const selected = params.get("version");
  const [page, setPage] = useState<QuotePageData | null>(null);
  const [draft, setDraft] = useState<DraftQuoteData | null>(null);
  const [detail, setDetail] = useState<VersionDetailData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(createLatest());

  const load = useCallback(() => {
    const ticket = latest.current.next();
    (async () => {
      const [p, d] = await Promise.all([api<QuotePageData>("GET", `/api/projects/${id}/quote`), api<DraftQuoteData>("GET", `/api/projects/${id}/draft-quote`)]);
      if (!latest.current.isCurrent(ticket)) return;
      const option = p.options.find((o) => o.position === 1)?.id ?? null;
      const shown = p.versions.filter((v) => v.optionId === option);
      const pick = selected && p.versions.some((v) => v.id === selected) ? selected : (shown.at(-1)?.id ?? null);
      const v = pick ? await api<VersionDetailData>("GET", `/api/quote-versions/${pick}`) : null;
      if (!latest.current.isCurrent(ticket)) return;
      setPage(p);
      setDraft(d);
      setDetail(v);
      setError(null);
    })().catch((e) => {
      if (latest.current.isCurrent(ticket)) setError(e instanceof Error ? e.message : "Could not load.");
    });
  }, [id, selected]);
  useEffect(load, [load]);

  if (!page) {
    return <main className="canvas">{error ? <p className="error" role="alert">{error}</p> : <p className="loading">Loading the quote.</p>}</main>;
  }
  const p = page.project;
  const address = p.addressLine ? [p.addressLine, p.unit].filter(Boolean).join(", ") : "Property without an address";
  // The screens show option 1 only (N18-4); the model already keeps options apart from versions (CG3).
  const option = page.options.find((o) => o.position === 1) ?? null;
  const versions = page.versions.filter((v) => v.optionId === option?.id);
  const head = versions.at(-1);
  const accepted = page.versions.find((v) => v.state === "accepted");
  const f = finding(head);
  const hrefFor = (vid: string) => `?version=${vid}`;

  return (
    <main className="canvas">
      <div className="page quote-page">
        <div className="crumbs">
          <Link to={`/map?property=${p.propertyId}`}>Map</Link>
          <span aria-hidden="true">/</span>
          <Link to={`/properties/${p.propertyId}`}>{address}</Link>
          <span aria-hidden="true">/</span>
          <span>Quote</span>
        </div>
        <div className="title-row">
          <div>
            <h1>{address}</h1>
            <p className="sub">
              Quote, {option?.name ?? "Option 1"}, {versions.length} {versions.length === 1 ? "version" : "versions"}
            </p>
            <p className={`finding-line${f.tone === "ok" ? " ok" : f.tone === "plain" ? " plain" : ""}`} data-testid="finding">
              <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d={f.tone === "ok" ? "m5 12 5 5L20 7" : f.tone === "warn" ? "M12 3 2 20h20zM12 10v4M12 17.5v.01" : "M12 8v.01M12 11v6M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z"} />
              </svg>
              <span>{f.text}</span>
            </p>
          </div>
          <div className="actions">
            <Link className="btn" to={`/projects/${p.id}/measurements`}>
              Measurements
            </Link>
            {page.can.prepare && !accepted ? (
              <a className="btn primary" href="#prepare">
                Prepare a version
              </a>
            ) : null}
          </div>
        </div>
        <div className="pill-row">
          {draft ? <span className="pill">Live draft: constants v{draft.constantsVersion}</span> : null}
          <span className="pill">One pricing mode per version (PRC-4)</span>
        </div>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}

        <section className="panel" aria-labelledby="versions-h">
          <header>
            <div>
              <h2 id="versions-h">Versions</h2>
              <p>Each version froze its inputs when it was prepared and never changes. Superseded and expired are read from the record.</p>
            </div>
          </header>
          <VersionList versions={versions} selectedId={detail?.version.id ?? null} hrefFor={hrefFor} />
        </section>

        {detail ? <VersionDetail detail={detail} canApprove={page.can.approve} canAccept={page.can.accept} onDone={load} /> : null}

        {page.can.prepare ? (
          <section className="panel" aria-labelledby="prepare-h" id="prepare">
            <header>
              <div>
                <h2 id="prepare-h">Prepare a version</h2>
                <p>The live draft moves with the measurements and prices; a version freezes it as it is now.</p>
              </div>
            </header>
            {accepted ? (
              <p className="notice" data-testid="prepare-closed">
                Version {accepted.number} is accepted, so this project takes no new version. Changes come as change orders (T15).
              </p>
            ) : (
              <PrepareForm
                page={page}
                draft={draft}
                headId={head?.id ?? null}
                nextNumber={(head?.number ?? 0) + 1}
                onPrepared={(vid) => setParams({ version: vid })}
                onDone={load}
              />
            )}
          </section>
        ) : null}
      </div>
    </main>
  );
}
