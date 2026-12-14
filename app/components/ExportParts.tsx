import { remainingParts, type ExportPlan } from "../lib/export-parts";

/**
 * The other parts of a records export (T9, Owner/Admin): one button for each part after the first, all pinned to the plan
 * that part 1 came from. Each is a plain form post, so the browser streams the zip to disk however large it is. Draws
 * nothing for a one-part export.
 */
export function ExportParts({ plan }: { plan: ExportPlan | null }) {
  const rest = remainingParts(plan);
  if (!rest.length) return null;
  return (
    <div className="kit-panel" data-testid="export-parts">
      <p className="kit-p kit-muted">Download each part of the export.</p>
      <div className="kit-row">
        {rest.map((p) => (
          <form key={`${plan!.asOf}-${p.part}`} method="post" action={p.action}>
            <button type="submit" className="kit-act sv-f">
              Download part {p.part} of {p.total}
            </button>
          </form>
        ))}
      </div>
    </div>
  );
}
