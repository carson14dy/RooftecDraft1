// The client half of the acknowledge button (legal1; docs/spec/acknowledge.md). A write the server answers with 409 "acknowledge_required" is
// not refused: the answer lists the warnings, the screen shows them (app/kit/AcknowledgeWarnings.tsx), and the person's Acknowledge sends the same
// request again with the fingerprints in `acknowledge`.
import type { AckWarningView } from "../../packages/domain/src/acknowledge";
import { ApiError } from "./api";

export type WarningView = AckWarningView;

/** A warning as a screen draws it: `acknowledged.pending` is a press the page only holds so far (no request has recorded it yet), so it is not worded as recorded. */
export type ShownWarning = Omit<WarningView, "acknowledged"> & { acknowledged: (NonNullable<WarningView["acknowledged"]> & { pending?: true }) | null };

/** The warnings of an "acknowledge_required" answer, or null when the error is anything else. */
export function acknowledgeRequired(err: unknown): WarningView[] | null {
  if (!(err instanceof ApiError) || err.status !== 409 || err.code !== "acknowledge_required") return null;
  const list = err.body?.warnings;
  return Array.isArray(list) ? (list as WarningView[]) : null;
}

/** The request body with the fingerprints the person acknowledged (earlier ones kept, each once). */
export function withAcknowledged<T extends Record<string, unknown>>(body: T, fingerprints: readonly string[]): T & { acknowledge: string[] } {
  const earlier = Array.isArray(body.acknowledge) ? (body.acknowledge as unknown[]).filter((x): x is string => typeof x === "string") : [];
  return { ...body, acknowledge: [...new Set([...earlier, ...fingerprints])] };
}
