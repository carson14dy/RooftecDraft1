import { Known, Unknown } from "./bits";
import { grouped, type MeasuredSection, signed, sqFt } from "./view";

/**
 * The two-mode check (S29): a section measured both on the roof and from its footprint shows both values, the
 * difference in sq ft and as a percentage of the sloped area, and whether they agree. Agreement stays unknown
 * while the tolerance (QTY-6) is unset; the difference always shows. A disagreement is shown, never resolved.
 */

/** Text with at most 2 decimals → hundredths, for drawing only. */
function hundredths(text: string): bigint {
  const [whole = "0", fraction = ""] = text.replace("-", "").split(".");
  return BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
}

/** A bar width as a CSS percentage of `max`, with integer arithmetic. */
function width(value: bigint, max: bigint): string {
  if (max <= 0n) return "0%";
  const q = (value * 10_000n) / max;
  return `${(q / 100n).toString()}.${(q % 100n).toString().padStart(2, "0")}%`;
}

function Bars({ sloped, footprint }: { sloped: string; footprint: string }) {
  const a = hundredths(sloped);
  const b = hundredths(footprint);
  const max = a > b ? a : b;
  return (
    <div className="bars-pair" aria-hidden="true">
      <span className="bar measured" style={{ width: width(a, max) }} />
      <span className="bar footprint" style={{ width: width(b, max) }} />
    </div>
  );
}

export function TwoModePanel({ sections }: { sections: MeasuredSection[] }) {
  const inScope = sections.filter((s) => !s.excluded);
  const both = inScope.filter((s) => s.twoMode !== null);
  const one = inScope.filter((s) => s.twoMode === null && (s.roofArea.current.known || s.planArea.current.known));
  return (
    <section className="panel" aria-labelledby="two-mode-h" data-testid="two-mode">
      <header>
        <div>
          <h2 id="two-mode-h">Two-mode check</h2>
          <p>Sloped area on the roof against footprint × slope factor. The sloped area prices; the footprint checks it.</p>
        </div>
      </header>
      {both.length === 0 ? (
        <div className="empty">
          <b>No section is measured both ways yet</b>
          <span>Add a footprint to a section measured on the roof, or the reverse, to run the check.</span>
        </div>
      ) : (
        <div className="bars">
          {both.map((s) => {
            const t = s.twoMode!;
            const sloped = s.roofArea.current.known ? (s.roofArea.current.value.value ?? "") : "";
            return (
              <div key={s.id} data-section={s.name}>
                <div className="lab">
                  <b>{s.name}</b>
                  <span>
                    {sloped ? sqFt(sloped) : "unknown"} sloped · {t.fromFootprint.known ? `${sqFt(t.fromFootprint.value)} from footprint` : "footprint unknown"}
                  </span>
                </div>
                {sloped && t.fromFootprint.known ? <Bars sloped={sloped} footprint={t.fromFootprint.value} /> : null}
                <dl className="kv compact">
                  <div>
                    <dt>Difference</dt>
                    <dd>
                      <Known m={t.difference} show={(v) => `${signed(v)} sq ft`} />
                      {t.differencePercent.known ? <span className="muted"> ({grouped(t.differencePercent.value)}%)</span> : null}
                    </dd>
                  </div>
                  <div>
                    <dt>Agreement</dt>
                    <dd>
                      {t.agrees.known ? (
                        t.agrees.value ? (
                          <span className="pill pos">✓ Within tolerance</span>
                        ) : (
                          <span className="pill warn">! Outside tolerance: check both</span>
                        )
                      ) : (
                        <Unknown why={t.agrees.reason} />
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
            );
          })}
          <div className="legend">
            <span><i className="sw-bar measured" />Sloped on the roof</span>
            <span><i className="sw-bar footprint" />From the footprint</span>
          </div>
        </div>
      )}
      {one.length ? (
        <ul className="plain-list">
          {one.map((s) => (
            <li key={s.id} className="muted">
              {s.name}: measured {s.roofArea.current.known ? "on the roof" : "from the footprint"} only; the check runs once both are entered.
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
