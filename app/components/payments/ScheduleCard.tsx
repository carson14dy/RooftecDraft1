import { type FormEvent, useState } from "react";

import { api } from "../../lib/api";
import { Icon } from "../Icon";
import { Known, FormError, Unknown, useFormKey, useSubmit } from "../measurements/bits";
import { money } from "../measurements/view";
import { amountText, CAP_CHECK_TEXT, INSTALLMENT_TEXT, INSTALLMENTS, type InstallmentKind, lienWaiverChip, scheduleRequest, type ScheduleView, scheduleSum, type SummaryView } from "./payments-view";

/**
 * The installment schedule (T14 plan section 9): three rows with the amount Owner/Admin entered (or unknown, never
 * $0.00), due-upon, paid status and the lien-waiver chip, and the Owner/Admin entry form. Money is the server's text.
 * The form sends the schedule this screen saw, so a schedule another Owner/Admin entered meanwhile is refused
 * (409 schedule_moved, shown in the banner) instead of superseded in silence (T14 review F17).
 */

const PLACEHOLDER: Record<InstallmentKind, string> = { deposit: "Signing", progress: "Tear-off complete", final: "Completion" };

/** The three amounts as the server's dollar text, read exactly as the live sum line reads them; null when any is refused. */
export function scheduleAmounts(raw: Record<InstallmentKind, string>): Record<InstallmentKind, string> | null {
  const out = {} as Record<InstallmentKind, string>;
  for (const k of INSTALLMENTS) {
    const t = amountText(raw[k]);
    if (t === null) return null;
    out[k] = t;
  }
  return out;
}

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
    const dueUpon: Record<string, string> = {};
    const dueOn: Record<string, string> = {};
    const read = scheduleAmounts({ deposit: v("sched-deposit-amount"), progress: v("sched-progress-amount"), final: v("sched-final-amount") });
    if (!read) throw new Error("Enter each amount like 925.00 or 2,775.00.");
    for (const k of INSTALLMENTS) {
      dueUpon[k] = v(`sched-${k}-upon`);
      if (v(`sched-${k}-on`)) dueOn[k] = v(`sched-${k}-on`);
    }
    await api("POST", `/api/agreements/${agreementId}/payment-schedules`, scheduleRequest(key, read, dueUpon, dueOn, schedule));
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
                    <td className="amount" data-label="Amount">{money(i.amount)}</td>
                    <td data-label="Due upon">
                      {i.dueUpon}
                      {i.dueOn ? ` (due ${i.dueOn})` : ""}
                    </td>
                    <td data-label="Paid">
                      <span className="paid-amount">{money(i.paid)}</span>
                      {i.isPaid.known ? (
                        i.isPaid.value ? (
                          <span className="pill money-paid">
                            <Icon name="check" size={16} />
                            paid in full
                          </span>
                        ) : (
                          <span className="pill money-open">not paid in full</span>
                        )
                      ) : (
                        <>
                          {" "}
                          <Known m={i.isPaid} show={() => ""} />
                        </>
                      )}
                    </td>
                    <td data-label="Lien waiver">{chip ? <span className="chip">{chip}</span> : "no lien waiver"}</td>
                  </>
                ) : (
                  <>
                    <td data-label="Amount">
                      <Unknown why={schedule.known ? "" : schedule.reason} />
                    </td>
                    <td data-label="Due upon">not set</td>
                    <td data-label="Paid">{money(summary.perInstallment[kind].paid)}</td>
                    <td data-label="Lien waiver">no lien waiver</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {canManage && agreementState === "executed" ? (
        <details className={schedule.known ? "fold" : "fold fold-primary"}>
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
