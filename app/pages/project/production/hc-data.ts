// The Hidden condition card's read (A36b, PR 4): GET /api/projects/:id/inspection (measurement.read), of which this page keeps only the hidden condition and the one right it needs
// (`may.reportHidden`: the Owner, an Admin, or the General contractor on a job assigned to him). A read that is refused (an unassigned General contractor, a role without the key) or fails
// leaves the card out; nothing is filled in. The hidden condition holds no price, ever (PRC-10 and C14 are unset): the page prints that sentence and derives nothing.
import { api, ApiError } from "../../../lib/api";
import type { Load, PageData } from "./data";

export type HiddenWhat = "soft_decking" | "extra_layer" | "other";

export interface HiddenPhoto {
  linkId: string;
  photoId: string;
  stage: string;
  state: string;
}
export interface HiddenRow {
  id: string;
  what: HiddenWhat;
  sectionId: string | null;
  /** Whole sheets counted, or null when they were not counted (never 0). */
  sheets: number | null;
  note: string | null;
  supersedesId: string | null;
  createdBy: string;
  createdByName: string | null;
  createdAt: string;
  photos: HiddenPhoto[];
}
/** The hidden condition as the inspection read sends it: `current` is the newest row of the chain (never a superseded one), or unknown. */
export interface HiddenView {
  current: { known: true; value: HiddenRow } | { known: false; reason: string };
  history: HiddenRow[];
}
export interface HiddenBody {
  hiddenCondition: HiddenView;
  may: { reportHidden: boolean };
}

/** The current (non-superseded) hidden condition, or null when none is reported or the read is not back. */
export function currentHidden(h: PageData["hidden"]): HiddenRow | null {
  if (typeof h === "string") return null;
  const c = h.hiddenCondition?.current;
  return c && c.known ? c.value : null;
}

/** Ask for the read and hand the answer to `set`. Only what the card needs is kept. */
export function loadHidden(jobId: string, signal: AbortSignal, set: (patch: Partial<Pick<PageData, "hidden">>) => void): void {
  void api<{ hiddenCondition?: HiddenView; may?: { reportHidden?: boolean } }>("GET", `/api/projects/${jobId}/inspection`, undefined, signal).then(
    (r): Load<HiddenBody> => (r && typeof r === "object" && r.hiddenCondition ? { hiddenCondition: r.hiddenCondition, may: { reportHidden: r.may?.reportHidden === true } } : "unavailable"),
    (e): Load<HiddenBody> => (e instanceof ApiError && e.status === 403 ? "denied" : e instanceof ApiError && e.status === 404 ? "missing" : "unavailable"),
  ).then((hidden) => set({ hidden }));
}
