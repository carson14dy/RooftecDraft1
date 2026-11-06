import { Link } from "react-router";

import { PricePill, Unknown } from "./bits";
import { type DraftQuoteData, driverText, feetInches, grouped, money, sqFt, type TakeoffLineView } from "./view";

/**
 * The Duration takeoff (A3, P10): one line per recipe line, from the measured edges, counts and areas through the
 * product's coverage, waste (QTY-3) and the round-up to whole packages (QTY-2). A missing input, coverage or waste
 * leaves the line unknown with its reason, never 0. The price state shows to everyone; the unit price and extended
 * cost are internal costs and show only with cost.read.
 */

const NET_UNIT: Record<TakeoffLineView["basis"], string> = { area: "sq", linear: "LF", count: "each" };

function inputText(l: TakeoffLineView, total: string): string {
  if (l.basis === "area") return sqFt(total);
  if (l.basis === "linear") return feetInches(total);
  return grouped(total);
}

function Drivers({ l }: { l: TakeoffLineView }) {
  return (
    <>
      <span className="drivers">{driverText(l.drivers)}</span>
      {l.input.total.known ? <span className="sub">{inputText(l, l.input.total.value)}</span> : <Unknown why={l.input.total.reason} />}
    </>
  );
}

/** Why the quantity is unknown, leaving out the missing input the Drivers cell already names. */
function quantityWhy(l: TakeoffLineView): string {
  if (l.quantity.known) return "";
  const input = l.input.total.known ? null : l.input.total.reason;
  const rest = l.quantity.reason.split("; ").filter((part) => part !== input);
  return rest.length ? rest.join("; ") : "an input is not measured";
}

/** The extended cost; when the quantity is already unknown, its reason is in the quantity cell, so it is not repeated. */
function Extended({ l }: { l: TakeoffLineView }) {
  if (!l.extended) return null;
  if (l.extended.known) return <>{money(l.extended.value)}</>;
  return <Unknown why={l.quantity.known ? l.extended.reason : "quantity unknown"} />;
}

function ProductText({ l }: { l: TakeoffLineView }) {
  if (l.product === null) return <Link className="inline-link" to="/pricebook">No product: add one</Link>;
  return (
    <>
      {l.product.sku ?? "SKU unset"}
      <span className="sub">{l.product.name}</span>
    </>
  );
}

function UnitPrice({ l }: { l: TakeoffLineView }) {
  const p = l.price;
  if (p === null) return <Unknown why="no product" />;
  if (p.state === "missing") return <Unknown why="no price entered" />;
  if (p.state === "unavailable") return <Unknown why="marked unavailable" />;
  return p.unitPrice ? <>{money(p.unitPrice)}</> : <Unknown why="price not shown" />;
}

export function TakeoffTable({ quote }: { quote: DraftQuoteData }) {
  const costs = quote.showsCosts;
  const lines = quote.takeoff.lines;
  return (
    <section className="panel" aria-labelledby="takeoff-h" data-testid="takeoff">
      <header>
        <div>
          <h2 id="takeoff-h">Takeoff</h2>
          <p>
            Recipe {quote.recipe.id} {quote.recipe.version.replace(/-unvalidated$/, "")}
            {quote.recipe.validated ? "" : ", unvalidated until the A3 takeoff check runs"}: sum, ÷ coverage, × waste, round up to whole packages.
          </p>
        </div>
        <span className={`pill${quote.takeoff.complete ? " pos" : " warn"}`}>{quote.takeoff.complete ? "✓ Complete" : "! Incomplete"}</span>
      </header>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Line</th>
              <th>Drivers</th>
              <th className="n">Net</th>
              <th className="n">With waste</th>
              <th className="n">Exact</th>
              <th className="n">Order</th>
              <th>SKU · product</th>
              <th>Price</th>
              {costs ? <th className="n">Unit price</th> : null}
              {costs ? <th className="n">Extended</th> : null}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key} className={l.quantity.known ? undefined : "flag"} data-line={l.key}>
                <td>
                  <b>{l.label}</b>
                </td>
                <td>
                  <Drivers l={l} />
                </td>
                {l.quantity.known ? (
                  <>
                    <td className="n">
                      {grouped(l.quantity.value.net)} {NET_UNIT[l.basis]}
                    </td>
                    <td className="n">
                      {grouped(l.quantity.value.withWaste)} {NET_UNIT[l.basis]}
                    </td>
                    <td className="n">{grouped(l.quantity.value.exactUnits)}</td>
                    <td className="n">
                      <b>
                        {grouped(l.quantity.value.units)} {l.product?.packageUnit ?? ""}
                      </b>
                    </td>
                  </>
                ) : (
                  <td colSpan={4}>
                    <Unknown why={quantityWhy(l)} />
                  </td>
                )}
                <td>
                  <ProductText l={l} />
                </td>
                <td>
                  <PricePill price={l.price} hasProduct={l.product !== null} />
                </td>
                {costs ? (
                  <td className="n">
                    <UnitPrice l={l} />
                  </td>
                ) : null}
                {costs ? (
                  <td className="n">
                    <Extended l={l} />
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="phone-list">
        {lines.map((l) => (
          <div key={l.key} className={`item${l.quantity.known ? "" : " flag"}`}>
            <div className="l1">
              <b>{l.label}</b>
              <span className="num">
                <b>{l.quantity.known ? `${grouped(l.quantity.value.units)} ${l.product?.packageUnit ?? ""}` : "unknown"}</b>
              </span>
            </div>
            <div className="l2">
              <Drivers l={l} />
            </div>
            {l.quantity.known ? (
              <div className="l2">
                net {grouped(l.quantity.value.net)} {NET_UNIT[l.basis]} · with waste {grouped(l.quantity.value.withWaste)} {NET_UNIT[l.basis]} · exact {grouped(l.quantity.value.exactUnits)}
              </div>
            ) : (
              <div className="l2 why">{quantityWhy(l)}</div>
            )}
            <div className="l1">
              <span className="l2">
                <ProductText l={l} />
              </span>
              <PricePill price={l.price} hasProduct={l.product !== null} />
            </div>
            {costs ? (
              <div className="l1 num">
                <span>
                  Unit <UnitPrice l={l} />
                </span>
                <span>
                  <Extended l={l} />
                </span>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}
