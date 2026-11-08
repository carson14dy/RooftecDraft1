import { api } from "../../lib/api";
import { FormError, useSubmit } from "../measurements/bits";
import { money, when } from "../measurements/view";
import { type InboundView, KIND_TEXT, waitText } from "./payments-view";

/**
 * Entries that have arrived but are not applied (T14, plan sections 7 and 9). A waiting entry applies once the entry it
 * relates to exists; Resume asks the server to try again (idempotent). A conflict never applies: it needs
 * reconciliation, so it has no Resume.
 */

type Props = { waiting: InboundView[]; conflicts: InboundView[]; canManage: boolean; onDone: () => void; onConflict: (message: string) => void };

function Facts({ r }: { r: InboundView }) {
  return (
    <>
      <b>{KIND_TEXT[r.kind]}</b> {money(r.amount)} <span className="muted">Received {when(r.receivedAt)}</span>{" "}
      {r.mode === "simulated" ? <span className="pill warn">Simulated - not money</span> : <span className="pill">Manual</span>}
      <span className="why">{waitText(r.reason)}</span>
    </>
  );
}

function ResumeForm({ r, onDone, onConflict }: Pick<Props, "onDone" | "onConflict"> & { r: InboundView }) {
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  return (
    <form className="form inset" aria-label="Resume this entry" onSubmit={run(async () => api("POST", `/api/inbound-events/${r.inboundId}/apply`, {}))}>
      <FormError error={error} />
      <div>
        <button className="btn" type="submit" disabled={busy}>
          Resume
        </button>
      </div>
    </form>
  );
}

export function WaitingCard({ waiting, conflicts, canManage, onDone, onConflict }: Props) {
  const empty = waiting.length === 0 && conflicts.length === 0;
  return (
    <section className="panel stack tight" aria-labelledby="waiting-h" data-testid="waiting-panel">
      <h2 id="waiting-h">Waiting entries</h2>
      {empty ? (
        <p className="muted" data-testid="waiting-empty">
          Nothing is waiting.
        </p>
      ) : (
        <ul className="plain-list">
          {waiting.map((r) => (
            <li key={r.inboundId} data-testid="waiting" data-reason={r.reason}>
              <Facts r={r} />
              {canManage ? <ResumeForm r={r} onDone={onDone} onConflict={onConflict} /> : null}
            </li>
          ))}
          {conflicts.map((r) => (
            <li key={r.inboundId} data-testid="conflict">
              <Facts r={r} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
