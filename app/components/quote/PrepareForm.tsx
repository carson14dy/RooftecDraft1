import { type ReactNode, useState } from "react";

import { api } from "../../lib/api";
import { FormError, Known, useFormKey, useSubmit } from "../measurements/bits";
import { cite, type DraftQuoteData, grouped, money } from "../measurements/view";
import { customerText, dollarsText, type QuotePageData } from "./view";

/**
 * Prepare a version (Owner/Admin and the Estimator): freeze today's measurements, prices and these choices into a
 * new version that never changes again. One pricing mode per version, never stacked (PRC-4); each mode shows the
 * live draft's total beside it, unknown with its reason where it is unknown. A typed final price is Owner/Admin's
 * (PRC-11). Extras go on a direct-rate price only. Internal adjustments (LAB-6, LAB-7, PRC-8) show only to people
 * who may see internal costs, and never print. The request carries an idempotency key and the head version this
 * person read; a 409 reloads, so the next try prepares from the newest version.
 */

type Mode = "cash" | "insurance" | "cost-derived" | "final-entered";

interface Props {
  page: QuotePageData;
  draft: DraftQuoteData | null;
  headId: string | null;
  /** The head's number when it is approved: it may be with the customer, and a new version supersedes it for good (review F8). */
  approvedHead: number | null;
  nextNumber: number;
  onPrepared: (id: string) => void;
  onDone: () => void;
}

export function PrepareForm(props: Props) {
  // A fresh form after each version, so nothing typed for one version carries into the next by accident.
  const [round, setRound] = useState(0);
  return <PrepareFields key={round} {...props} onPrepared={(id) => {
    setRound((n) => n + 1);
    props.onPrepared(id);
  }} />;
}

const val = (f: HTMLFormElement, name: string): string => {
  const el = f.elements.namedItem(name);
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ? el.value.trim() : "";
};

function PrepareFields({ page, draft, headId, approvedHead, nextNumber, onPrepared, onDone }: Props) {
  const [key, renew] = useFormKey();
  const { error, busy, run } = useSubmit(onDone, onDone);
  const [mode, setMode] = useState<Mode>("cash");
  const [extraRows, setExtraRows] = useState<number[]>([]);
  const [nextRow, setNextRow] = useState(1);
  const costs = page.can.costs;
  const overhead = page.adjustments?.overheadOverride;

  const addOnIds = (draft?.warnings ?? []).filter((w) => w.code === "addon-unset").map((w) => w.constant);
  const totalWhy = (reason: string) => (reason.includes("pitch add-on") ? cite(reason, addOnIds) : reason);
  const sections = draft?.sections ?? [];
  // LAB-6: sections whose labor is unknown only because LAB-4 is unset (the server checks the full rule again).
  const bandUnknown = new Set((draft?.warnings ?? []).filter((w) => w.code === "labor-band-unknown" && w.constant === "LAB-4" && w.sectionId).map((w) => w.sectionId!));
  const inLabor = sections.filter((s) => s.scope.kind === "in-scope" && s.layers === 1 && s.area.squares.known);
  const lab6 = inLabor.filter((s) => bandUnknown.has(s.id));

  let prepared = "";
  const submit = run(async (f) => {
    const pricing =
      mode === "cash" || mode === "insurance"
        ? { mode: "direct-rate", basis: mode }
        : mode === "cost-derived"
          ? { mode }
          : { mode, total: dollarsText(val(f, "typed-total")) };
    const extras =
      mode === "cash" || mode === "insurance"
        ? extraRows
            .map((r) => ({ description: val(f, `extra-description-${r}`), amount: dollarsText(val(f, `extra-amount-${r}`)) }))
            .filter((e) => e.description !== "" || e.amount !== "")
            .map((e, i) => ({ description: customerText(e.description, `Extra line ${i + 1}`), amount: e.amount }))
        : [];
    const workNotIncluded = val(f, "work-not-included")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l !== "")
      .map((l, i) => customerText(l, `Work-not-included line ${i + 1}`));
    const body: Record<string, unknown> = { idempotencyKey: key, expectedHeadVersionId: headId, pricing, extras, workNotIncluded };
    if (costs) {
      body.laborOverrides = lab6
        .map((s) => ({ sectionId: s.id, amount: dollarsText(val(f, `lab6-amount-${s.id}`)), reason: val(f, `lab6-reason-${s.id}`) }))
        .filter((o) => o.amount !== "" || o.reason !== "");
      body.steepAddOns = inLabor
        .map((s) => ({ sectionId: s.id, perSquare: dollarsText(val(f, `lab7-amount-${s.id}`)), reason: val(f, `lab7-reason-${s.id}`) }))
        .filter((a) => a.perSquare !== "" || a.reason !== "");
      const pct = val(f, "overhead-percent").replace(/[%\s]/g, "");
      const why = val(f, "overhead-reason");
      if (overhead?.allowed && (pct !== "" || why !== "")) body.overheadOverride = { percent: pct, reason: why };
    }
    const r = await api<{ version: { id: string } }>("POST", `/api/projects/${page.project.id}/quote-versions`, body);
    prepared = r.version.id;
  }, () => {
    renew();
    onPrepared(prepared);
  });

  const direct = mode === "cash" || mode === "insurance";
  const choice = (m: Mode, title: string, live: ReactNode, hint: string) => (
    <label className="choice" data-mode={m}>
      <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} />
      <span>
        <b>{title}</b>
        <small>{hint}</small>
        <span className="live">{live}</span>
      </span>
    </label>
  );

  return (
    <form className="form" aria-label="Prepare a version" onSubmit={submit} data-testid="prepare-form">
      <fieldset className="modes">
        <legend className="label">Pricing mode, one per version (PRC-4)</legend>
        {choice(
          "cash",
          "Direct-rate cash",
          <>Live draft: {draft ? <Known m={draft.directRate.cash.total} show={money} why={totalWhy} /> : "loading"}</>,
          "Billable squares at the cash rate (PRC-1), plus the pitch add-on",
        )}
        {choice(
          "insurance",
          "Direct-rate insurance",
          <>Live draft: {draft ? <Known m={draft.directRate.insurance.total} show={money} why={totalWhy} /> : "loading"}</>,
          "Billable squares at the insurance rate (PRC-2), plus the pitch add-on",
        )}
        {choice(
          "cost-derived",
          "Cost-derived",
          <>Live draft: {draft ? <Known m={draft.costDerived.total} show={money} /> : "loading"}</>,
          "Direct cost with overhead and margin (PRC-5, PRC-6)",
        )}
        {page.can.priceFinal
          ? choice("final-entered", "Typed final price", <>Typed below</>, "The whole roof price, typed by Owner/Admin (PRC-11)")
          : null}
      </fieldset>

      {mode === "final-entered" ? (
        <div className="field">
          <label htmlFor="typed-total">Typed final price, dollars</label>
          <input className="input" id="typed-total" name="typed-total" inputMode="decimal" autoComplete="off" required placeholder="for example 12500.00" />
          <span className="hint">More than zero, at most 2 decimals. Extras are not added to a typed price.</span>
        </div>
      ) : null}

      {direct ? (
        <div className="field">
          <span className="label">Extra lines</span>
          <span className="hint">Added to the direct-rate price, each printed with its amount (PRC-4). Up to 20.</span>
          {extraRows.map((r, i) => (
            <div className="extra-row" key={r} data-extra={i + 1}>
              <input className="input" name={`extra-description-${r}`} aria-label={`Extra line ${i + 1}, description`} placeholder="Description" maxLength={120} />
              <input className="input" name={`extra-amount-${r}`} aria-label={`Extra line ${i + 1}, dollars`} placeholder="Dollars" inputMode="decimal" />
              <button className="btn" type="button" onClick={() => setExtraRows(extraRows.filter((x) => x !== r))} aria-label={`Remove extra line ${i + 1}`}>
                Remove
              </button>
            </div>
          ))}
          {extraRows.length < 20 ? (
            <div>
              <button
                className="btn"
                type="button"
                onClick={() => {
                  setExtraRows([...extraRows, nextRow]);
                  setNextRow(nextRow + 1);
                }}
              >
                + Add an extra line
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="field">
        <label htmlFor="work-not-included">Work not included</label>
        {draft && draft.workNotIncluded.length > 0 ? (
          <ul className="plain-list fixed-lines" aria-label="Printed from the excluded sections">
            {draft.workNotIncluded.map((w) => (
              <li key={w.sectionId}>
                <b>{w.name}</b>: {w.reason} <span className="muted">(printed from the excluded section)</span>
              </li>
            ))}
          </ul>
        ) : null}
        <textarea className="input" id="work-not-included" name="work-not-included" rows={3} placeholder="One item per line, for example: Gutters and downspouts" />
        <span className="hint">
          One item per line, up to 20; each prints as typed (S15). With none, the PDF says "None listed."
        </span>
      </div>

      {costs ? (
        <div className="internal-box stack tight" data-testid="prepare-internal">
          <h3 className="sub-head">Internal adjustments</h3>
          <p className="muted">
            Never printed. They change labor, D, the cost-derived price and the margin floor, never a direct-rate customer price. Each needs a reason.
          </p>
          <fieldset className="adjust">
            <legend className="label">Labor entered by hand (LAB-6)</legend>
            {lab6.length === 0 ? (
              <p className="muted">No section has labor unknown for LAB-4 alone.</p>
            ) : (
              lab6.map((s) => (
                <div className="adjust-row" key={s.id}>
                  <b>{s.name}</b>
                  <input className="input" name={`lab6-amount-${s.id}`} aria-label={`${s.name}: labor, dollars (LAB-6)`} placeholder="Labor, dollars" inputMode="decimal" />
                  <input className="input" name={`lab6-reason-${s.id}`} aria-label={`${s.name}: why (LAB-6)`} placeholder="Why" maxLength={500} />
                </div>
              ))
            )}
          </fieldset>
          <fieldset className="adjust">
            <legend className="label">Steep add-on per square (LAB-7)</legend>
            {inLabor.length === 0 ? (
              <p className="muted">No asphalt section in scope with one layer and a measured area.</p>
            ) : (
              inLabor.map((s) => (
                <div className="adjust-row" key={s.id}>
                  <b>
                    {s.name}
                    {s.area.squares.known ? <span className="muted">, {grouped(s.area.squares.value)} sq</span> : null}
                  </b>
                  <input className="input" name={`lab7-amount-${s.id}`} aria-label={`${s.name}: add-on per square, dollars (LAB-7)`} placeholder="Per square, dollars" inputMode="decimal" />
                  <input className="input" name={`lab7-reason-${s.id}`} aria-label={`${s.name}: why (LAB-7)`} placeholder="Why" maxLength={500} />
                </div>
              ))
            )}
          </fieldset>
          <fieldset className="adjust" disabled={!overhead?.allowed}>
            <legend className="label">Overhead override (PRC-8)</legend>
            {overhead && !overhead.allowed ? <p className="why" data-testid="overhead-refused">{overhead.reason}</p> : null}
            {overhead?.allowed && overhead.max ? <p className="hint">Up to the company maximum of {grouped(overhead.max)}%.</p> : null}
            <div className="adjust-row">
              <b>Overhead</b>
              <input className="input" name="overhead-percent" aria-label="Overhead override, percent (PRC-8)" placeholder="Percent" inputMode="decimal" />
              <input className="input" name="overhead-reason" aria-label="Overhead override, why (PRC-8)" placeholder="Why" maxLength={500} />
            </div>
          </fieldset>
        </div>
      ) : null}

      {approvedHead !== null ? (
        <p className="notice warn" role="note" data-testid="supersede-warning">
          Version {approvedHead} is approved and may already be with the customer. Preparing version {nextNumber} means version {approvedHead} can
          no longer be accepted, even if version {nextNumber} is later returned or voided.
        </p>
      ) : null}
      <FormError error={error} />
      <div className="actions-left">
        <button className="btn primary" type="submit" disabled={busy}>
          Prepare version {nextNumber}
        </button>
        <span className="btn-note">Freezes today's inputs. Owner/Admin approves it before it goes to the customer.</span>
      </div>
    </form>
  );
}
