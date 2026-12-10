import { Known, Unknown } from "./bits";
import {
  cite,
  type DraftQuoteData,
  grouped,
  knownMoney,
  knownSquares,
  type MeasuredSection,
  type MeasuredStructure,
  money,
  pitchLabelText,
  pitchText,
  type QuoteSection,
  sectionIds,
  signed,
  SYSTEM_LABELS,
  type WarningView,
} from "./view";

/**
 * The sections table from the Measurements mock: each section's pitch, conditions, method, draft beside measured,
 * labor (internal cost, only with cost.read) and the customer's direct-rate price. Unknown cells say "unknown" and
 * why, with the constant they wait on; excluded sections are greyed with their reason; the footer shows the known
 * part and how many are unknown, never $0.00. Below 640 px a phone list replaces the table.
 */

interface Row {
  m: MeasuredSection;
  q: QuoteSection | undefined;
  structure: MeasuredStructure;
}

/** A roof area a confirmed studio line wrote: the engine calls it a measured roof (sloped on the roof), the record says where it came from. */
const fromStudio = (m: MeasuredSection): boolean => m.area.method === "sloped_area_on_roof" && m.roofArea.current.known && m.roofArea.current.value.method === "studio_model_total";

function methodText(m: MeasuredSection): { main: string; sub?: string } {
  if (fromStudio(m)) return { main: "Studio model total" };
  if (m.area.method === "sloped_area_on_roof") return { main: "Sloped area on the roof" };
  if (m.area.method === "typed_report_total") {
    const head = m.roofArea.current.known ? m.roofArea.current.value : null;
    return { main: "Typed report total", sub: head?.includesWaste ? "includes waste" : undefined };
  }
  if (m.area.method === "footprint") {
    const plan = m.planArea.current.known ? m.planArea.current.value : null;
    const factor = m.slopeFactor.known ? m.slopeFactor.value : "slope factor unknown";
    const edge = plan?.footprintEdge === "drip_line" ? "drip line" : "walls";
    return { main: "Footprint", sub: plan ? `${grouped(plan.value ?? "")} sq ft × ${factor} (${edge})` : undefined };
  }
  return { main: "not measured" };
}

function conditions(m: MeasuredSection): { text: string; why: string | null } {
  const stories = m.stories === null ? "stories not recorded" : `${m.stories} ${m.stories === 1 ? "story" : "stories"}`;
  const layers = m.layers === null ? "layers not recorded" : `${m.layers} ${m.layers === 1 ? "layer" : "layers"}`;
  const system = m.system === null ? "system not recorded" : SYSTEM_LABELS[m.system];
  let why: string | null = null;
  if (m.scope.kind === "unsupported") why = m.system === null ? "roof system not recorded" : "unsupported system (Dec. 2)";
  else if (m.layers === null) why = "layers not recorded: labor unknown";
  else if (m.layers !== 1) why = "only a one-layer tear-off is priced (LAB-1, LAB-5)";
  return { text: `${stories} · ${layers} · ${system}`, why };
}

function PriceCell({ q, warnings }: { q: QuoteSection | undefined; warnings: readonly WarningView[] }) {
  if (!q || q.customer === null) return <span className="muted">Work not included</span>;
  const { cash, insurance } = q.customer;
  if (cash.total.known) {
    return (
      <>
        <b>{money(cash.total.value)}</b>
        <span className="sub">insurance {insurance.total.known ? money(insurance.total.value) : "unknown"}</span>
      </>
    );
  }
  const ids = sectionIds(warnings, q.id, ["addon-unset", "pitch-range-crosses-threshold"]);
  return (
    <>
      <Unknown why={cite(cash.total.reason, ids)} />
      {cash.base.known ? (
        <span className="sub">
          base {money(cash.base.value)} cash{insurance.base.known ? ` · ${money(insurance.base.value)} insurance` : ""}
        </span>
      ) : null}
    </>
  );
}

function LaborCell({ q }: { q: QuoteSection | undefined }) {
  if (!q || q.labor === undefined || q.labor === null) return <span className="muted">Work not included</span>;
  return q.labor.known ? <>{money(q.labor.value)}</> : <Unknown why={q.labor.reason} />;
}

/** Measured minus draft. With no draft yet the difference is unknown for a reason that is not a problem. */
function Difference({ m }: { m: MeasuredSection }) {
  const d = m.draftBeside.difference;
  if (d.known) return <>{signed(d.value)}</>;
  if (m.draftBeside.draft === null) {
    return (
      <>
        <span className="unknown">unknown</span>
        <span className="sub">no draft yet</span>
      </>
    );
  }
  return <Unknown why={d.reason} />;
}

const hasUnknown = (r: Row, costs: boolean): boolean =>
  !r.m.excluded &&
  (!r.m.area.squares.known || (r.q?.customer ? !r.q.customer.cash.total.known : false) || (costs && r.q?.labor ? !r.q.labor.known : false));

/** The source chip: how the area was taken, in the words the entry form already uses. "Not entered" is sand. */
function SourceChip({ m }: { m: MeasuredSection }) {
  const label = fromStudio(m) ? "Studio model total" : m.area.method === "sloped_area_on_roof" ? "Measured on the roof" : m.area.method === "typed_report_total" ? "Typed report total" : m.area.method === "footprint" ? "Footprint" : null;
  return label ? <span className="pill">{label}</span> : <span className="pill accent">Not entered</span>;
}

/** The review chip: sand for a state that needs a look (never green; nothing here is a recorded approval). */
function ReviewChip({ r, costs }: { r: Row; costs: boolean }) {
  if (r.m.excluded) return <span className="pill">Not in scope</span>;
  if (!r.m.area.squares.known) return <span className="pill accent">Unknown: area</span>;
  if (r.m.pitch.kind === "unknown") return <span className="pill accent">Unknown: pitch</span>;
  if (hasUnknown(r, costs)) return <span className="pill accent">Needs review</span>;
  return <span className="pill">All values known</span>;
}

export function SectionsTable({ structures, quote }: { structures: MeasuredStructure[]; quote: DraftQuoteData | null }) {
  const costs = quote?.showsCosts === true;
  const bySection = new Map((quote?.sections ?? []).map((s) => [s.id, s]));
  const rows: Row[] = structures.flatMap((structure) => structure.sections.map((m) => ({ m, q: bySection.get(m.id), structure })));
  const warnings = quote?.warnings ?? [];
  const inScope = rows.filter((r) => !r.m.excluded);
  // The known cash base sums every priced section's base, add-ons left out. What it lacks is told apart: sections
  // with no base at all, and priced sections whose add-on is unknown (their base is already in it) (review F21).
  const unpriced = inScope.filter((r) => r.q?.customer && !r.q.customer.cash.base.known).length;
  const addOnUnknown = inScope.filter((r) => r.q?.customer && r.q.customer.cash.base.known && !r.q.customer.cash.total.known).length;
  const unknownLabor = inScope.filter((r) => r.q?.labor && !r.q.labor.known).length;

  if (rows.length === 0) {
    return (
      <div className="empty">
        <b>No roof sections yet</b>
        <span>Add a structure, then its sections, below. Nothing is priced until a section is measured.</span>
      </div>
    );
  }

  const dr = quote?.directRate;
  const missingFromBase =
    [unpriced ? `${unpriced} not priced` : "", addOnUnknown ? `${addOnUnknown} add-on unknown` : ""].filter(Boolean).join(" · ") ||
    (dr && !dr.cash.total.known ? dr.cash.total.reason : "");
  return (
    <>
      <div className="table-wrap">
        <table data-testid="sections-table">
          <thead>
            <tr>
              <th>Section · structure</th>
              <th>Pitch</th>
              <th>Stories / layers / system</th>
              <th>Method</th>
              <th className="n">Draft sq</th>
              <th className="n">Measured sq</th>
              <th className="n">Difference</th>
              {costs ? <th className="n">Labor</th> : null}
              <th className="n">Customer price</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const method = methodText(r.m);
              const cond = conditions(r.m);
              return (
                <tr key={r.m.id} className={r.m.excluded ? "excluded" : hasUnknown(r, costs) ? "flag" : undefined} data-section={r.m.name}>
                  <td>
                    <span className="sec">{r.m.name}</span>
                    <span className="sub">{r.structure.name}</span>
                    {r.m.excluded ? <span className="sub">Not in this scope: {r.m.exclusionReason}</span> : null}
                    <span className="chip-stack">
                      <SourceChip m={r.m} />
                      <ReviewChip r={r} costs={costs} />
                    </span>
                  </td>
                  <td>
                    {r.m.pitch.kind === "unknown" ? <Unknown why="pitch not recorded" /> : pitchText(r.m.pitch)}
                    <span className="sub">{pitchLabelText(r.m.pitchLabel, r.m.pitchSource)}</span>
                  </td>
                  <td>
                    {cond.text}
                    {cond.why && !r.m.excluded ? <span className="why">{cond.why}</span> : null}
                  </td>
                  <td>
                    {method.main === "not measured" && !r.m.excluded ? <Unknown why="area not measured" /> : method.main}
                    {method.sub ? <span className="sub">{method.sub}</span> : null}
                  </td>
                  <td className="n">{r.m.draftBeside.draft ?? <span className="muted">none yet</span>}</td>
                  <td className="n">
                    {r.m.excluded && !r.m.area.squares.known ? (
                      <span className="muted">not measured</span>
                    ) : (
                      <b>
                        <Known m={r.m.area.squares} show={(v) => v} />
                      </b>
                    )}
                  </td>
                  <td className="n">
                    <Difference m={r.m} />
                  </td>
                  {costs ? (
                    <td className="n">
                      <LaborCell q={r.q} />
                    </td>
                  ) : null}
                  <td className="n">
                    <PriceCell q={r.q} warnings={warnings} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          {dr ? (
            <tfoot>
              <tr>
                <td>Total, {inScope.length} in scope</td>
                <td />
                <td />
                <td />
                <td className="n"><span className="muted">none yet</span></td>
                <td className="n">
                  {dr.billableSquares.total.known ? grouped(dr.billableSquares.knownPart) : knownSquares(dr.billableSquares.knownPart)}
                  <span className="sub">priced sq{dr.billableSquares.total.known ? "" : ` · + ${unpriced} not priced: incomplete`}</span>
                </td>
                <td />
                {costs && quote?.labor ? (
                  <td className="n" data-testid="labor-total">
                    {quote.labor.total.known ? money(quote.labor.total.value) : knownMoney(quote.labor.knownTotal)}
                    {quote.labor.complete ? null : <span className="sub">+ {unknownLabor} unknown: incomplete</span>}
                  </td>
                ) : null}
                <td className="n" data-testid="price-total">
                  {dr.cash.total.known ? (
                    <>
                      {money(dr.cash.total.value)}
                      <span className="sub">insurance {dr.insurance.total.known ? money(dr.insurance.total.value) : "unknown"}</span>
                    </>
                  ) : (
                    <>
                      {knownMoney(dr.cash.baseKnownPart)}
                      <span className="sub">cash base, before add-ons · + {missingFromBase}: incomplete</span>
                    </>
                  )}
                </td>
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      <div className="phone-list" data-testid="sections-phone">
        {rows.map((r) => {
          const method = methodText(r.m);
          return (
            <div key={r.m.id} className={`item${r.m.excluded ? " excluded" : hasUnknown(r, costs) ? " flag" : ""}`}>
              <div className="l1">
                <b>{r.m.name}</b>
                <span className="num">
                  <b>{r.m.area.squares.known ? `${r.m.area.squares.value} sq` : r.m.excluded ? "not measured" : "unknown"}</b>
                </span>
              </div>
              <div className="l2">
                {r.structure.name} · {r.m.pitch.kind === "unknown" ? "pitch unknown" : pitchText(r.m.pitch)} · draft {r.m.draftBeside.draft ?? "none yet"} ·{" "}
                {method.main}
                {method.sub ? ` ${method.sub}` : ""}
              </div>
              <div className="l2 chip-stack">
                <SourceChip m={r.m} />
                <ReviewChip r={r} costs={costs} />
              </div>
              {r.m.excluded ? (
                <div className="l2">Not in this scope: {r.m.exclusionReason}</div>
              ) : (
                <>
                  {!r.m.area.squares.known ? <div className="l2 why">Area unknown: {r.m.area.squares.reason}</div> : null}
                  {costs ? (
                    <div className="l2">
                      Labor <LaborCell q={r.q} />
                    </div>
                  ) : null}
                  <div className="l1 num money" data-price={r.q?.customer && !r.q.customer.cash.total.known ? "unknown" : undefined}>
                    <span>Customer price</span>
                    <span>
                      <PriceCell q={r.q} warnings={warnings} />
                    </span>
                  </div>
                </>
              )}
            </div>
          );
        })}
        {dr ? (
          <div className="item total">
            <div className="l1">
              <span>Measured, priced</span>
              <span className="num">
                {dr.billableSquares.total.known ? `${grouped(dr.billableSquares.knownPart)} sq` : `${knownSquares(dr.billableSquares.knownPart)} + ${unpriced} unknown`}
              </span>
            </div>
            <div className="l1">
              <span>{dr.cash.total.known ? "Cash price" : "Known cash base, before add-ons"}</span>
              <span className="num">
                {dr.cash.total.known ? money(dr.cash.total.value) : `${knownMoney(dr.cash.baseKnownPart)} + ${missingFromBase}: incomplete`}
              </span>
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
