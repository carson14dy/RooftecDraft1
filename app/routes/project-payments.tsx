import { isMoneyPurpose } from "@rooftec/domain";
import type { Ref } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";

import { addressOf, type AgreementPageData, type DeliveryView } from "../components/agreement/view";
import { DeliveriesLog } from "../components/agreement/DeliveriesLog";
import { DocumentsCard } from "../components/payments/DocumentsCard";
import { EventsCard } from "../components/payments/EventsCard";
import { LienCard } from "../components/payments/LienCard";
import { MoneyStates } from "../components/payments/MoneyStates";
import { canReadPayments } from "../components/payments/PaymentsEntry";
import { type PaymentsData, payerContacts } from "../components/payments/payments-view";
import { RefundCard } from "../components/payments/RefundCard";
import { ScheduleCard } from "../components/payments/ScheduleCard";
import { WaitingCard } from "../components/payments/WaitingCard";
import { Icon } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { ProjectTabs } from "../components/ProjectTabs";
import { StatePanel } from "../components/StatePanel";
import { Shell } from "../components/Shell";
import { api } from "../lib/api";
import { createLatest } from "../lib/latest";

export function meta() {
  return [{ title: "Payments · Rooftec" }];
}

/**
 * One Project's payments (T14): the manual ledger, schedule, documents, waiting events, work days and the lien
 * deadline. Owner/Admin only: an Estimator sees a notice and no request is sent; the Shell sends Crew to their page.
 * The three requests load together behind one stale-response guard.
 */
export default function PaymentsPage() {
  const { id = "" } = useParams();
  return <Shell where="Payments">{(me) => (canReadPayments(me) ? <Payments id={id} /> : <Denied id={id} />)}</Shell>;
}

/** An Estimator: the notice and the way back, and no request (the project's address is not read here). */
function Denied({ id }: { id: string }) {
  return (
    <main className="canvas">
      <div className="page payments-page">
        <PageHead crumbs={[{ label: "Pipeline" }, { label: "Project" }, { label: "Payments" }]} title="Payments" />
        <p className="notice info" data-testid="payments-denied">
          <Icon name="lock" size={20} />
          Payments are Owner/Admin only.
        </p>
        <p className="pill-row">
          <Link className="btn" to={`/projects/${id}/quote`}>
            Back to the quote
          </Link>
          <Link className="btn" to={`/projects/${id}/measurements`}>
            Measurements
          </Link>
        </p>
      </div>
    </main>
  );
}

function Payments({ id }: { id: string }) {
  const [data, setData] = useState<PaymentsData | null>(null);
  const [agreementPage, setAgreementPage] = useState<AgreementPageData | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  // Counts every refusal, so the same message twice still brings the banner into view.
  const [refusals, setRefusals] = useState(0);
  const refusedRef = useRef<HTMLParagraphElement>(null);
  const latest = useRef(createLatest());

  const load = useCallback(() => {
    const ticket = latest.current.next();
    (async () => {
      const [p, a, d] = await Promise.all([
        api<PaymentsData>("GET", `/api/projects/${id}/payments`),
        api<AgreementPageData>("GET", `/api/projects/${id}/agreement`),
        api<{ deliveries: DeliveryView[] }>("GET", `/api/projects/${id}/deliveries`),
      ]);
      if (!latest.current.isCurrent(ticket)) return;
      setData(p);
      setAgreementPage(a);
      setDeliveries(d.deliveries);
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
  const conflict = useCallback(
    (message: string) => {
      setRefused(message);
      setRefusals((n) => n + 1);
      load();
    },
    [load],
  );
  useEffect(() => {
    if (refusals === 0) return;
    refusedRef.current?.scrollIntoView({ block: "center" });
    refusedRef.current?.focus({ preventScroll: true });
  }, [refusals]);

  if (!data || !agreementPage) {
    return <main className="canvas">{error ? <p className="error" role="alert">{error}</p> : <StatePanel kind="loading" message="Loading the payments." />}</main>;
  }
  return <PaymentsBody data={data} agreementPage={agreementPage} deliveries={deliveries} refused={refused} refusedRef={refusedRef} error={error} onDone={done} onConflict={conflict} />;
}

export function PaymentsBody(props: {
  data: PaymentsData;
  agreementPage: AgreementPageData;
  deliveries: DeliveryView[];
  refused: string | null;
  refusedRef?: Ref<HTMLParagraphElement>;
  error: string | null;
  onDone: () => void;
  onConflict: (m: string) => void;
}) {
  const { data, agreementPage, deliveries, refused, refusedRef, error, onDone, onConflict } = props;
  const projectId = agreementPage.project.id;
  const address = addressOf(agreementPage.project);
  const numberOf = (versionId: string): number | null =>
    agreementPage.eligibleVersions.find((v) => v.id === versionId)?.number ?? (agreementPage.agreement?.versionId === versionId ? agreementPage.agreement.versionNumber : null);
  const sub = data.agreement ? `Payments, agreement ${data.agreement.state}` : "Payments";

  return (
    <main className="canvas">
      <div className="page payments-page">
        <PageHead
          crumbs={[{ label: "Pipeline", to: "/pipeline" }, { typed: true, label: address, to: `/projects/${projectId}` }, { label: "Payments" }]}
          title={address}
          titleTyped
          sub={
            <>
              {sub}{" "}
              <span className="pill" data-testid="owner-only-chip">
                Owner/Admin only
              </span>
            </>
          }
        />
        {/* PaymentsBody renders only for the Owner/Admin (canReadPayments), so the tab bar shows Payments. */}
        <ProjectTabs projectId={projectId} current="payments" me={{ role: "owner_admin" }} />
        <p className="notice info" data-testid="manual-ledger-note">
          <Icon name="info" size={20} />
          <span>
            Manual ledger: no card or bank provider ($0). Times are local time ({agreementPage.company.timeZone}).
          </span>
        </p>
        <p className="notice info" data-testid="closeout-note">
          <Icon name="info" size={20} />
          <span>
            <b>Balance and closeout are separate.</b> Finishing the work and being paid are tracked apart: a collected balance never closes the job, and a closed job never means the balance is paid.
          </span>
        </p>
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

        {data.agreement === null ? (
          <section className="panel no-agreement" data-testid="no-agreement">
            <span className="icon-tile">
              <Icon name="documents" />
            </span>
            <div className="stack tight">
              <p>{data.reason}</p>
              <p>Payments are recorded once the agreement is executed.</p>
              <div>
                <Link className="btn primary" to={`/projects/${projectId}/agreement`}>
                  Agreement
                </Link>
              </div>
            </div>
          </section>
        ) : (
          <div className="payments-grid">
            <div className="stack payments-main">
              <ScheduleCard
                agreementId={data.agreement.id}
                agreementState={data.agreement.state}
                schedule={data.schedule}
                capNotice={data.capNotice}
                summary={data.summary}
                canManage={data.can.manage}
                onDone={onDone}
                onConflict={onConflict}
              />
              <EventsCard
                agreementId={data.agreement.id}
                agreementState={data.agreement.state}
                events={data.events}
                documents={data.documents}
                payers={payerContacts(agreementPage.contacts)}
                today={agreementPage.today}
                canManage={data.can.manage}
                onDone={onDone}
                onConflict={onConflict}
              />
              <section className="panel stack" aria-labelledby="money-deliveries-h" data-testid="money-deliveries">
                <h2 id="money-deliveries-h">Hand-overs</h2>
                <p className="muted">Receipts, invoices and payment reminders, handed over in person. Owner/Admin approves each one first.</p>
                <DeliveriesLog
                  deliveries={deliveries}
                  filter={(d) => isMoneyPurpose(d.purpose)}
                  versionNumber={numberOf}
                  canSend={agreementPage.can.send}
                  timeZone={agreementPage.company.timeZone}
                  onDone={onDone}
                  onConflict={onConflict}
                />
              </section>
            </div>
            <aside className="stack payments-rail" aria-label="Money states, documents and deadlines">
              <MoneyStates summary={data.summary} agreementState={data.agreement.state} />
              <DocumentsCard
                agreementId={data.agreement.id}
                agreementState={data.agreement.state}
                schedule={data.schedule}
                documents={data.documents}
                payers={payerContacts(agreementPage.contacts)}
                canManage={data.can.manage}
                onDone={onDone}
                onConflict={onConflict}
              />
              <WaitingCard waiting={data.waiting} conflicts={data.conflicts} canManage={data.can.manage} onDone={onDone} onConflict={onConflict} />
              <LienCard agreementId={data.agreement.id} agreementState={data.agreement.state} lien={data.lien} today={agreementPage.today} canManage={data.can.manage} onDone={onDone} onConflict={onConflict} />
              {data.agreement.state === "cancelled" ? <RefundCard agreementState={data.agreement.state} refund={data.refund} /> : null}
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}
