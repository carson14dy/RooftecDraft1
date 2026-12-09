import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router";

import { AgreementPanel } from "../components/agreement/AgreementPanel";
import { CancellationForm } from "../components/agreement/CancellationForm";
import { ClockPanel } from "../components/agreement/ClockPanel";
import { DeliveriesLog } from "../components/agreement/DeliveriesLog";
import { ExecutePanel } from "../components/agreement/ExecutePanel";
import { HoldActions } from "../components/agreement/HoldActions";
import { IdentityForm } from "../components/agreement/IdentityForm";
import { PrepareForm } from "../components/agreement/PrepareForm";
import { SendForm } from "../components/agreement/SendForm";
import { ErecordsConsents, SignersPanel } from "../components/agreement/SignersPanel";
import { addressOf, type AgreementPageData, agreementFinding, type DeliveryView, isAgreementDelivery, PENDING } from "../components/agreement/view";
import { Icon } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { PaymentsLine } from "../components/payments/PaymentsEntry";
import { ProjectTabs } from "../components/ProjectTabs";
import { StatePanel } from "../components/StatePanel";
import { type Me, Shell } from "../components/Shell";
import { api } from "../lib/api";
import { createLatest } from "../lib/latest";

export function meta() {
  return [{ title: "Agreement · Rooftec" }];
}

/**
 * One Project's agreement (T13, P04): can this job move to ordering, and what holds it? Owner/Admin prepares the
 * agreement from an approved quote version (which is its approval), sends it from Carson's own phone or mailbox,
 * records the returned signed paper, gives the oral notice, countersigns, and releases the order hold once the
 * cancellation windows and mail grace allow. Estimators read it all and change nothing; the Shell sends Crew to their
 * own page and the API refuses them. Every clock time is the server's local text in Central time; an unset constant reads
 * "unknown" with its ID; unapproved wording is labelled "pending counsel". The page and the delivery log load together
 * behind one stale-response guard.
 */
export default function AgreementPage() {
  const { id = "" } = useParams();
  return <Shell where="Agreement">{(me) => <Agreement id={id} me={me} />}</Shell>;
}

function Agreement({ id, me }: { id: string; me: Me }) {
  const [page, setPage] = useState<AgreementPageData | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryView[]>([]);
  const [withheld, setWithheld] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  // Counts every refusal, so the same message twice still brings the banner into view.
  const [refusals, setRefusals] = useState(0);
  const refusedRef = useRef<HTMLParagraphElement>(null);
  const latest = useRef(createLatest());

  const load = useCallback(() => {
    const ticket = latest.current.next();
    (async () => {
      const [p, d] = await Promise.all([api<AgreementPageData>("GET", `/api/projects/${id}/agreement`), api<{ deliveries: DeliveryView[] }>("GET", `/api/projects/${id}/deliveries`)]);
      if (!latest.current.isCurrent(ticket)) return;
      setWithheld(Boolean((p as { amountsWithheld?: boolean }).amountsWithheld)); // amounts left out by the server: Sales, on a job they did not sell
      setPage(p);
      setDeliveries(d.deliveries ?? []);
      setError(null);
    })().catch((e) => {
      if (latest.current.isCurrent(ticket)) setError(e instanceof Error ? e.message : "Could not load.");
    });
  }, [id]);
  useEffect(load, [load]);
  const done = useCallback(() => {
    setRefused(null);
    load();
  }, [load]);
  // A 409 shows here, above everything, where a reload cannot unmount it (T12 review F10).
  const conflict = useCallback(
    (message: string) => {
      setRefused(message);
      setRefusals((n) => n + 1);
      load();
    },
    [load],
  );
  // On a phone the form that was refused is far below the banner: bring the banner into view and move focus to it.
  useEffect(() => {
    if (refusals === 0) return;
    refusedRef.current?.scrollIntoView({ block: "center" });
    refusedRef.current?.focus({ preventScroll: true });
  }, [refusals]);

  if (!page) {
    return <main className="canvas">{error ? <p className="error" role="alert">{error}</p> : <StatePanel kind="loading" message="Loading the agreement." />}</main>;
  }
  if (withheld) {
    return (
      <main className="canvas">
        <StatePanel kind="permission" headingLevel={1} title="Permission needed" message={me.role === "estimator" ? "Amounts show only on a job you sold. Ask the Owner or the seller." : "Customer amounts need the Owner's permission."} />
      </main>
    );
  }
  const p = page.project;
  const address = addressOf(p);
  const a = page.agreement && page.agreement.state !== "voided" ? page.agreement : null;
  const shownAgreement = page.agreement;
  const f = agreementFinding(page);
  const manage = page.can.manage;
  const numberOf = (versionId: string) => page.eligibleVersions.find((v) => v.id === versionId)?.number ?? (page.agreement?.versionId === versionId ? page.agreement.versionNumber : null);

  return (
    <main className="canvas">
      <div className="page agreement-page">
        <PageHead
          crumbs={[{ label: "Pipeline", to: me.role === "owner_admin" ? "/pipeline" : undefined }, { typed: true, label: address, to: me.role === "owner_admin" ? `/projects/${p.id}` : undefined }, { label: "Agreement" }]}
          title={address}
          titleTyped
          sub={`Agreement${shownAgreement ? `, quote version ${shownAgreement.versionNumber}` : ""}${page.history.length > 1 ? `, ${page.history.length} prepared in all` : ""}`}
        />
        <ProjectTabs projectId={id} current="agreement" me={me} />
        <p className={`finding-line${f.tone === "ok" ? " ok" : f.tone === "plain" ? " plain" : ""}`} data-testid="finding">
          <Icon name={f.tone === "ok" ? "check" : f.tone === "warn" ? "warning" : "info"} size={20} />
          <span>{f.text}</span>
        </p>
        {page.can.payment ? <PaymentsLine payments={page.payments} /> : null}
        <div className="pill-row">
          <span className="pill">Times are local time ({page.company.timeZone})</span>
          <span className="pill">Messages go out only from Carson's own phone or mailbox ($0)</span>
        </div>
        {refused ? (
          <p className="error" role="alert" data-testid="refused" ref={refusedRef} tabIndex={-1}>
            {refused}
          </p>
        ) : null}
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="agreement-grid">
          <HoldActions agreement={shownAgreement} gateReasons={page.orderGate.reasons} canManage={manage} onDone={done} onConflict={conflict} />
          <div className="stack agreement-main">
            <ClockPanel agreement={shownAgreement} packLine={page.rulesPack.line} />
            {a ? (
              <>
                <SignersPanel agreement={a} canManage={manage} onDone={done} onConflict={conflict} />
                <section className="panel" aria-label="E-records consents">
                  <ErecordsConsents projectId={p.id} contacts={page.contacts} timeZone={page.company.timeZone} canManage={manage} onDone={done} />
                </section>
                {a.state !== "cancelled" ? <ExecutePanel agreement={a} page={page} canManage={manage} meId={me.userId} onDone={done} onConflict={conflict} /> : null}
                <CancellationForm agreement={a} canManage={manage} onDone={done} onConflict={conflict} />
              </>
            ) : (
              <>
                <section className="panel stack" aria-labelledby="prepare-h" id="prepare">
                  <header>
                    <div>
                      <h2 id="prepare-h">Prepare the agreement</h2>
                      <p>From an approved quote version: the contract and the two-copy notice of cancellation, each line not reviewed by counsel marked "{PENDING}".</p>
                    </div>
                  </header>
                  {manage ? (
                    <PrepareForm page={page} onDone={done} />
                  ) : (
                    <p className="notice" data-testid="estimator-note">
                      Owner/Admin prepares and approves the agreement, records signatures and executes it.
                    </p>
                  )}
                </section>
                <section className="panel" aria-label="E-records consents">
                  <ErecordsConsents projectId={p.id} contacts={page.contacts} timeZone={page.company.timeZone} canManage={manage} onDone={done} />
                </section>
              </>
            )}
            {/* The company's printed identity is set once, so it sits after the agreement's own work. */}
            <IdentityForm canEdit={me.role === "owner_admin"} onDone={load} />
          </div>
          <aside className="stack agreement-rail" aria-label="Agreement record and company identity">
            {shownAgreement ? <AgreementPanel agreement={shownAgreement} canManage={manage} onDone={done} onConflict={conflict} /> : null}
            <section className="panel stack" aria-labelledby="deliveries-h" data-testid="deliveries-panel">
              <header>
                <div>
                  <h2 id="deliveries-h">Sending and the delivery log</h2>
                  <p>At $0: an SMS or email is handed to Carson's own phone or mailbox, paper goes in person. Carson confirms each send.</p>
                </div>
              </header>
              {a && a.state === "approved" && page.can.send ? (
                <details className="fold">
                  <summary>
                    <span className="btn-like">Send the agreement</span>
                  </summary>
                  <SendForm
                    purposes={["agreement", "reminder"]}
                    versionId={a.versionId}
                    agreementId={a.id}
                    contacts={page.contacts.filter((c) => a.signers.some((s) => s.projectContactId === c.projectContactId))}
                    validUntil={a.version.validUntil}
                    today={page.today}
                    onDone={done}
                    onConflict={conflict}
                  />
                </details>
              ) : null}
              <DeliveriesLog deliveries={deliveries} filter={isAgreementDelivery} versionNumber={numberOf} canSend={page.can.send} timeZone={page.company.timeZone} onDone={done} onConflict={conflict} />
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
