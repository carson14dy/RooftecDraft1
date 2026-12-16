// The Production page's data (A36a-1 screen), on A37's pattern: one page load reads the job's head (GET /api/projects/:id), the job's Overview (the frame's step and person),
// what the role may open (GET /api/me/access) and then, each only when the viewer holds the server's key for it, the readiness read (readiness.read), the job's schedule entries
// and work-order versions (permit.read, the Production or the Permit record area), the work-day proposals (project.read; the General contractor's count rule refuses him a job that
// is not his when the company has two) and the crew assignment (crew.assign). A read the viewer does not hold is never asked; a read that fails or is refused leaves its card
// "not read". Every shape below is what the server sends; a field that is absent is absent, and the page never fills it in.
import { useCallback, useEffect, useRef, useState } from "react";

import { api, ApiError } from "../../../lib/api";
import { type AccessArea } from "../access";
import { type ChangeOrdersBody, type ChangeRequestsBody, loadChanges } from "./co-data";
import { type HiddenBody, loadHidden } from "./hc-data";
import type { JobHead, Load, OverviewBody } from "../overview/data";

export type { JobHead, Load, OverviewBody };
export type { AccessArea };

export type FactStatus = "ready" | "not_ready" | "unknown";

/** One readiness line as the readiness read sends it for the role (server/readiness.ts viewFacts). `detail` (cents as text) is present only for a role that may read the amount. */
export interface FactView {
  line: string;
  status: FactStatus;
  code: string;
  constantId?: string;
  source: { table: string; id: string; actorId: string; at: string; versionId: string } | null;
  nextAction: { who: string; action: string } | null;
  detail?: { requiredCents: string; paidCents: string };
}

export interface SignoffView {
  id: string;
  signedBy: string;
  name: string | null;
  signedAt: string;
  contractVersionId: string;
  contractVersionNumber: number;
  workOrderVersionId: string;
  /** Null when the job was signed off with no work order yet (an acknowledged line, migration 369). */
  workOrderNumber: number | null;
  scheduleEntryId: string | null;
}

/** GET /api/projects/:id/readiness. Only the parts this page reads are typed. */
export interface ReadinessBody {
  facts: FactView[];
  allowed: { ok: true } | { ok: false; blockers: Array<{ line: string; code: string; status: FactStatus }> };
  factsSha256: string;
  current: { agreementId: string | null; contractVersionId: string | null; workOrderVersionId: string | null; scheduleEntryId: string | null };
  signoffs: SignoffView[];
  changedSinceSignoff: Array<{ line: string; code: string; who: string; action: string; changedBy: string | null; changedAt: string | null; changedByName: string | null }>;
  /** Every site review of the job, newest first (server/readiness.ts); absent from an older read. The page shows the head install entry's latest. */
  siteReviews?: SiteReviewView[];
}

export interface SiteReviewView {
  id: string;
  scheduleEntryId: string;
  weatherOk: boolean;
  siteOk: boolean;
  safetyNote: string | null;
  createdBy: string;
  createdAt: string;
}

/** One inspection on a permit record, as typed. */
export interface InspectionView {
  name: string;
  on: string | null;
  result: "scheduled" | "passed" | "failed";
  note: string | null;
}

/**
 * The job's head permit record as GET /api/projects/:id/permit sends it for the role (server/production.ts permitView). The fee and the card fee are present only for a role that may see them
 * (permit.fee); a field that is absent is absent. No owner, contractor, phone or email is in it.
 */
export interface PermitRecordView {
  id: string;
  permitRequired: "yes" | "no" | "unknown";
  noPermitReason: string | null;
  status: string | null;
  authority: string | null;
  permitNumber: string | null;
  feeCents?: string | null;
  cardFeeCents?: string | null;
  appliedOn: string | null;
  issuedOn: string | null;
  finaledOn: string | null;
  inspections: InspectionView[];
  postedCardPhotoId: string | null;
  fileIds: string[];
  /** The City values a person confirmed, each with the server's own source line. */
  sources: Record<string, { kind: "city"; on: string; confirmedBy: string; line: string }>;
  expires: { known: true; value: string } | { known: false; reason: string };
  createdBy: string;
  createdAt: string;
}
export interface PermitBody {
  permit: PermitRecordView | null;
  defaults: { permitRequired: "yes" | "no" | "unknown"; authority: string | null };
  expiry: { expiryDaysSet: boolean; warningDaysSet: boolean };
}

export interface EntryView {
  id: string;
  kind: "install" | "delivery";
  startsOn: string;
  endsOn: string;
  status: "tentative" | "confirmed" | "cancelled";
  crewMemberId: string | null;
  supersedesId: string | null;
  rescheduleReason: "weather" | "crew" | "materials" | "customer" | null;
  moveGroup: string | null;
  confirmationNote: string | null;
  confirmationDocumentId: string | null;
  createdBy: string;
  createdAt: string;
  isHead: boolean;
  crewMemberName: string | null;
  createdByName: string | null;
}
/** GET /api/projects/:id/schedule-entries: the whole chain of the job, newest first, and the id of each kind's head. */
export interface ScheduleBody {
  entries: EntryView[];
  heads: { install: string | null; delivery: string | null };
}

export interface DecisionView {
  id: string;
  workOrderVersionId: string;
  crewMemberId: string;
  decision: "accepted" | "rejected";
  /** Null for a role that may not read a crew rate (the crew-typed text can name one). */
  typedName: string | null;
  reason: string | null;
  /** True when the server left the reason out for this role. */
  reasonHidden?: boolean;
  onBehalf: boolean;
  createdAt: string;
  crewMemberName: string | null;
  createdBy: string;
  createdByName: string | null;
}
export interface WorkOrderView {
  id: string;
  number: number;
  content: {
    number: number;
    contractVersionNumber: number;
    property: string;
    sections: Array<{ name: string; system: string | null; squares: string }>;
    materials: Array<{ line: string; sku: string | null; unit: string; quantity: string }>;
    dates: { startsOn: string | null; endsOn: string | null };
    notes: string[];
  };
  createdAt: string;
  createdBy: string;
  createdByName: string | null;
  contractVersionId: string;
  isHead: boolean;
  decisions: DecisionView[];
}
/** GET /api/projects/:id/work-orders: every version of the job, newest first, with its decisions. No amount. */
export interface WorkOrdersBody {
  headId: string | null;
  workOrders: WorkOrderView[];
}

export interface ProposalView {
  id: string;
  day: string;
  note: string | null;
  status: "open" | "accepted" | "returned" | "withdrawn";
  proposedBy: string;
  proposedAt: string;
  decidedAt: string | null;
  reason: string | null;
  workDayId: string | null;
  revision: number;
}
/** GET /api/projects/:id/work-day-proposals, newest first. */
export interface WorkDaysBody {
  proposals: ProposalView[];
}

/** GET /api/projects/:id/crew: the crew members' phones assigned to the job and those that are not. */
export interface CrewBody {
  assigned: Array<{ userId: string; name: string; assignedAt: string | null }>;
  available: Array<{ userId: string; name: string }>;
}

/** One crew record as the rate view sends it; only these three fields are read. */
export interface CrewRecord {
  id: string;
  displayName: string;
  /** The login the record is linked to, or null. */
  userId: string | null;
}

export interface PageData {
  head: Load<JobHead>;
  overview: Load<OverviewBody>;
  readiness: Load<ReadinessBody>;
  schedule: Load<ScheduleBody>;
  workOrders: Load<WorkOrdersBody>;
  workDays: Load<WorkDaysBody>;
  crew: Load<CrewBody>;
  /** The job's head permit record (permit.read, the same key as the schedule). */
  permit: Load<PermitBody>;
  /** The job's change requests (the Production read) and, for the Owner and Admins only, its change-order lineage with amounts (A36b). */
  changes: Load<ChangeRequestsBody>;
  changeOrders: Load<ChangeOrdersBody>;
  /** The job's hidden condition and whether the viewer may report one (the inspection read, A36b PR 4). */
  hidden: Load<HiddenBody>;
  /** The role's level on each access area (GET /api/me/access); null until read. */
  levels: Record<string, string> | null;
  /** The same answer with each area's partial rights (the Full actions held while the area is not Full); null until read or when it failed. The write controls ask it. */
  access: AccessArea[] | null;
  /** A General contractor's job: whether it is assigned to him; null while unread, and for any other role. */
  assignedToMe: boolean | null;
  /** The company's General contractors now (GET /api/projects/:id/gc-assignment), read with `assignedToMe`; null while unread or when the read failed. */
  generalContractors: number | null;
  /** Sales only: whether the person holds the readiness grant (GET /api/me), which adds the sign-off to the readiness read; null while unread and for any other role. */
  readinessGrant: boolean | null;
  /** The General contractor only: the company's crew records (GET /api/crew-members, crew.rate), of which the one linked to his login is the one he answers a work order as; null while unread, when the read failed, and for any other role. */
  crewRecords: CrewRecord[] | null;
  /** When the last read came back (the offline line's "as of" time); null before any. */
  readAt: Date | null;
}

export const LOADING: PageData = { head: "loading", overview: "loading", readiness: "loading", schedule: "loading", workOrders: "loading", workDays: "loading", crew: "loading", permit: "loading", changes: "loading", changeOrders: "loading", hidden: "loading", levels: null, access: null, assignedToMe: null, generalContractors: null, readinessGrant: null, crewRecords: null, readAt: null };

async function read<T>(call: Promise<T>): Promise<Load<T>> {
  try {
    const body = await call;
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : e instanceof ApiError && e.status === 404 ? "missing" : "unavailable";
  }
}

/** The roles that open a Production page: every office role. Crew has none. */
export const opensPage = (role: string): boolean => role === "owner_admin" || role === "project_manager" || role === "estimator" || role === "general_contractor";

/** Which reads the viewer holds the server's key for. */
export interface ProductionReads {
  readiness: boolean;
  schedule: boolean;
  workOrders: boolean;
  workDays: boolean;
  crew: boolean;
  permit: boolean;
}

const levelOf = (areas: AccessArea[], area: string): string | null => areas.find((x) => x?.area === area)?.level ?? null;
const reads = (areas: AccessArea[], area: string): boolean => {
  const l = levelOf(areas, area);
  return l !== null && l !== "none";
};

/**
 * The reads the page asks, each by the key the server checks. permit.read is the Production area's read and the Permit record area's read, so either cell opens it; project.read is the
 * Pipeline's. readiness.read and crew.assign are role defaults that no access area exposes, so they follow the role (Sales ask for readiness because the readiness grant can add it; the server
 * answers 403 without it and the card says "not read"), failing closed: an unknown role asks for nothing. When the access answer is not read, the Production reads follow the role too.
 */
export function productionReads(areas: AccessArea[] | null | undefined, role: string): ProductionReads {
  const known = Array.isArray(areas);
  const office = opensPage(role);
  const permit = office && (known ? reads(areas, "production") || reads(areas, "permitRecord") : true);
  return {
    readiness: role === "owner_admin" || role === "project_manager" || role === "general_contractor" || role === "estimator",
    schedule: permit,
    workOrders: permit,
    workDays: office && (known ? reads(areas, "pipeline") : true),
    crew: role === "owner_admin" || role === "project_manager" || role === "general_contractor",
    permit,
  };
}

export function useProductionData(jobId: string, role: string): { data: PageData; reload: () => void } {
  const [data, setData] = useState<PageData>(LOADING);
  const [n, setN] = useState(0);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    const set = (patch: Partial<PageData>) => !ctl.signal.aborted && setData((d) => ({ ...d, ...patch, readAt: new Date() }));
    const key = `${jobId}:${role}`;
    // A reload keeps what is drawn and replaces each part as its answer comes: the first read of a job shows the loading state.
    if (shown.current !== key) {
      shown.current = key;
      setData(LOADING);
    }
    if (!opensPage(role)) {
      set({ head: "denied", overview: "denied", readiness: "denied", schedule: "denied", workOrders: "denied", workDays: "denied", crew: "denied", permit: "denied", changes: "denied", changeOrders: "denied", hidden: "denied" });
      return () => ctl.abort();
    }
    const get = <T,>(path: string) => read(api<T>("GET", `/api/projects/${jobId}${path}`, undefined, ctl.signal));
    void get<JobHead>("").then((head) => set({ head }));
    void get<OverviewBody>("/overview").then((overview) => set({ overview }));
    // The cards' reads wait for the access answer, which says which of them the viewer may ask for.
    void api<{ areas: AccessArea[] }>("GET", "/api/me/access", undefined, ctl.signal)
      .then((a) => a.areas, () => null)
      .then((areas) => {
        if (ctl.signal.aborted) return;
        const want = productionReads(areas, role);
        set({ access: areas, levels: areas ? Object.fromEntries(areas.map((x) => [x.area, x.level])) : null });
        // A read the viewer does not hold is not asked: its card says "not read".
        if (want.readiness) void get<ReadinessBody>("/readiness").then((readiness) => set({ readiness }));
        else set({ readiness: "denied" });
        if (want.schedule) void get<ScheduleBody>("/schedule-entries").then((schedule) => set({ schedule }));
        else set({ schedule: "denied" });
        if (want.workOrders) void get<WorkOrdersBody>("/work-orders").then((workOrders) => set({ workOrders }));
        else set({ workOrders: "denied" });
        if (want.workDays) void get<WorkDaysBody>("/work-day-proposals").then((workDays) => set({ workDays }));
        else set({ workDays: "denied" });
        if (want.crew) void get<CrewBody>("/crew").then((crew) => set({ crew }));
        else set({ crew: "denied" });
        if (want.permit) void get<PermitBody>("/permit").then((permit) => set({ permit }));
        else set({ permit: "denied" });
        loadChanges(jobId, role, want.permit, ctl.signal, set);
        loadHidden(jobId, ctl.signal, set);
      });
    if (role === "estimator") {
      void api<{ readinessGrant?: boolean }>("GET", "/api/me", undefined, ctl.signal)
        .then((me) => set({ readinessGrant: me.readinessGrant === true }))
        .catch(() => set({ readinessGrant: false }));
    }
    if (role === "general_contractor") {
      void Promise.all([
        api<{ userId: string }>("GET", "/api/me", undefined, ctl.signal),
        api<{ current: { generalContractor: { userId: string } } | null; generalContractors?: number }>("GET", `/api/projects/${jobId}/gc-assignment`, undefined, ctl.signal),
      ])
        .then(([me, a]) => set({ assignedToMe: !!me.userId && a.current?.generalContractor.userId === me.userId, generalContractors: typeof a.generalContractors === "number" ? a.generalContractors : null }))
        .catch(() => set({ assignedToMe: false, generalContractors: null }));
      // His own crew record (linked by the Owner) is the one he answers a work order as; the rate view lists every record with its login.
      void api<{ crewMembers: Array<{ id: string; displayName: string; userId?: string | null }> }>("GET", "/api/crew-members", undefined, ctl.signal)
        .then((r) => set({ crewRecords: (Array.isArray(r.crewMembers) ? r.crewMembers : []).map((m) => ({ id: m.id, displayName: m.displayName, userId: m.userId ?? null })) }))
        .catch(() => set({ crewRecords: null }));
    }
    return () => ctl.abort();
  }, [jobId, role, n]);
  return { data, reload: useCallback(() => setN((x) => x + 1), []) };
}
