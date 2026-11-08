import { api } from "../../lib/api";
import { FormError, FormNotice, Notice, useSubmit } from "../measurements/bits";
import { money, when } from "../measurements/view";
import { canResume, type InboundView, KIND_TEXT, resumeOutcome, waitLine } from "./payments-view";

/**
 * Entries that have arrived but are not applied (T14, plan sections 7 and 9). Each row says why in words, with the
 * server's one sentence on what to do. A waiting entry applies once what it waits for exists (the entry it relates to,
 * the schedule, the receipt's details); Resume asks the server to try again (idempotent) and says what the server
 * answered when the entry still did not apply. A refused entry and a conflict never apply, so they have no Resume
 * (T14 review F4).
 */

type Props = { waiting: InboundView[]; conflicts: InboundView[]; canManage: boolean; onDone: () => void; onConflict: (message: string) => void };

function Facts({ r }: { r: InboundView }) {
  const line = waitLine(r.reason, r.detail);
  return (
    <>
      <b>{KIND_TEXT[r.kind]}</b> {money(r.amount)} <span className="muted">Received {when(r.receivedAt)}</span>{" "}
      {r.mode === "simulated" ? <span className="pill warn">Simulated - not money</span> : <span className="pill">Manual</span>}
      <span className="why">{line.label}</span>
      {line.detail ? (
        <p className="muted" data-testid="waiting-detail">
          {line.detail}
        </p>
      ) : null}
    </>
  );
}

function ResumeForm({ r, onDone, onConflict }: Pick<Props, "onDone" | "onConflict"> & { r: InboundView }) {
  const { error, notice, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  return (
    <form
      className="form inset"
      aria-label="Resume this entry"
      onSubmit={run(async () => {
        const answer = await api<{ status?: string; reason?: string }>("POST", `/api/inbound-events/${r.inboundId}/apply`, {});
        const text = resumeOutcome(answer);
        return text === null ? undefined : new Notice(text);
      })}
    >
      <FormError error={error} />
      <FormNotice notice={notice} />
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
              {canManage && canResume(r.reason) ? <ResumeForm r={r} onDone={onDone} onConflict={onConflict} /> : null}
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
