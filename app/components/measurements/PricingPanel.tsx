import { Link } from "react-router";

import { Icon } from "../Icon";
import { Known, Unknown } from "./bits";
import { cite, type DraftQuoteData, type FloorView, firstCause, grouped, knownMoney, knownSquares, money } from "./view";

/**
 * The draft quote's two pricing modes (PRC-4): direct-rate on cash and insurance bases, and cost-derived as a
 * separate alternative that is never added to it. Internal costs (labor, materials, D, overhead, margin and the
 * margin floor) show only with cost.read; the cost-derived selling price S shows to everyone who may read
 * estimates. Nothing is approved here: a version is frozen, approved and printed on the Quote page (T12).
 */

const FLOOR_TEXT = { "floor not checked": "Floor not checked", "at or above floor": "✓ At or above the floor", "below floor": "! Below the floor" } as const;

function Floor({ f }: { f: FloorView }) {
  return f.known ? <>{FLOOR_TEXT[f.value]}</> : <Unknown why={`floor not checked: ${f.reason}`} />;
}

function Percent({ m }: { m: { known: true; value: string } | { known: false; reason: string } | undefined }) {
  if (!m) return null;
  return <Known m={m} show={(v) => `${grouped(v)}%`} />;
}

export function PricingPanel({ quote, projectId }: { quote: DraftQuoteData; projectId: string }) {
  const dr = quote.directRate;
  const costs = quote.showsCosts;
  // A total held back by the customer pitch add-on names the constant it waits on.
  const addOnIds = quote.warnings.filter((w) => w.code === "addon-unset").map((w) => w.constant);
  const totalWhy = (reason: string) => (reason.includes("pitch add-on") ? cite(reason, addOnIds) : reason);
  return (
    <section className="panel" aria-labelledby="pricing-h" data-testid="pricing">
      <header>
        <div>
          <h2 id="pricing-h">Pricing</h2>
          <p>
            A live draft: it moves with the measurements and prices. Freeze it for approval on the{" "}
            <Link className="inline-link" to={`/projects/${projectId}/quote`}>
              Quote page
            </Link>
            .
          </p>
        </div>
        <span className={`pill${quote.complete ? " pos" : " warn"}`}>{quote.complete ? "✓ Complete" : "! Incomplete"}</span>
      </header>
      <div className="trio">
        <div className="stack tight">
          <h3 className="sub-head">Direct-rate</h3>
          <dl className="kv compact">
            <div>
              <dt>
                Billable squares<small>net, 2 decimals (QTY-1)</small>
              </dt>
              <dd>
                {dr.billableSquares.total.known ? grouped(dr.billableSquares.knownPart) : knownSquares(dr.billableSquares.knownPart)}
                {dr.billableSquares.total.known ? null : <span className="why">{dr.billableSquares.total.reason}</span>}
              </dd>
            </div>
            <div>
              <dt>
                Cash<small>known base, PRC-1, before add-ons</small>
              </dt>
              <dd data-testid="cash-base">{knownMoney(dr.cash.baseKnownPart)}</dd>
            </div>
            <div>
              <dt>
                Cash total<small>before extras and tax</small>
              </dt>
              <dd data-testid="cash-total">
                <Known m={dr.cash.total} show={money} why={totalWhy} />
              </dd>
            </div>
            <div>
              <dt>
                Insurance<small>known base, PRC-2, before add-ons</small>
              </dt>
              <dd>{knownMoney(dr.insurance.baseKnownPart)}</dd>
            </div>
            <div>
              <dt>
                Insurance total<small>before extras and tax</small>
              </dt>
              <dd>
                <Known m={dr.insurance.total} show={money} why={totalWhy} />
              </dd>
            </div>
            {costs && quote.floor ? (
              <div>
                <dt>Margin floor</dt>
                <dd>
                  <span className="floor-line">Cash: <Floor f={quote.floor.cash} /></span>
                  <span className="floor-line">Insurance: <Floor f={quote.floor.insurance} /></span>
                </dd>
              </div>
            ) : null}
          </dl>
        </div>
        <div className="alt-box stack tight" data-testid="cost-derived">
          <h3 className="sub-head">Cost-derived: an alternative, never added (PRC-4)</h3>
          <dl className="kv compact">
            {costs && quote.labor ? (
              <div>
                <dt>
                  Labor<small>LAB-1, LAB-3</small>
                </dt>
                <dd>
                  <Known m={quote.labor.total} show={money} />
                  {quote.labor.total.known ? null : <span className="sub">{knownMoney(quote.labor.knownTotal)}</span>}
                </dd>
              </div>
            ) : null}
            {costs && quote.materials ? (
              <div>
                <dt>Materials</dt>
                <dd>
                  <Known m={quote.materials.total} show={money} />
                  {quote.materials.total.known ? null : <span className="sub">{knownMoney(quote.materials.knownTotal)}</span>}
                </dd>
              </div>
            ) : null}
            {costs && quote.directCost ? (
              <div>
                <dt>
                  D, direct cost<small>{quote.directCost.scope}</small>
                </dt>
                <dd>
                  <Known m={quote.directCost.value} show={money} />
                </dd>
              </div>
            ) : null}
            {costs ? (
              <>
                <div>
                  <dt>h, overhead</dt>
                  <dd>
                    <Percent m={quote.costDerived.overhead} />
                  </dd>
                </div>
                <div>
                  <dt>m, margin</dt>
                  <dd>
                    <Percent m={quote.costDerived.margin} />
                  </dd>
                </div>
              </>
            ) : null}
            <div>
              <dt>
                S, selling price<small>{quote.costDerived.note}</small>
              </dt>
              <dd data-testid="cost-derived-total">
                <Known m={quote.costDerived.total} show={money} />
              </dd>
            </div>
            {costs && quote.floor ? (
              <div>
                <dt>Margin floor</dt>
                <dd>
                  <Floor f={quote.floor.costDerived} />
                </dd>
              </div>
            ) : null}
          </dl>
        </div>
      </div>
      <div className="stack tight not-included">
        <h3 className="sub-head">Work not included</h3>
        {quote.workNotIncluded.length === 0 ? (
          <p className="muted">None: every section is in this scope.</p>
        ) : (
          <ul className="plain-list">
            {quote.workNotIncluded.map((w) => (
              <li key={w.sectionId}>
                <b>{w.name}</b>: {w.reason}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * The pricing readiness bar (template 12): whether the draft is complete enough to take to the Quote page. While any
 * total is unknown the action is disabled and the cause stands beside it, in words (invariant 6). The draft quote
 * itself is never hidden; the Quote page link in the Pricing panel stays.
 */
export function ReadinessBar({ quote, projectId }: { quote: DraftQuoteData; projectId: string }) {
  const cause = firstCause(quote);
  return (
    <section className="panel readiness" aria-labelledby="readiness-h" data-testid="readiness">
      <h2 id="readiness-h">Pricing readiness</h2>
      <div className="readiness-body">
        {quote.complete ? (
          <p className="pill" data-testid="readiness-state">Ready: every total is known</p>
        ) : (
          <p className="notice hard-block" id="readiness-reason" data-testid="readiness-state">
            <Icon name="warning" size={20} />
            <span>
              <b>Not ready:</b> {cause ?? "a total is unknown"}
            </span>
          </p>
        )}
        {quote.complete ? (
          <Link className="btn primary" to={`/projects/${projectId}/quote`}>
            Use in quote
          </Link>
        ) : (
          <button className="btn" type="button" aria-disabled="true" aria-describedby="readiness-reason" onClick={(e) => e.preventDefault()}>
            Use in quote
          </button>
        )}
      </div>
    </section>
  );
}
