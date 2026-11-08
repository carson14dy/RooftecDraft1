import { type FormEvent, useState } from "react";

import { api } from "../../lib/api";
import { Known, FormError, Unknown, useFormKey, useSubmit } from "../measurements/bits";
import { money } from "../measurements/view";
import { CAP_CHECK_TEXT, INSTALLMENT_TEXT, INSTALLMENTS, type InstallmentKind, lienWaiverChip, type ScheduleView, scheduleSum, type SummaryView } from "./payments-view";

/**
 * The installment schedule (T14 plan section 9): three rows with the amount Owner/Admin entered (or unknown, never
 * $0.00), due-upon, paid status and the lien-waiver chip, and the Owner/Admin entry form. Money is the server's text.
 */

const PLACEHOLDER: Record<InstallmentKind, string> = { deposit: "Signing", progress: "Tear-off complete", final: "Completion" };
const clean = (t: string) => t.trim().replace(/^\$/, "").replace(/,/g, "");

export function ScheduleCard({
  agreementId,
  agreementState,
  schedule,
  capNotice,
  summary,
  canManage,
  onDone,
  onConflict,
}: {
  agreementId: string;
  agreementState: "executed" | "cancelled";
  schedule: ScheduleView;
  capNotice: string | null;
  summary: SummaryView;
  canManage: boolean;
  onDone: () => void;
  onConflict: (message: string) => void;
}) {
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const [key, renew] = useFormKey();
  const [amounts, setAmounts] = useState<Record<InstallmentKind, string>>({ deposit: "", progress: "", final: "" });
  const contract = schedule.known ? schedule.contract : summary.contract;
  const sum = scheduleSum(amounts.deposit, amounts.progress, amounts.final, contract);

  const submit = run(async (f) => {
    const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value.trim();
    const body: Record<string, unknown> = { idempotencyKey: key };
    const dueUpon: Record<string, string> = {};
    const dueOn: Record<string, string> = {};
    for (const k of INSTALLMENTS) {
      body[k] = clean(v(`sched-${k}-amount`));
      dueUpon[k] = v(`sched-${k}-upon`);
      if (v(`sched-${k}-on`)) dueOn[k] = v(`sched-${k}-on`);
    }
    body.dueUpon = dueUpon;
    body.dueOn = dueOn;
    await api("POST", `/api/agreements/${agreementId}/payment-schedules`, body);
  }, () => {
    renew();
    setAmounts({ deposit: "", progress: "", final: "" });
  });

  return (
    <section className="panel stack" aria-labelledby="schedule-h" data-testid="schedule">
      <header>
        <div>
          <h2 id="schedule-h">Installment schedule</h2>
          <p>Amounts Owner/Admin enters for this agreement. They print on invoices only as entered.</p>
        </div>
      </header>
      {capNotice !== null ? (
        <p className="notice warn" data-testid="cap-notice">
          {capNotice}
        </p>
      ) : null}
      {schedule.known ? (
        <p className="muted" data-testid="cap-check">
          Schedule {schedule.number}
          {schedule.supersedesId ? " (replaces an earlier schedule)" : ""} · {CAP_CHECK_TEXT[schedule.capCheck]} · Contract {money(schedule.contract)}
        </p>
      ) : null}
      <table className="ledger-table" aria-label="Installments">
        <thead>
          <tr>
            <th scope="col">Installment</th>
            <th scope="col">Amount</th>
            <th scope="col">Due upon</th>
            <th scope="col">Paid</th>
            <th scope="col">Lien waiver</th>
          </tr>
        </thead>
        <tbody>
          {INSTALLMENTS.map((kind) => {
            const i = schedule.known ? schedule.installments.find((x) => x.kind === kind) : undefined;
            const chip = i ? lienWaiverChip(i.lienWaiver) : null;
            return (
              <tr key={kind} data-testid={`installment-${kind}`}>
                <th scope="row">{INSTALLMENT_TEXT[kind]}</th>
                {i ? (
                  <>
                    <td className="amount">{money(i.amount)}</td>
                    <td>
                      {i.dueUpon}
                      {i.dueOn ? ` (due ${i.dueOn})` : ""}
                    </td>
                    <td>
                      {money(i.paid)}
                      {i.isPaid.known ? (
                        i.isPaid.value ? " - paid in full" : " - not paid in full"
                      ) : (
                        <>
                          {" "}
                          <Known m={i.isPaid} show={() => ""} />
                        </>
                      )}
                    </td>
                    <td>{chip ? <span className="chip">{chip}</span> : "-"}</td>
                  </>
                ) : (
                  <>
                    <td>
                      <Unknown why={schedule.known ? "" : schedule.reason} />
                    </td>
                    <td>not set</td>
                    <td>{money(summary.perInstallment[kind].paid)}</td>
                    <td>-</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {canManage && agreementState === "executed" ? (
        <details className="fold">
          <summary>
            <span className="btn-like">{schedule.known ? "Replace the schedule" : "Enter the schedule"}</span>
          </summary>
          <form className="form inset" aria-label="Enter the installment schedule" onSubmit={submit}>
            {INSTALLMENTS.map((k) => (
              <div key={k} className="stack tight">
                <div className="field">
                  <label htmlFor={`sched-${k}-amount`}>{INSTALLMENT_TEXT[k]} amount ($)</label>
                  <input
                    className="input"
                    id={`sched-${k}-amount`}
                    name={`sched-${k}-amount`}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    required
                    onInput={(e: FormEvent<HTMLInputElement>) => {
                      const val = e.currentTarget.value;
                      setAmounts((a) => ({ ...a, [k]: val }));
                    }}
                  />
                </div>
                <div className="row2">
                  <div className="field">
                    <label htmlFor={`sched-${k}-upon`}>{INSTALLMENT_TEXT[k]} due upon</label>
                    <input className="input" id={`sched-${k}-upon`} name={`sched-${k}-upon`} type="text" required maxLength={120} placeholder={PLACEHOLDER[k]} />
                  </div>
                  <div className="field">
                    <label htmlFor={`sched-${k}-on`}>{INSTALLMENT_TEXT[k]} due on (optional)</label>
                    <input className="input" id={`sched-${k}-on`} name={`sched-${k}-on`} type="date" />
                  </div>
                </div>
              </div>
            ))}
            {sum ? (
              <p className="muted" data-testid="schedule-sum">
                Sum {money(sum.sum)} of the {money(contract)} contract{sum.matches ? "" : " - must equal the contract"}
              </p>
            ) : (
              <p className="muted" data-testid="schedule-sum" />
            )}
            {schedule.known ? <p className="muted">A schedule can be replaced only until its first invoice.</p> : null}
            <FormError error={error} />
            <div>
              <button className="btn primary" type="submit" disabled={busy}>
                Save the schedule
              </button>
            </div>
          </form>
        </details>
      ) : null}
    </section>
  );
}
