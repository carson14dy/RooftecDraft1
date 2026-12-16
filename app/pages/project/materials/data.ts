// The Materials page's data (A35a), on A28's pattern (app/pages/project/overview/data.ts): one page load reads the job's head
// (GET /api/projects/:id), the job's Overview (for the project frame's step, person and due day), the orders (GET /api/projects/:id/materials,
// server/materials.ts), the job's delivery day (GET /api/projects/:id/readiness, its `schedule.delivery`: the one read of the schedule that
// Production uses, server/readiness.ts) and what the role may open (GET /api/me/access). On the client, so the loading and unavailable states
// can be reached. Every shape below is what the server sends; a field that is absent is absent (a role the server withholds a price from is
// sent no price at all), and the page never fills it in.
import { useCallback, useEffect, useRef, useState } from "react";

import { api, ApiError } from "../../../lib/api";
import type { JobHead, Load, OverviewBody } from "../overview/data";

export type { JobHead, Load, OverviewBody };

/** Money as the server sends it: cents as text, or why it is unknown. Never zero. */
export type Money = { known: true; cents: string } | { known: false; reason: string };
/** Money the server holds back from this role: neither unknown nor zero. */
export type Withheld = { withheld: true };

export interface Figures {
  ordered: string;
  delivered: string;
  deliveredWrong: string;
  shorted: string;
  cancelled: string;
  substitutionAccepted: string;
  substitutionRefused: string;
  returned: string;
  reordered: string;
  fulfilled: string;
  pendingSubstitution: string;
  outstanding: string;
  reorderable: string;
}

/** What a return may take: the units recorded delivered or accepted, less those returned (never below none). The server's `fulfilled` is held at the ordered units, so a line delivered 12 of 10 reads 12 here. */
export const returnableOf = (f: Figures): bigint => {
  const n = BigInt(f.delivered) + BigInt(f.substitutionAccepted) - BigInt(f.returned);
  return n < 0n ? 0n : n;
};

export type EventKind = "purchase" | "supplier_ack" | "delivered" | "delivered_wrong" | "shorted" | "cancelled_by_supplier" | "substitution_accepted" | "substitution_refused" | "returned";

export interface EventView {
  id: string;
  lineId: string;
  kind: EventKind;
  units: string;
  occurredOn: string;
  receivedAs: string | null;
  note: string | null;
  jobDocumentId: string | null;
  /** Only for a reader of prices (purchase.read), and only on a purchase. */
  pricePaid?: Money;
  purchaseRef?: string | null;
}

export interface LineView {
  id: string;
  lineKey: string;
  label: string;
  sku: string | null;
  unit: string;
  /** Units as text, or null: the quantity is unknown (quantityUnknownReason says why). */
  ordered: string | null;
  quantityUnknownReason: string | null;
  /** A reorder line points at the line it reorders; it is not a row of its own on the page. */
  reorderOfLineId: string | null;
  fulfilment: { known: true; value: Figures } | { known: false; reason: string };
  events: EventView[];
  /** The price keys are present only for a reader of prices (purchase.read). */
  unitPrice?: { known: true; cents: string } | { known: false; reason: string };
  paid?: Money;
  pricePaidDiffers?: boolean;
}

export type Fulfilment = "pickup" | "delivery" | "undecided";

export interface SupplierCostRow {
  id: string;
  kind: "supplier_invoice" | "supplier_credit" | "supplier_payment";
  amount: string;
  invoiceId: string | null;
  occurredOn: string;
  jobDocumentId: string | null;
}

/** A store receipt's totals (A35b, migration 123): the three amounts are always known; the rebate is an expected figure (null: none), never counted. Cents as text. */
export interface ReceiptView {
  id: string;
  orderId: string;
  subtotal: string;
  tax: string;
  total: string;
  rebate: string | null;
  occurredOn: string;
  jobDocumentId: string | null;
  costEntryId: string;
}

/** A receipt photo on the job (a job document of kind `receipt`), as GET /api/projects/:id/job-documents lists it. */
export interface ReceiptDoc {
  id: string;
  fileName: string;
  createdAt: string;
}

export interface OrderView {
  id: string;
  agreementId: string;
  source: "execution_draft" | "change_order" | "reorder";
  /** The order's own mode (set when it was created). */
  fulfilment: Fulfilment;
  supplierId: string | null;
  /** What the order has now (A35 order settings, migration 121): the newest setting row's supplier and mode over the order's own. */
  effectiveSupplierId: string | null;
  effectiveFulfilment: Fulfilment;
  /** The newest setting row's id, or null when none: the `expectedSettingId` of every write that changes the supplier or the mode. */
  settingId: string | null;
  /** The server's one rule for a finished order (migration 122): its supplier and mode no longer change, and the page draws no control for it. */
  complete: boolean;
  /** The supplier's own record: only for a reader of prices (purchase.read). */
  effectiveSupplier?: SupplierView | null;
  contractVersionId: string;
  changeVersionId: string | null;
  warnings: Array<{ code: string; constant: string | null; message: string }>;
  createdAt: string;
  lines: LineView[];
  /** A Maybe: known (value) or why not. */
  ready: { known: true; value: boolean } | { known: false; reason: string };
  /** Present only for a reader of prices. */
  total?: Money;
  supplierCosts?: SupplierCostRow[];
  /** The order's receipts, oldest first (the last counts). Only for a reader of prices (purchase.read). */
  receipts?: ReceiptView[];
  supplierCost?: { known: true; invoiced: string; credited: string; net: string; paid: string } | { known: false; reason: string };
}

export interface SupplierView {
  id: string;
  name: string;
  kind: string;
  storeRef: string | null;
  phone: string | null;
  email: string | null;
  addressLine: string | null;
  note: string | null;
  active: boolean;
}

export interface CostState {
  total: string;
  lines: number;
  unknownLines: string[];
}

export interface MaterialsBody {
  orderGate: { allowed: boolean; releaseAt: string; reasons: string[] };
  orders: OrderView[];
  /** Empty for a role that does not read prices: not the same as "no supplier". */
  suppliers: SupplierView[];
  /** Present only for a reader of cost (cost.read or purchase.read). */
  costViews?: { byState: Record<"estimated" | "committed" | "invoiced" | "paid", CostState>; counted: Money };
  jobCosts?: { direct?: Money | Withheld; recorded?: Money | Withheld; permitFee?: Money | null; cardFee?: Money | null; contract?: Money; profit?: Money };
}

export interface ScheduleEntry {
  id: string;
  kind: "install" | "delivery";
  startsOn: string;
  endsOn: string;
  status: "tentative" | "confirmed" | "cancelled";
  rescheduleReason: string | null;
  confirmationNote: string | null;
  confirmationDocumentId: string | null;
  /** Echoed by a confirmation, so the same dates and crew are no change. */
  crewMemberId?: string | null;
  moveGroup?: string | null;
}

/** The part of GET /api/projects/:id/readiness this page reads. `permit.feeCents` and `cardFeeCents` are there only for a role that sees the permit fee. */
export interface ScheduleBody {
  schedule: { install: ScheduleEntry | null; delivery: ScheduleEntry | null };
  permit: { permitRequired?: string; feeCents?: string | null; cardFeeCents?: string | null } | null;
}

export interface MaterialsData {
  head: Load<JobHead>;
  overview: Load<OverviewBody>;
  materials: Load<MaterialsBody>;
  /** The delivery day. A refused or failed read is "no day read", never a denied page. */
  schedule: Load<ScheduleBody>;
  /** The role's level on each access area (GET /api/me/access); null until read. */
  levels: Record<string, string> | null;
  /** The General contractor's job: whether it is assigned to him (GET /api/projects/:id/gc-assignment); null while unread, and for any other role. */
  assignedToMe: boolean | null;
  /** The job's receipt photos (Owner and Admin only, the one role that files them); null or absent: not read, which is not "none". */
  receiptDocs?: ReceiptDoc[] | null;
}

export const LOADING: MaterialsData = { head: "loading", overview: "loading", materials: "loading", schedule: "loading", levels: null, assignedToMe: null };

async function read<T>(call: Promise<T>): Promise<Load<T>> {
  try {
    const body = await call;
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : e instanceof ApiError && e.status === 404 ? "missing" : "unavailable";
  }
}

/** Whether the role's readiness read is answered (server/authorize.ts): `grant` is Sales's readiness grant, null while not known (Sales then wait for it). */
export function readsReadiness(role: string, grant: boolean | null): boolean {
  if (role === "estimator") return grant === true;
  return role === "owner_admin" || role === "project_manager" || role === "general_contractor";
}

export function useMaterialsData(jobId: string, role: string = ""): { data: MaterialsData; reload: () => void } {
  const [data, setData] = useState<MaterialsData>(LOADING);
  const [n, setN] = useState(0);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    const set = (patch: Partial<MaterialsData>) => !ctl.signal.aborted && setData((d) => ({ ...d, ...patch }));
    // A reload keeps what is drawn (an open sheet, typed text) and replaces each part as its answer comes: the first read of a job shows the loading state.
    if (shown.current !== jobId) {
      shown.current = jobId;
      setData(LOADING);
    }
    void read(api<JobHead>("GET", `/api/projects/${jobId}`, undefined, ctl.signal)).then((head) => set({ head }));
    void read(api<OverviewBody>("GET", `/api/projects/${jobId}/overview`, undefined, ctl.signal)).then((overview) => set({ overview }));
    void read(api<MaterialsBody>("GET", `/api/projects/${jobId}/materials`, undefined, ctl.signal)).then((materials) => set({ materials }));
    // readiness.read: the Owner or an Admin, the Project manager, the General contractor; Sales only with the readiness grant (GET /api/me). A read the
    // role cannot open is not sent (it would log a 403): the delivery day then shows as unread, as a refused read always did.
    const readSchedule = () => void read(api<ScheduleBody>("GET", `/api/projects/${jobId}/readiness`, undefined, ctl.signal)).then((schedule) => set({ schedule }));
    if (readsReadiness(role, null)) readSchedule();
    else if (role === "estimator") {
      void api<{ readinessGrant?: boolean }>("GET", "/api/me", undefined, ctl.signal)
        .then((me) => (readsReadiness(role, me.readinessGrant === true) ? readSchedule() : set({ schedule: "denied" })))
        .catch(() => set({ schedule: "denied" }));
    } else set({ schedule: "denied" });
    void api<{ areas: Array<{ area: string; level: string }> }>("GET", "/api/me/access", undefined, ctl.signal)
      .then((a) => set({ levels: Object.fromEntries(a.areas.map((x) => [x.area, x.level])) }))
      .catch(() => set({ levels: null }));
    if (role === "owner_admin") {
      // The receipt photos: the job's own documents of kind receipt. A failed read leaves them unread (null), never "none".
      void api<{ documents: Array<{ id: string; kind: string; fileName: string; createdAt: string }> }>("GET", `/api/projects/${jobId}/job-documents`, undefined, ctl.signal)
        .then((r) => set({ receiptDocs: r.documents.filter((d) => d.kind === "receipt").map((d) => ({ id: d.id, fileName: d.fileName, createdAt: d.createdAt })) }))
        .catch(() => set({ receiptDocs: null }));
    }
    if (role === "general_contractor") {
      // Whose job it is: the assignment names a user, and /api/me says which user this is.
      void Promise.all([
        api<{ userId: string }>("GET", "/api/me", undefined, ctl.signal),
        api<{ current: { generalContractor: { userId: string } } | null }>("GET", `/api/projects/${jobId}/gc-assignment`, undefined, ctl.signal),
      ])
        .then(([me, a]) => set({ assignedToMe: !!me.userId && a.current?.generalContractor.userId === me.userId }))
        .catch(() => set({ assignedToMe: false }));
    }
    return () => ctl.abort();
  }, [jobId, role, n]);
  return { data, reload: useCallback(() => setN((x) => x + 1), []) };
}
