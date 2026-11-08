import type { ReactNode } from "react";

import { Icon } from "../Icon";
import { Known, Unknown } from "../measurements/bits";
import { cite, type FloorView, grouped, money, when } from "../measurements/view";
import { WarningsSummary } from "../measurements/WarningsSummary";
import { VersionActions } from "./VersionActions";
import { StatePills } from "./VersionList";
import { BACK_SOLVED_BASIS, CLOSED_TEXT, type DocumentLineView, FLOOR_BASIS, modeText, NOT_APPROVED, noPdfText, personText, shortHash, type VersionDetailData, validFor } from "./view";

/**
 * One version: what the customer will see (the exact lines of the PDF, from the stored document once approved),
 * the warnings frozen with it (they never block finalizing, FX06), the internal figures for people who may see
 * internal costs, and its record: who prepared, approved or accepted it, its hashes checked on read, and the
 * inputs it pins. Nothing here is re-priced: the version is read as it was frozen.
 */

const FLOOR_TEXT = { "floor not checked": "Floor not checked", "at or above floor": "At or above the floor", "below floor": "Below the floor" } as const;

function Floor({ f, why }: { f: FloorView; why: (reason: string) => string }) {
  return f.known ? <>{FLOOR_TEXT[f.value]}</> : <Unknown why={`floor not checked: ${why(f.reason)}`} />;
}

const pct = (v: string) => `${grouped(v)}%`;

/** The PDF's lines as they print: sizes in points become the preview's sizes, gaps its spacing. */
function DocPreview({ lines }: { lines: DocumentLineView[] }) {
  return (
    <div className="doc-preview">
      <div className="doc-page" data-testid="doc-preview" role="document" aria-label="Customer document preview">
        {lines.map((l, i) => (
          <p key={i} className={`doc-line${l.bold ? " bold" : ""}`} data-size={l.size ?? 10} data-gap={l.gap ?? 0}>
            {l.text}
          </p>
        ))}
      </div>
    </div>
  );
}

/** The customer-facing lines of the version: the base price, each extra line and the total, from the frozen view. */
function QuoteLines({ detail }: { detail: VersionDetailData }) {
  const v = detail.version;
  const view = detail.view;
  return (
    <section className="panel" aria-labelledby="lines-h" data-testid="quote-lines">
      <header>
        <div>
          <h2 id="lines-h">{v.state === "draft" ? "Draft quote" : "Quote lines"}</h2>
          <p>Version {v.number}. Customer amounts only.{view.internal ? " Internal figures stay in the fold below." : ""}</p>
        </div>
      </header>
      <div className="lines-wrap">
        <table className="lines-table">
          <thead>
            <tr>
              <th>Line</th>
              <th>Basis</th>
              <th className="n">Customer amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <b>Base price</b>
              </td>
              <td>{modeText(v.pricing)}</td>
              <td className="n">
                <Known m={view.base} show={money} />
              </td>
            </tr>
            {view.extras.map((e, i) => (
              <tr key={`${i}-${e.description}`}>
                <td>
                  <b>{e.description}</b>
                </td>
                <td>Extra line</td>
                <td className="n">{money(e.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2}>Total customer price</td>
              <td className="n">
                <Known m={view.total} show={money} />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

function Internal({ detail }: { detail: VersionDetailData }) {
  const i = detail.view.internal;
  if (!i) return null;
  const names = new Map(detail.view.draft.sections.map((s) => [s.id, s.name]));
  const scope = detail.view.draft.directCost?.scope;
  // A figure left unknown by the customer pitch add-on names the constant it waits on (review F28).
  const addOnIds = detail.warnings.filter((w) => w.code === "addon-unset").map((w) => w.constant);
  const why = (reason: string) => (reason.includes("pitch add-on") ? cite(reason, addOnIds) : reason);
  return (
    <details className="panel internal-fold" data-testid="version-internal">
      <summary>
        <span className="icon-tile sm">
          <Icon name="lock" size={20} />
        </span>
        <span className="fold-text">
          <h2 id="internal-h">Internal figures</h2>
          <span>Internal cost review. Frozen with this version; cost basis and margin are never printed.</span>
        </span>
        <span className="fold-chevron" aria-hidden="true" />
      </summary>
      <dl className="kv compact">
        <div>
          <dt>Labor</dt>
          <dd>
            <Known m={i.labor} show={money} />
          </dd>
        </div>
        <div>
          <dt>Materials</dt>
          <dd>
            <Known m={i.materials} show={money} />
          </dd>
        </div>
        <div>
          <dt>
            D, direct cost{scope ? <small>{scope}</small> : null}
          </dt>
          <dd>
            <Known m={i.directCost} show={money} />
          </dd>
        </div>
        <div>
          <dt>
            h, overhead<small>{i.overheadOverride ? "override (PRC-8)" : "company setting (PRC-5)"}</small>
          </dt>
          <dd>
            <Known m={i.overheadPct} show={pct} />
            {i.overheadOverride?.reason ? <span className="sub">Why: {i.overheadOverride.reason}</span> : null}
          </dd>
        </div>
        <div>
          <dt>
            m, margin<small>PRC-6</small>
          </dt>
          <dd>
            <Known m={i.marginPct} show={pct} />
          </dd>
        </div>
        <div>
          <dt>S, cost-derived price</dt>
          <dd>
            <Known m={i.costDerivedTotal} show={money} />
          </dd>
        </div>
        <div>
          <dt>
            Back-solved margin<small>this version's price against D and h: {BACK_SOLVED_BASIS}</small>
          </dt>
          <dd data-testid="implied-margin">
            <Known m={i.impliedMargin} show={pct} why={why} />
          </dd>
        </div>
        <div>
          <dt>
            Excise<small>MNY-4</small>
          </dt>
          <dd>
            <Known m={i.excise} show={money} />
          </dd>
        </div>
        <div>
          <dt>Margin net of excise</dt>
          <dd data-testid="net-of-excise">
            <Known m={i.impliedMarginNetOfExcise} show={pct} why={why} />
          </dd>
        </div>
        <div>
          <dt>
            Margin floor<small>PRC-7, on {FLOOR_BASIS}; a note at approval, never a block</small>
          </dt>
          <dd data-testid="floor">
            <Floor f={i.floorCheck} why={why} />
          </dd>
        </div>
      </dl>
      {i.laborOverrides.length > 0 || i.steepAddOns.length > 0 ? (
        <ul className="plain-list adjust-list">
          {i.laborOverrides.map((o) => (
            <li key={`l-${o.sectionId}`}>
              <b>{names.get(o.sectionId) ?? "Section"}</b>: labor entered by hand (LAB-6), {money(o.amount)}. Why: {o.reason}
            </li>
          ))}
          {i.steepAddOns.map((a) => (
            <li key={`s-${a.sectionId}`}>
              <b>{names.get(a.sectionId) ?? "Section"}</b>: steep add-on (LAB-7), {money(a.perSquare)} per square. Why: {a.reason}
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}

function Record({ detail }: { detail: VersionDetailData }) {
  const v = detail.version;
  const h = detail.hashes;
  const sections = Object.keys(detail.pins.sectionRevisions).length;
  return (
    <section className="panel" aria-labelledby="record-h" data-testid="version-record">
      <header>
        <div>
          <h2 id="record-h">Record</h2>
          <p>Checked against the stored bytes on every read.</p>
        </div>
      </header>
      <dl className="kv compact wrap">
        {v.prepared ? (
          <div>
            <dt>Prepared</dt>
            <dd>{personText(v.prepared, when)}</dd>
          </div>
        ) : null}
        {v.approved ? (
          <div>
            <dt>Approved</dt>
            <dd>{personText(v.approved, when)}</dd>
          </div>
        ) : null}
        {v.issued ? (
          <div>
            <dt>Issued</dt>
            <dd>{personText(v.issued, when)}</dd>
          </div>
        ) : null}
        {v.closed ? (
          <div>
            <dt>{CLOSED_TEXT[v.state] ?? "Closed"}</dt>
            <dd>{personText(v.closed, when)}</dd>
          </div>
        ) : null}
        {v.accepted ? (
          <div>
            <dt>Accepted</dt>
            <dd>{personText(v.accepted, when)}</dd>
          </div>
        ) : null}
        <div>
          <dt>Priced at</dt>
          <dd>
            {when(v.pricedAt)}, constants v{v.constantsVersion}
          </dd>
        </div>
        <div>
          <dt>Frozen inputs</dt>
          <dd>
            <span className="hash">{shortHash(h.snapshotSha256)}</span> {h.snapshotVerified ? "verified" : <span className="why">does not match its hash</span>}
          </dd>
        </div>
        <div>
          <dt>Customer PDF</dt>
          <dd data-testid="document-hash">
            {h.documentSha256 ? (
              <>
                <span className="hash">{shortHash(h.documentSha256)}</span>{" "}
                {h.documentVerified ? "verified" : <span className="why">does not match its hash</span>}
              </>
            ) : (
              noPdfText(v)
            )}
          </dd>
        </div>
        <div>
          <dt>Pinned</dt>
          <dd>
            {detail.pins.measurementIds.length} {detail.pins.measurementIds.length === 1 ? "measurement" : "measurements"}, {sections} {sections === 1 ? "section" : "sections"}
            {detail.pins.priceEventIds ? `, ${detail.pins.priceEventIds.length} price ${detail.pins.priceEventIds.length === 1 ? "event" : "events"}` : ""}
          </dd>
        </div>
      </dl>
    </section>
  );
}

interface DetailProps {
  detail: VersionDetailData;
  canApprove: boolean;
  canAccept: boolean;
  onDone: () => void;
  /** After a 409 on one of this version's actions: reload with this version still shown (review F10). */
  onConflict: () => void;
  /** T13: the version's sending panel (its sent history and, for Owner/Admin, the send form), under the actions. */
  sending?: ReactNode;
}

export function VersionDetail({ detail, canApprove, canAccept, onDone, onConflict, sending }: DetailProps) {
  const v = detail.version;
  const preview = detail.customerPreview;
  return (
    <section className="stack version-detail" aria-labelledby="version-h" data-testid="version-detail" data-version={v.number}>
      <div className="version-head">
        <div>
          <h2 className="section-title" id="version-h">
            Version {v.number}
          </h2>
        </div>
        <StatePills v={v} />
        {v.approved ? (
          <p className="approved-line" data-testid="approved-line">
            <Icon name="check" size={16} />
            Approved by Owner/Admin: {personText(v.approved, when)}
          </p>
        ) : null}
      </div>
      <dl className="version-facts">
        <div>
          <dt>Pricing</dt>
          <dd>{modeText(v.pricing)}</dd>
        </div>
        <div>
          <dt>Total</dt>
          <dd data-testid="detail-total">
            <Known m={v.total} show={money} />
          </dd>
        </div>
        <div>
          <dt>Price valid until</dt>
          <dd>{validFor(v)}</dd>
        </div>
      </dl>
      {v.state === "returned" || v.state === "voided" || v.state === "declined" ? (
        <div className="notice" data-testid="closed-note">
          <div>
            <b>{v.state === "returned" ? "Returned to the estimator" : v.state === "declined" ? "Declined by the customer" : "Voided"}</b>
            <p>
              {v.stateReason}
              {v.closed ? ` (${personText(v.closed, when)})` : ""}
            </p>
            <p className="muted">This version is final. A new version is prepared from the current inputs.</p>
          </div>
        </div>
      ) : null}
      {/* On a phone the actions come first, above the preview, so Owner/Admin approves at the visit without
          scrolling past the warnings (W3, review F30); on a wide screen they head the right-hand rail. */}
      <div className="two-col version-cols">
        <aside className="stack version-rail-actions" aria-label={`Version ${v.number}: actions`}>
          {canApprove || canAccept ? (
            <VersionActions key={v.id} detail={detail} canApprove={canApprove} canAccept={canAccept} onDone={onDone} onConflict={onConflict} />
          ) : (
            <p className="notice" data-testid="estimator-note">
              Owner/Admin approves every version before it goes to the customer, and records the customer's acceptance.
            </p>
          )}
          {sending}
        </aside>
        <div className="stack version-main">
          <QuoteLines detail={detail} />
          <Internal detail={detail} />
          <section className="panel" aria-labelledby="preview-h">
            <header>
              <div>
                <h2 id="preview-h">What the customer will see</h2>
                <p>
                  {preview.fromStoredDocument
                    ? "The stored PDF's lines, exactly as approved. Its SHA-256 is bound to this version."
                    : noPdfText(v) === NOT_APPROVED
                      ? "The lines its PDF would have printed. This version was not approved, so it has no PDF."
                      : "Exactly the lines the PDF will print. The date and the price-valid-until day are set when Owner/Admin approves."}
                </p>
              </div>
            </header>
            {preview.advice.length > 0 ? (
              <p className="error" role="alert" data-testid="unprintable">
                The PDF cannot print some of this version's text. {preview.advice.join(" ")}
              </p>
            ) : null}
            <DocPreview lines={preview.lines} />
          </section>
          <WarningsSummary
            warnings={detail.warnings}
            title="Warnings frozen with this version"
            note="Frozen with this version; they never block finalizing (FX06)."
            testId="version-warnings"
          />
        </div>
        <aside className="stack version-rail-record" aria-label={`Version ${v.number}: internal figures and record`}>
          <Record detail={detail} />
        </aside>
      </div>
    </section>
  );
}
