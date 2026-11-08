import { useState } from "react";

import { api } from "../../lib/api";
import { Icon } from "../Icon";
import { FormError, useSubmit } from "../measurements/bits";
import { type AgreementView, holdFacts, holdReasonText, PENDING } from "./view";

/**
 * The order hold (S32, CLK-7): "Order materials" stays disabled, with every reason listed beside it, until the hold can
 * be released. Releasing records work commenced; material orders themselves arrive with T15. The Owner override is
 * offered only when the server says it may be (both windows ended, the oral notice and every acknowledgment on record):
 * it bridges the unset mail grace (CLK-6), never shortens a window, and needs a reason. A blocked button never sends.
 */

interface Props {
  agreement: AgreementView | null;
  /** The order gate's reasons when there is no executed agreement (GET /agreement's orderGate). */
  gateReasons: readonly string[];
  canManage: boolean;
  onDone: () => void;
  onConflict: (message: string) => void;
}

export function HoldActions({ agreement, gateReasons, canManage, onDone, onConflict }: Props) {
  const [note, setNote] = useState<string | null>(null);
  const a = agreement && agreement.state !== "voided" ? agreement : null;
  const hold = a?.hold ?? null;
  const releasable = hold?.status === "releasable";
  const released = hold?.status === "released";
  const reasons =
    hold === null
      ? gateReasons.length > 0
        ? gateReasons.map((r) => holdReasonText(r as never, null))
        : ["No executed agreement"]
      : hold.status === "held" || hold.status === "cancelled"
        ? hold.reasons.map((r) => holdReasonText(r, a))
        : released
          ? ["Hold released; work commenced recorded. Material orders arrive with T15."]
          : [];
  const blocked = !releasable || !canManage;
  const release = useSubmit(onDone, (m) => onConflict(m), { conflictShownByCaller: true });
  const override = useSubmit(onDone, (m) => onConflict(m), { conflictShownByCaller: true });
  const canOverride = canManage && hold?.status === "held" && hold.canOverride;
  const overrideWhy = !canManage
    ? "Owner/Admin releases the hold."
    : hold === null || hold.status === "cancelled"
      ? "No executed agreement to release."
      : released
        ? "The hold is already released."
        : releasable
          ? "The computed release time has passed: release without an override."
          : hold.reasons.includes("holiday_table_gap")
            ? "No override: a cancellation window is unknown (CLK-5 holiday table)."
            : hold.reasons.includes("windows_open")
            ? "An override waits until both cancellation windows have ended."
            : hold.reasons.includes("oral_notice_missing") || hold.reasons.includes("acknowledgment_missing")
              ? "An override needs the oral notice and every acknowledgment on record (S24)."
              : null;

  return (
    <section className="panel stack tight hold-panel hold-card" aria-labelledby="hold-h" data-testid="hold-actions">
      <header className="hold-head">
        <span className="icon-tile">
          <Icon name="lock" size={24} />
        </span>
        <div>
          <h2 id="hold-h">Order hold</h2>
          <p>Material orders and dispatch wait for the hold's release.</p>
        </div>
        <span className={`pill ${released ? "pos" : releasable ? "accent" : "warn"}`} data-testid="hold-chip">
          {released ? "Hold released" : releasable ? "Can be released" : hold?.status === "cancelled" ? "Blocked: cancelled" : "On hold"}
        </span>
      </header>
      <dl className="kv hold-facts" data-testid="hold-facts">
        {holdFacts(agreement).map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>{f.open ? <span className={`pill accent${f.value.length > 28 ? " long" : ""}`}>{f.value}</span> : f.value}</dd>
          </div>
        ))}
      </dl>
      {!released && !releasable ? (
        <p className="notice caution hold-warning">
          <Icon name="info" size={20} />
          <span>Do not order until the hold is resolved.</span>
        </p>
      ) : null}
      {note ? (
        <p className="ok-note" role="status" data-testid="hold-note">
          {note}
        </p>
      ) : null}
      <form
        className="stack tight"
        aria-label="Order materials"
        onSubmit={(e) => {
          if (blocked) {
            e.preventDefault();
            return;
          }
          void release.run(
            () => api("POST", `/api/agreements/${a!.id}/release-hold`, { revision: a!.revision }),
            () => setNote("Hold released; work commenced recorded. Material orders arrive with T15."),
          )(e);
        }}
      >
        <div>
          <button className="btn primary" type="submit" disabled={release.busy} aria-disabled={blocked ? "true" : undefined} aria-describedby="order-why" data-testid="order-materials">
            <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d={blocked ? "M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z" : "M5 12h14M13 6l6 6-6 6"} />
            </svg>
            {released ? "Hold released" : "Order materials"}
          </button>
        </div>
        <ul className="plain-list" id="order-why" data-testid="order-why">
          {reasons.map((r) => (
            <li className={released ? "muted" : "why"} key={r}>
              {r}
            </li>
          ))}
          {releasable && canManage ? <li className="muted">Releasing records work commenced. Material orders arrive with T15.</li> : null}
          {!canManage && !released ? <li className="muted">Owner/Admin releases the hold.</li> : null}
        </ul>
        <FormError error={release.error} />
      </form>

      {a && a.state === "executed" && !released ? (
        <details className="fold" open={canOverride || undefined}>
          <summary>
            <span className="btn-like">Owner override</span>
          </summary>
          <form
            className="form inset"
            aria-label="Owner override"
            onSubmit={(e) => {
              if (!canOverride) {
                e.preventDefault();
                return;
              }
              void override.run(
                (f) => {
                  const reason = (f.elements.namedItem("override-reason") as HTMLTextAreaElement).value.trim();
                  return api("POST", `/api/agreements/${a.id}/release-hold`, { revision: a.revision, override: { reason } });
                },
                () => setNote("Hold released by an Owner override; work commenced recorded. Material orders arrive with T15."),
              )(e);
            }}
          >
            <p className="notice warn" data-testid="override-note">
              The override only bridges the unset mail grace (CLK-6) after both cancellation windows have ended. It never shortens a window - {PENDING}.
            </p>
            <div className="field">
              <label htmlFor="override-reason">Why release now</label>
              <textarea className="input" id="override-reason" name="override-reason" required maxLength={500} rows={2} disabled={!canOverride} />
            </div>
            {overrideWhy && !canOverride ? (
              <p className="why" id="override-why" data-testid="override-why">
                {overrideWhy}
              </p>
            ) : null}
            <FormError error={override.error} />
            <div>
              <button className="btn" type="submit" disabled={override.busy} aria-disabled={canOverride ? undefined : "true"} aria-describedby={canOverride ? undefined : "override-why"} data-testid="override-submit">
                Release with an Owner override
              </button>
            </div>
          </form>
        </details>
      ) : null}
    </section>
  );
}
