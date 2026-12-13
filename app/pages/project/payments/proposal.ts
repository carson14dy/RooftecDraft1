// The Owner's or an Admin's decision on a General contractor's proposed work day (A36a-1c), made on the Payments page's lien card: Accept, or Return with a reason.
// The request is Production's own (`runWorkDayDecision`, POST /api/work-day-proposals/:id/decision) on the press guards Production uses (offline sends nothing, a second press while one
// runs sends nothing). One idempotency key per intent: the same words replay the key, other words are a new intent, and a refusal that says the record moved ends the intent.
// The server's refusal sentence is the answer; the page adds nothing it did not send.
import { keyFor, type KeyBook } from "../materials/actions";
import { type Outcome, press, runWorkDayDecision } from "../production/save";
import { t } from "./words";

export interface DecideEnv {
  id: string;
  decision: "accepted" | "returned";
  /** The typed reason; used for a return only. */
  reason: string;
  online: boolean;
  /** The page's one-press-at-a-time flag. */
  busy: { current: boolean };
  keys: KeyBook;
}

/**
 * Accept with the page held busy (`hold(true)`) for the request and released (`hold(false)`) on every answer: done, refusal, 409, offline, or a throw. A null press (another decision
 * already running) holds nothing and releases nothing: the other press's busy is its own.
 */
export async function acceptProposal(e: DecideEnv, hold: (on: boolean) => void): Promise<Outcome | null> {
  if (e.busy.current) return null;
  hold(true);
  try {
    const o = await decideProposal(e);
    if (o) hold(false);
    return o;
  } catch (err) {
    hold(false);
    throw err;
  }
}

/** One press of Accept or Return. Null: another press was running, so nothing was sent and the first press's answer is the one that counts. */
export async function decideProposal(e: DecideEnv): Promise<Outcome | null> {
  const returning = e.decision === "returned";
  const reason = returning ? e.reason.trim() : "";
  const intent = `${e.decision}:${e.id}`;
  const key = keyFor(e.keys, intent, { reason });
  const o = await press({ what: returning ? t("Returning a work day") : t("Accepting a work day"), online: e.online, busy: e.busy, run: () => runWorkDayDecision(e.id, e.decision, reason, key) });
  if (o && !o.done && o.reload) e.keys.delete(intent);
  return o;
}
