import type { EdgeKind } from "@rooftec/domain";

import { type MaybeView, type MeasuredStructure } from "./view";

/**
 * The Takeoff stat cards (template 12): Eaves, Rakes, Ridge and Valleys, each the recorded length summed across the
 * structures, with a source chip in words. A length is shown only when every structure has a current value for every
 * edge it adds up; one missing value leaves the card "Unknown" with "Not entered", never 0 (invariant 6). The chip
 * says "Field measured" only when every contributing value is measured; any entered value (a typed report total)
 * makes it "Entered". Aerial drafts never reach this page's values, so nothing draft or inferred is shown here.
 * Ridge adds the hips to the ridge, as the recipe's hip and ridge line does, so it needs both.
 */
const CARDS: { key: string; label: string; edges: EdgeKind[] }[] = [
  { key: "eaves", label: "Eaves", edges: ["eave"] },
  { key: "rakes", label: "Rakes", edges: ["rake"] },
  { key: "ridge", label: "Ridge", edges: ["hip", "ridge"] },
  { key: "valleys", label: "Valleys", edges: ["valley"] },
];

/** Whole inches as text → "100 ft" or "40 ft 6 in", integer arithmetic only. */
function lengthText(inches: bigint): string {
  const ft = inches / 12n;
  const rest = inches % 12n;
  return rest === 0n ? `${ft.toString()} ft` : `${ft.toString()} ft ${rest.toString()} in`;
}

type Total = { known: true; inches: bigint; label: "measured" | "entered" } | { known: false };

function total(structures: MeasuredStructure[], edges: EdgeKind[]): Total {
  let sum = 0n;
  let label: "measured" | "entered" = "measured";
  let count = 0;
  for (const s of structures) {
    for (const e of edges) {
      const c: MaybeView<{ value: string | null; label: "measured" | "entered" }> = s.edges[e].current;
      // One missing value leaves the whole card unknown, as the takeoff line it feeds is (invariant 6).
      if (!c.known || c.value.value === null) return { known: false };
      sum += BigInt(c.value.value);
      count += 1;
      if (c.value.label === "entered") label = "entered";
    }
  }
  return count > 0 ? { known: true, inches: sum, label } : { known: false };
}

export function TakeoffCards({ structures }: { structures: MeasuredStructure[] }) {
  return (
    <ul className="takeoff-cards" aria-label="Takeoff lengths" data-testid="takeoff-cards">
      {CARDS.map((c) => {
        const t = total(structures, c.edges);
        return (
          <li key={c.key} className="stat-card" data-edge={c.key} data-state={t.known ? t.label : "missing"}>
            <span className="stat-label">{c.label}</span>
            <b className={`stat-value${t.known ? "" : " unknown"}`}>{t.known ? lengthText(t.inches) : "Unknown"}</b>
            <span className={`pill${t.known ? "" : " accent"}`}>{t.known ? (t.label === "measured" ? "Field measured" : "Entered") : "Not entered"}</span>
          </li>
        );
      })}
    </ul>
  );
}
