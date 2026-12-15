// The records export (T9) comes in parts of up to 4 GB each. GET /api/exports/parts plans it and pins the photo set with
// asOf; POST /api/exports?part=N&asOf=… downloads each part of that same set. Pure: no I/O.

/** What GET /api/exports/parts answers. */
export interface ExportPlan {
  asOf: string;
  parts: number;
}

/** The address one part posts to, pinned to the plan's asOf. */
export const exportPartAction = (part: number, asOf: string): string => `/api/exports?${new URLSearchParams({ part: String(part), asOf })}`;

/** The parts still to download once part 1 has started: parts 2 to N, each with its address. Empty for a one-part export or a plan that is not whole. */
export function remainingParts(plan: ExportPlan | null): { part: number; total: number; action: string }[] {
  if (!plan || !Number.isInteger(plan.parts) || plan.parts < 2) return [];
  return Array.from({ length: plan.parts - 1 }, (_, i) => ({ part: i + 2, total: plan.parts, action: exportPartAction(i + 2, plan.asOf) }));
}
