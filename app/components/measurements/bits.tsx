import { type FormEvent, useCallback, useState } from "react";

import { ApiError, newKey } from "../../lib/api";
import { ageText, type MaybeView, type PriceView } from "./view";

/** An unknown value: the word "unknown" and why, never a zero (invariant 6). */
export function Unknown({ why }: { why: string }) {
  return (
    <>
      <span className="unknown">unknown</span>
      <span className="why">{why}</span>
    </>
  );
}

/** A known value shown with `show`, or "unknown" with its reason. */
export function Known<T>({ m, show, why }: { m: MaybeView<T>; show: (v: T) => string; why?: (reason: string) => string }) {
  return m.known ? <>{show(m.value)}</> : <Unknown why={why ? why(m.reason) : m.reason} />;
}

/** One idempotency key per create intent (invariant 4): a retry reuses it, a success starts a new one. */
export function useFormKey(): [string, () => void] {
  const [key, setKey] = useState(newKey);
  const renew = useCallback(() => setKey(newKey()), []);
  return [key, renew];
}

/** The price state as a pill: a glyph and words, never colour alone. A missing price is unknown, never $0. */
export function PricePill({ price, hasProduct }: { price: PriceView | null; hasProduct: boolean }) {
  if (!hasProduct || price === null) return <span className="pill warn" data-state="no-product">No product: unknown</span>;
  if (price.state === "missing") return <span className="pill warn" data-state="missing">No price: unknown</span>;
  if (price.state === "unavailable") return <span className="pill neg" data-state="unavailable">✕ Unavailable</span>;
  if (price.state === "stale") return <span className="pill warn" data-state="stale">! Stale · {ageText(price.ageHours)}</span>;
  if (price.state === "freshness-unknown") return <span className="pill" data-state="freshness-unknown">? Freshness unknown (MAT-7)</span>;
  return <span className="pill pos" data-state="current">✓ Current · {ageText(price.ageHours)}</span>;
}

/**
 * Runs a form's submit: shows the server's message inline on failure, resets the form and reloads on success. On a
 * conflict (409) it also calls `onConflict` with the message, which reloads the screen with the form left open, so
 * the next try uses the current revision or head instead of failing the same way again (invariant 7, review F9).
 * With `conflictShownByCaller`, the caller shows a 409's message itself, where it outlives this form (T12 review
 * F10: a reload can unmount the form that was refused). When `fn` resolves to a `Notice`, the server accepted the
 * request but did not finish it (a 2xx "waiting"): the form still resets and the screen reloads, and the notice's
 * words stay by the form, so a request that did not do what was asked never passes in silence (T14 review F4).
 */
export function useSubmit(onDone: () => void, onConflict?: (message: string) => void, options: { conflictShownByCaller?: boolean } = {}) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = (fn: (form: HTMLFormElement) => Promise<unknown>, after?: () => void) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const outcome = await fn(form);
      form.reset();
      after?.();
      if (outcome instanceof Notice) setNotice(outcome.text);
      onDone();
    } catch (err) {
      const conflict = err instanceof ApiError && err.status === 409;
      if (!(conflict && options.conflictShownByCaller)) setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "That did not save.");
      if (conflict) onConflict?.(err.message);
    } finally {
      setBusy(false);
    }
  };
  return { error, notice, busy, run };
}

/** What a form's submit returns when the server took the request but did not finish it: the words to leave by the form. */
export class Notice {
  constructor(readonly text: string) {}
}

export function FormError({ error }: { error: string | null }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}

/** The words left by a form after a submit the server accepted but did not finish (see useSubmit). */
export function FormNotice({ notice }: { notice: string | null }) {
  return notice ? (
    <p className="notice warn" role="status" data-testid="form-notice">
      {notice}
    </p>
  ) : null;
}
