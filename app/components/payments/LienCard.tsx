import { api } from "../../lib/api";
import { FormError, Known, Unknown, useFormKey, useSubmit } from "../measurements/bits";
import type { LienView, WorkDayView } from "./payments-view";

/**
 * The contractor's own work days on the job (T14, plan section 9). The lien-statement deadline counts from the last one
 * and is provisional - counsel; with CLK-9 unset it is unknown, never a number of days. A work day is corrected by a new
 * row; the corrected row stays as recorded.
 */

type Props = {
  agreementId: string;
  agreementState: "executed" | "cancelled";
  lien: LienView;
  today: string;
  canManage: boolean;
  onDone: () => void;
  onConflict: (message: string) => void;
};
type Shared = Pick<Props, "agreementId" | "today" | "onDone" | "onConflict">;

function CorrectForm({ w, agreementId, today, onDone, onConflict }: Shared & { w: WorkDayView }) {
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const [key, renew] = useFormKey();
  const id = `fix-${w.id}`;
  return (
    <details className="fold">
      <summary>
        <span className="btn-like">Correct</span>
      </summary>
      <form
        className="form inset"
        aria-label={`Correct ${w.day}`}
        onSubmit={run(async (f) => {
          const day = (f.elements.namedItem(`${id}-day`) as HTMLInputElement).value;
          await api("POST", `/api/agreements/${agreementId}/work-days`, { idempotencyKey: key, day, correctsId: w.id });
        }, renew)}
      >
        <div className="field">
          <label htmlFor={`${id}-day`}>Correct day</label>
          <input className="input" id={`${id}-day`} name={`${id}-day`} type="date" required max={today} />
        </div>
        <FormError error={error} />
        <div>
          <button className="btn" type="submit" disabled={busy}>
            Save the correction
          </button>
        </div>
      </form>
    </details>
  );
}

function LogForm({ agreementId, today, onDone, onConflict }: Shared) {
  const { error, busy, run } = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  const [key, renew] = useFormKey();
  return (
    <details className="fold">
      <summary>
        <span className="btn-like">Log a work day</span>
      </summary>
      <form
        className="form inset"
        aria-label="Log a work day"
        onSubmit={run(async (f) => {
          const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value.trim();
          const note = v("work-note");
          await api("POST", `/api/agreements/${agreementId}/work-days`, { idempotencyKey: key, day: v("work-day"), ...(note ? { note } : {}) });
        }, renew)}
      >
        <div className="field">
          <label htmlFor="work-day">Day</label>
          <input className="input" id="work-day" name="work-day" type="date" required defaultValue={today} max={today} />
        </div>
        <div className="field">
          <label htmlFor="work-note">Note (optional)</label>
          <input className="input" id="work-note" name="work-note" type="text" maxLength={500} autoComplete="off" />
        </div>
        <FormError error={error} />
        <div>
          <button className="btn" type="submit" disabled={busy}>
            Log the day
          </button>
        </div>
      </form>
    </details>
  );
}

export function LienCard({ agreementId, agreementState, lien, today, canManage, onDone, onConflict }: Props) {
  const shared = { agreementId, today, onDone, onConflict };
  const manage = canManage && agreementState === "executed";
  const byId = new Map(lien.workDays.map((w) => [w.id, w]));
  return (
    <section className="panel stack" aria-labelledby="lien-h" data-testid="lien-panel">
      <header>
        <div>
          <h2 id="lien-h">Work days and the lien deadline</h2>
          <p>The contractor's own work days on this job. The lien-statement deadline counts from the last one.</p>
        </div>
      </header>
      <p data-testid="lien-deadline">
        <b>Lien deadline</b>{" "}
        {lien.lienDeadline.known ? `${lien.lienDeadline.value} (${lien.lienDeadlineLabel})` : <Unknown why={lien.lienDeadline.reason} />}
      </p>
      <p data-testid="last-work-day">
        <b>Last work day</b> <Known m={lien.lastWorkDay} show={(d) => d} />
      </p>
      <ul className="work-day-list">
        {lien.workDays.map((w) => (
          <li key={w.id} data-testid="work-day" data-superseded={String(w.superseded)}>
            <b>{w.day}</b>
            {w.superseded ? <span className="pill warn">corrected</span> : null}
            {w.correctsId ? <span className="muted"> correction of {byId.get(w.correctsId)?.day ?? "an earlier day"}</span> : null}
            {w.note ? <span> {w.note}</span> : null}
            <span className="muted"> Entered by {w.entered.name ?? "a former member"}</span>
            {manage && !w.superseded ? <CorrectForm w={w} {...shared} /> : null}
          </li>
        ))}
      </ul>
      {manage ? <LogForm {...shared} /> : null}
    </section>
  );
}
