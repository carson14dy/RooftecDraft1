import type { WarningCode } from "@rooftec/domain";

import type { WarningView } from "./view";

/**
 * Open warnings (Dec. 6, FX06, C.7). They are computed from the current measurements and prices on every read,
 * so they persist until the cause is fixed: there is no dismiss or acknowledge control. None blocks the quote.
 * Warnings carry no money, so the same list shows to an Estimator.
 */

const TITLES: Record<WarningCode, string> = {
  "area-missing": "Area not measured",
  "pitch-unknown": "Pitch not recorded",
  "pitch-range-crosses-threshold": "Pitch range crosses a threshold",
  "labor-band-unknown": "Labor unknown",
  "layers-not-one": "Layers other than one",
  "layers-missing": "Layers not recorded",
  "system-missing": "Roof system not recorded",
  "system-unsupported": "Roof system outside this scope",
  "footprint-walls": "Footprint traced at the walls",
  "edges-scope-check": "Check the edges",
  "whole-roof-may-double-count": "May double count roof area",
  "addon-unset": "Pitch add-on unknown",
  "waste-unset": "Order quantities unknown",
  "waste-twice": "Waste applied twice",
  "coverage-missing": "Coverage not entered",
  "product-missing": "No product in the pricebook",
  "sku-unset": "SKU unset",
  "primitive-missing": "Edge or count not measured",
  "recipe-unvalidated": "Recipe not yet checked",
  "price-missing": "No price",
  "price-stale": "Stale price",
  "price-unavailable": "Product unavailable",
  "price-freshness-unknown": "Price freshness unknown",
  "store-unverified": "Store ID unverified",
  "two-mode-not-run": "Two-mode check not run",
  "two-mode-disagrees": "Two-mode check disagrees",
  "measurement-uncertain": "Uncertain measurement",
  "overhead-unset": "Overhead unset",
  "margin-unset": "Margin unset",
  "floor-not-checked": "Margin floor not checked",
  "cost-scope": "Cost scope",
  // quote versions (T12)
  "labor-overridden": "Labor entered by hand",
  "steep-add-on": "Steep add-on entered",
  "overhead-overridden": "Overhead overridden",
  "final-price-entered": "Typed final price",
  "valid-until-unset": "Price-hold days unset",
  "escalation-pending": "Escalation wording pending",
  "hidden-conditions-pending": "Hidden-condition terms pending",
  "excise-unset": "Excise rate unset",
  "tax-not-added": "No tax line added",
};

/**
 * `title`, `note` and `testId` let the Quote screen show a version's frozen warnings with the same rows (T12); the
 * defaults are the Measurements screen's open warnings.
 */
export function WarningsSummary({
  warnings,
  title = "Open warnings",
  note = "None blocks the quote.",
  testId = "warnings",
}: {
  warnings: WarningView[];
  title?: string;
  note?: string;
  testId?: string;
}) {
  // One row per kind, in the server's stable order, each with every place it applies to.
  const groups: { code: WarningCode; items: WarningView[] }[] = [];
  for (const w of warnings) {
    const group = groups.find((g) => g.code === w.code);
    if (group) group.items.push(w);
    else groups.push({ code: w.code, items: [w] });
  }
  return (
    <section className="panel" aria-labelledby={`${testId}-h`} data-testid={testId}>
      <details open className="fold">
        <summary>
          <h2 id={`${testId}-h`}>{title}</h2>
          <span className="pill warn">{warnings.length}</span>
          <span className="muted fold-note">
            {warnings.length} {warnings.length === 1 ? "warning" : "warnings"}
            {groups.length > 1 ? ` of ${groups.length} kinds` : ""}. {note}
          </span>
        </summary>
        {warnings.length === 0 ? (
          <p className="muted">No open warnings.</p>
        ) : (
          <div className="warns">
            {groups.map((g) => {
              const constants = [...new Set(g.items.map((w) => w.constant).filter((c): c is string => !!c))];
              return (
                <div className="warn" key={g.code} data-code={g.code}>
                  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 3 2 20h20zM12 10v4M12 17.5v.01" />
                  </svg>
                  <div>
                    <b>
                      {TITLES[g.code] ?? g.code}
                      {g.items.length > 1 ? <span className="muted">× {g.items.length}</span> : null}
                      {constants.map((c) => (
                        <span className="pill" key={c}>
                          {c}
                        </span>
                      ))}
                    </b>
                    {g.items.map((w, i) => (
                      <p key={i}>{w.message}</p>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </details>
    </section>
  );
}
