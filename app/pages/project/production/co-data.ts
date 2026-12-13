// The Change orders card's reads (A36b, PR 3). Two reads, each only when the viewer holds the server's key for it, and each shape is what the server sends:
//   * GET /api/projects/:id/change-requests (permit.read, the same key as the schedule): the job's requests, newest first. No customer price and no total in it: `price` is "unknown"
//     until the Owner or an Admin prices it, then the version and its state only. A line's cost is there only for a role that reads costs.
//   * GET /api/projects/:id/change-orders (payment.read): the Owner's and Admins' lineage and amounts. Nobody else is asked, so no other role's page ever holds a change-order amount.
// A read that is refused (an unassigned General contractor in a company with two) or fails leaves the card "not read"; nothing is filled in.
import { api, ApiError } from "../../../lib/api";
import type { Load, PageData } from "./data";

export type RequestKind = "scope" | "hidden_condition" | "credit";
export type RequestStatus = "open" | "returned" | "withdrawn" | "priced";

export interface RequestLineView {
  text: string;
  quantity: number | null;
  unit: string | null;
  /** Whole cents as text; absent when the read withheld it from the role, null when not entered. */
  costCents?: string | null;
}
export interface ChangeRequestView {
  id: string;
  kind: RequestKind;
  reason: string;
  midInstall: boolean;
  /** The hidden condition a hidden_condition request came from; absent on an older read. */
  hiddenConditionId?: string | null;
  status: RequestStatus;
  /** "unknown" until priced; then the version and its state, never an amount. */
  price: "unknown" | { versionId: string | null; state: string | null };
  costsWithheld: boolean;
  lines: RequestLineView[];
  returnReason: string | null;
  createdBy: string;
  createdByName: string | null;
  createdAt: string;
}
export interface ChangeRequestsBody {
  changeRequests: ChangeRequestView[];
}

export interface ChangeOrderRow {
  versionId: string;
  number: number;
  state: string;
  kind: string;
  reason: string;
  midInstall: boolean;
  /** Whole cents as text. */
  oldTotal: string;
  change: string;
  newTotal: string;
  lines: Array<{ text: string; cents: string }>;
  acceptedAt: string | null;
  /** The hash of the change order's document (set when approved) and the signed files returned for it, oldest first (A36b PR 4). */
  documentSha256?: string | null;
  returnFiles?: Array<{ id: string; method: string; createdAt: string }>;
}
/** One line of what the newest unaccepted change would touch, as the server words its code (the page words it again from `code`). */
export interface ImpactItemView {
  area: string;
  code: string;
  subject: string;
}
/** GET /api/projects/:id/change-orders: `root` is null while the job has no executed agreement. Only the parts this page reads are typed. */
export interface ChangeOrdersBody {
  root: { versionId: string; number: number; total: string | null } | null;
  contractVersionId: string | null;
  contractTotal: string | null;
  changes: ChangeOrderRow[];
  impact?: ImpactItemView[];
}

/** Which reads the viewer holds the server's key for: the requests with the Production read, the amounts with the Owner's and Admins' payment read. */
export function changeReads(role: string, productionRead: boolean): { requests: boolean; orders: boolean } {
  return { requests: productionRead, orders: role === "owner_admin" };
}

async function read<T>(path: string, signal: AbortSignal): Promise<Load<T>> {
  try {
    const body = await api<T>("GET", path, undefined, signal);
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : e instanceof ApiError && e.status === 404 ? "missing" : "unavailable";
  }
}

/** Ask for the card's reads and hand each answer to `set` as it arrives. A read the viewer does not hold is never asked: it reads "denied". */
export function loadChanges(jobId: string, role: string, productionRead: boolean, signal: AbortSignal, set: (patch: Partial<Pick<PageData, "changes" | "changeOrders">>) => void): void {
  const want = changeReads(role, productionRead);
  const at = `/api/projects/${jobId}`;
  if (want.requests) void read<ChangeRequestsBody>(`${at}/change-requests`, signal).then((changes) => set({ changes }));
  else set({ changes: "denied" });
  if (want.orders) void read<ChangeOrdersBody>(`${at}/change-orders`, signal).then((changeOrders) => set({ changeOrders }));
  else set({ changeOrders: "denied" });
}
