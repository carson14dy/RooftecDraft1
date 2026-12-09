import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { DeliveriesLog } from "../components/agreement/DeliveriesLog";
import { SendForm } from "../components/agreement/SendForm";
import { type AgreementPageData, type DeliveryView, sentLine } from "../components/agreement/view";
import type { DraftQuoteData } from "../components/measurements/view";
import { PrepareForm } from "../components/quote/PrepareForm";
import { VersionDetail } from "../components/quote/VersionDetail";
import { VersionList } from "../components/quote/VersionList";
import { type QuotePageData, type VersionDetailData, quoteFinding } from "../components/quote/view";
import { Icon } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { StatePanel } from "../components/StatePanel";
import { ProjectTabs } from "../components/ProjectTabs";
import { type Me, Shell } from "../components/Shell";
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
  return <Shell where="Quote">{(me) => <Quote id={id} me={me} />}</Shell>;
}

function Quote({ id, me }: { id: string; me: Me }) {
  const [params, setParams] = useSearchParams();
  const selected = params.get("version");
  const [page, setPage] = useState<QuotePageData | null>(null);
  const [draft, setDraft] = useState<DraftQuoteData | null>(null);
  const [detail, setDetail] = useState<VersionDetailData | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryView[]>([]);
  // For the send form (Owner/Admin): the project's contacts with their masked phones and emails, and the local day.
  const [sendInfo, setSendInfo] = useState<Pick<AgreementPageData, "contacts" | "today" | "company"> | null>(null);
  const [sendRefused, setSendRefused] = useState<string | null>(null);
  const [withheld, setWithheld] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(createLatest());

  const load = useCallback(() => {
    const ticket = latest.current.next();
    (async () => {
      const [p, d, sent] = await Promise.all([
        api<QuotePageData>("GET", `/api/projects/${id}/quote`),
        api<DraftQuoteData>("GET", `/api/projects/${id}/draft-quote`),
        api<{ deliveries: DeliveryView[] }>("GET", `/api/projects/${id}/deliveries`),
      ]);
      if (!latest.current.isCurrent(ticket)) return;
      // The server leaves every amount out of a quote the person may not read (Sales, on a job they did not sell) and says so.
      if ((p as { amountsWithheld?: boolean }).amountsWithheld) {
        setWithheld(true);
        setPage(p);
        return;
      }
      setWithheld(false);
      const info = p.can.send ? await api<AgreementPageData>("GET", `/api/projects/${id}/agreement`) : null;
      if (!latest.current.isCurrent(ticket)) return;
      const option = p.options.find((o) => o.position === 1)?.id ?? null;
      const shown = p.versions.filter((v) => v.optionId === option);
      const pick = selected && p.versions.some((v) => v.id === selected) ? selected : (shown.at(-1)?.id ?? null);
      const v = pick ? await api<VersionDetailData>("GET", `/api/quote-versions/${pick}`) : null;
      if (!latest.current.isCurrent(ticket)) return;
      setPage(p);
      setDraft(d);
      setDetail(v);
      setDeliveries(sent.deliveries);
      setSendInfo(info ? { contacts: info.contacts, today: info.today, company: info.company } : null);
      setError(null);
    })().catch((e) => {
      if (latest.current.isCurrent(ticket)) setError(e instanceof Error ? e.message : "Could not load.");
    });
  }, [id, selected]);
  useEffect(load, [load]);
  // After a 409 on a version's action, reload with that version still shown, so its refusal stays on screen: with
  // no ?version, a reload would show the newest version instead (review F10).
  const keepShown = useCallback(
    (vid: string) => {
      if (selected === vid) load();
      else setParams({ version: vid }, { replace: true });
    },
    [selected, load, setParams],
  );

  if (!page) {
    return <main className="canvas">{error ? <p className="error" role="alert">{error}</p> : <StatePanel kind="loading" message="Loading the quote." />}</main>;
  }
  if (withheld) {
    return (
      <main className="canvas">
        <StatePanel kind="permission" headingLevel={1} title="Permission needed" message={me.role === "estimator" ? "Amounts show only on a job you sold. Ask the Owner or the seller." : "Customer amounts need the Owner's permission."} />
      </main>
    );
  }
  const p = page.project;
  const address = p.addressLine ? [p.addressLine, p.unit].filter(Boolean).join(", ") : "Property without an address";
  // The screens show option 1 only (N18-4); the model already keeps options apart from versions (CG3).
  const option = page.options.find((o) => o.position === 1) ?? null;
  const versions = page.versions.filter((v) => v.optionId === option?.id);
  const head = versions.at(-1);
  const accepted = page.versions.find((v) => v.state === "accepted");
  const f = quoteFinding(head, detail);
  const hrefFor = (vid: string) => `?version=${vid}`;

  // The Pipeline and project crumbs lead to Owner/Admin screens: for the Estimator they are plain text (F6).
  const crumbTo = (to: string) => (me.role === "owner_admin" ? to : undefined);
  const pdfReady = detail !== null && (detail.version.state === "approved" || detail.version.state === "issued" || detail.version.state === "accepted") && detail.version.documentSha256 !== null;
  const goApprove = page.can.approve && detail?.version.state === "draft" && !detail.version.superseded;

  return (
    <main className="canvas">
      <div className="page quote-page">
        <PageHead
          crumbs={[{ label: "Pipeline", to: crumbTo("/pipeline") }, { typed: true, label: address, to: crumbTo(`/projects/${p.id}`) }, { label: "Quote" }]}
          title={address}
          titleTyped
          sub={`Quote, ${option?.name ?? "Option 1"}, ${versions.length} ${versions.length === 1 ? "version" : "versions"}`}
          actions={
            <>
              {pdfReady && detail ? (
                <a className="btn" href={`/api/quote-versions/${detail.version.id}/document.pdf`} target="_blank" rel="noopener" data-testid="open-pdf">
                  <Icon name="documents" size={20} />
                  Open PDF
                </a>
              ) : null}
              {goApprove ? (
                <a className="btn primary" href="#approval">
                  Go to approval
                </a>
              ) : null}
              {page.can.prepare && !accepted ? (
                <a className={`btn${goApprove ? "" : " primary"}`} href="#prepare">
                  Prepare a version
                </a>
              ) : null}
            </>
          }
        />
        <ProjectTabs projectId={id} current="quote" me={me} />
        <p className={`finding-line${f.tone === "ok" ? " ok" : f.tone === "plain" ? " plain" : ""}`} data-testid="finding">
          <Icon name={f.tone === "ok" ? "check" : f.tone === "warn" ? "warning" : "info"} size={20} />
          <span>{f.text}</span>
        </p>
        <div className="pill-row">
          {draft ? <span className="pill">Live draft: constants v{draft.constantsVersion}</span> : null}
          <span className="pill">One pricing mode per version (PRC-4)</span>
        </div>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}

        {detail ? (
          <VersionDetail
            detail={detail}
            canApprove={page.can.approve}
            canAccept={page.can.accept}
            onDone={load}
            onConflict={() => keepShown(detail.version.id)}
            sending={
              <Sending
                version={detail.version}
                deliveries={deliveries.filter((x) => x.versionId === detail.version.id)}
                canSend={page.can.send}
                info={sendInfo}
                refused={sendRefused}
                onDone={() => {
                  setSendRefused(null);
                  load();
                }}
                onConflict={(m) => {
                  setSendRefused(m);
                  keepShown(detail.version.id);
                }}
              />
            }
          />
        ) : null}

        <section className="panel" aria-labelledby="versions-h" data-testid="version-history">
          <header>
            <div>
              <h2 id="versions-h">Version history</h2>
              <p>Each version froze its inputs when it was prepared and never changes. Superseded and expired are read from the record.</p>
            </div>
          </header>
          <VersionList versions={versions} selectedId={detail?.version.id ?? null} hrefFor={hrefFor} />
        </section>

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
                approvedHead={head?.state === "approved" ? head.number : null}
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

/**
 * A version's sending (T13): its sent history, read from the delivery log ("Sent by SMS from Carson's phone, ..."), and
 * for Owner/Admin the send form for an approved, issued or accepted version that is still current. A confirmed manual
 * send issues an approved version; sending is never acceptance.
 */
function Sending({
  version: v,
  deliveries,
  canSend,
  info,
  refused,
  onDone,
  onConflict,
}: {
  version: VersionDetailData["version"];
  deliveries: DeliveryView[];
  canSend: boolean;
  info: Pick<AgreementPageData, "contacts" | "today" | "company"> | null;
  refused: string | null;
  onDone: () => void;
  onConflict: (message: string) => void;
}) {
  const sendable = (v.state === "approved" || v.state === "issued" || v.state === "accepted") && !v.superseded && v.documentSha256 !== null;
  const history = deliveries.map((d) => ({ d, line: sentLine(d) })).filter((x): x is { d: DeliveryView; line: string } => x.line !== null);
  if (!sendable && deliveries.length === 0) return null;
  const quoteRows = (d: DeliveryView) => d.purpose === "quote";
  return (
    <section className="panel stack tight" aria-labelledby="sending-h" data-testid="quote-sending">
      <header>
        <div>
          <h2 id="sending-h">Sent to the customer</h2>
          <p>Sending is never acceptance. A confirmed send from Carson's phone, mailbox or in person issues the version.</p>
        </div>
      </header>
      {refused ? (
        <p className="error" role="alert">
          {refused}
        </p>
      ) : null}
      {history.length > 0 ? (
        <ul className="plain-list" data-testid="sent-history">
          {history.map(({ d, line }) => (
            <li key={d.id}>
              {d.purpose === "quote" ? "Quote" : d.purpose === "agreement" ? "Agreement" : d.purpose === "reminder" ? "Reminder" : "Executed copy"}: {line}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted" data-testid="sent-history-empty">
          Not sent yet.
        </p>
      )}
      {deliveries.some(quoteRows) ? (
        <DeliveriesLog
          deliveries={deliveries}
          filter={quoteRows}
          versionNumber={() => v.number}
          canSend={canSend && info !== null}
          timeZone={info?.company.timeZone ?? ""}
          onDone={onDone}
          onConflict={onConflict}
        />
      ) : null}
      {canSend && sendable && info ? (
        <details className="fold">
          <summary>
            <span className="btn-like">Send quote version {v.number}</span>
          </summary>
          <SendForm purposes={["quote"]} versionId={v.id} agreementId={null} contacts={info.contacts} validUntil={v.validUntil} today={info.today} onDone={onDone} onConflict={onConflict} />
        </details>
      ) : null}
    </section>
  );
}
