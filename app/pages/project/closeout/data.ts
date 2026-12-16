// The Closeout page's data (A37 screen), on A34c's and A35a's pattern: one page load reads the job's head (GET /api/projects/:id), the job's Overview (the frame's
// step and person, and the lien dates), the closeout read (GET /api/projects/:id/closeout, server/closeout.ts: closeout.read) and what the role may open
// (GET /api/me/access). A General contractor also reads whether the job is assigned to him; the Owner or an Admin also reads the agreement page for the
// customer's phone number the review request names. Every shape below is what the server sends; a field that is absent is absent, and the page never fills it in.
import { useCallback, useEffect, useRef, useState } from "react";

import { api, ApiError } from "../../../lib/api";
import { type AccessArea, gcMayWrite, mayDoAction } from "../access";
import type { JobHead, Load, OverviewBody } from "../overview/data";
import type { DeliveryView } from "../payments/data";

export type { JobHead, Load, OverviewBody };
// The shared helpers moved to ../access.ts; they stay importable from here.
export { type AccessArea, gcMayWrite, mayDoAction };

/** A completion record as the closeout read sends it (server/closeout.ts recordView). */
export interface RecordView {
  id: string;
  kind: "physical" | "paperwork" | "closed";
  at: string;
  by: string;
  name: string | null;
  /** The day the work was finished (physical only). */
  completedOn: string | null;
  supersedesId: string | null;
}

export interface PunchView {
  id: string;
  text: string;
  status: "open" | "done";
  photoId: string | null;
}

export interface CheckView {
  id: string;
  lineKey: string;
  done: boolean;
  evidenceTable: string | null;
  evidenceId: string | null;
  note: string | null;
  by: string;
  at: string;
}

export interface DocumentView {
  id: string;
  kind: "completion_certificate" | "warranty";
  contractVersionId: string;
  sha256: string;
  createdAt: string;
  /** The older stored versions of this document, newest first (absent from an older server). */
  old?: Array<{ id: string; sha256: string; createdAt: string }>;
}

export interface WarrantyView {
  id: string;
  laborYears: number | null;
  laborYearsDisplay: string;
  registrationNumber: string | null;
  product: string | null;
  color: string | null;
  startsOn: string | null;
  shiftCodeDocumentId: string | null;
  receiptDocumentId: string | null;
  registrationDocumentId: string | null;
  by: string;
  at: string;
}

export interface ReasonView {
  code: string;
  message: string;
  stage?: string;
}

/** GET /api/projects/:id/closeout. `money` and `commission` are null for a role that may not read them. */
export interface CloseoutBody {
  flags: { physical: boolean; paperwork: boolean; paid: { known: true; value: boolean } | { known: false; reason: string } };
  callback: boolean;
  records: { physical: RecordView | null; paperwork: RecordView | null; closed: RecordView | null };
  stages: { present: string[]; missing: string[] };
  punch: PunchView[];
  checks: CheckView[];
  documents: DocumentView[];
  laborWarranty: { years: number | null; display: string };
  permit: { required: "yes" | "no" | "unknown"; status: string | null } | null;
  warranty: WarrantyView | null;
  callbacks: Array<{ id: string; status: string; nextAction: string; createdAt: string }>;
  closeAllowed: { ok: true } | { ok: false; reasons: ReasonView[] };
  commission: { hasSeller: boolean } | null;
  money: { contract: string; collected: string; outstanding: string } | null;
  /** Who takes the follow-up and the review request's hand-over, by name (server followUpPerson); null when no one could. Absent from an older server. */
  followUpName?: string | null;
  note: string;
}

/** The customer's first phone number, as the agreement page lists it (the Owner or an Admin reads it; the number is masked by the server). Null when it is not read or there is none. */
export interface ContactRead {
  name: string;
  /** The masked phone number the server sends. */
  phone: string | null;
  pointId: string | null;
}

/** GET /api/projects/:id/review-request (delivery.handover): the job's one review request, as the server sends it; the page never reads its body or the customer's number. */
export interface ReviewRequestView {
  id: string;
  handedToName: string | null;
  handedByName: string | null;
  handedAt: string;
  result: { kind: string; other: string | null; by: string; at: string } | null;
  revision: number;
}
export interface ReviewRead {
  request: ReviewRequestView | null;
}
/** GET /api/projects/:id/watch (lead.create): whether the job's property is watched for storms. */
export interface StormRead {
  propertyId: string;
  watching: boolean;
  id: string | null;
  since: string | null;
}

export interface PageData {
  head: Load<JobHead>;
  overview: Load<OverviewBody>;
  closeout: Load<CloseoutBody>;
  /** The role's level on each access area (GET /api/me/access); null until read. */
  levels: Record<string, string> | null;
  /** A General contractor's job: whether it is assigned to him; null while unread, and for any other role. */
  assignedToMe: boolean | null;
  /** The company's General contractors now (GET /api/projects/:id/gc-assignment), read with `assignedToMe`; null while unread or when the read failed. */
  generalContractors: number | null;
  /** The Owner's or an Admin's read of the customer for the review request; "skipped" for every other role. */
  contact: ContactRead | null | "skipped";
  /** The review request read (delivery.handover); "skipped" when the role's access has no such key, null when the read failed or is not back yet ("not read"). */
  review: ReviewRead | null | "skipped";
  /** The storm watch read (lead.create), on the same terms as `review`. */
  storm: StormRead | null | "skipped";
  /** The Owner's or an Admin's read of the agreement for the Send controls; "skipped" for every other role, null when it was not read or names no agreement. Absent in tests that do not send. */
  send?: SendRead | null | "skipped";
  /** The job's hand-overs (GET /api/projects/:id/deliveries), read for the Owner or an Admin: the Send controls' memory of who was handed and the sent line. Null when not read. */
  deliveries?: DeliveryView[] | null | "skipped";
}

export const LOADING: PageData = { head: "loading", overview: "loading", closeout: "loading", levels: null, assignedToMe: null, generalContractors: null, contact: "skipped", review: null, storm: null };

async function read<T>(call: Promise<T>): Promise<Load<T>> {
  try {
    const body = await call;
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : e instanceof ApiError && e.status === 404 ? "missing" : "unavailable";
  }
}

/** The roles that open a Closeout page: every office role (closeout.read: the Owner, Admins and the General contractor; the Project manager and Sales read). Crew has none. */
export const opensPage = (role: string): boolean => role === "owner_admin" || role === "project_manager" || role === "estimator" || role === "general_contractor";

/** The agreement page's first contact and phone number (GET /api/projects/:id/agreement, agreement.read), as far as the page uses them. */
interface AgreementContacts {
  contacts?: Array<{ name?: string; points?: Array<{ id: string; kind: string; masked?: string }> }>;
}

/**
 * What the Send controls of a stored certificate or warranty read from the same agreement page: the agreement (its id and state) and the owner and signer contacts with
 * each phone or email the customer consented to and the e-records consent on file per channel. The server's hand-over re-checks every fact, so this only decides who is offered.
 */
export interface SendRead {
  agreementId: string;
  executed: boolean;
  contacts: Array<{ projectContactId: string; name: string; points: Array<{ id: string; kind: string; consent: boolean }>; eRecords: { sms: boolean; email: boolean } }>;
}
interface AgreementSendWire {
  agreement?: { id?: string; state?: string } | null;
  contacts?: Array<{ projectContactId?: string; name?: string; points?: Array<{ id: string; kind: string; consent?: boolean }>; eRecords?: { sms?: unknown; email?: unknown } }>;
}
/** The send read of the agreement page; null when it names no agreement. */
export function sendReadOf(a: AgreementSendWire): SendRead | null {
  const ag = a.agreement;
  if (!ag || typeof ag.id !== "string") return null;
  return {
    agreementId: ag.id,
    executed: ag.state === "executed",
    contacts: (a.contacts ?? []).flatMap((c) =>
      typeof c.projectContactId === "string"
        ? [{ projectContactId: c.projectContactId, name: c.name ?? "", points: (c.points ?? []).map((p) => ({ id: p.id, kind: p.kind, consent: p.consent === true })), eRecords: { sms: !!c.eRecords?.sms, email: !!c.eRecords?.email } }]
        : [],
    ),
  };
}

export function contactOf(a: AgreementContacts): ContactRead | null {
  const first = a.contacts?.[0];
  if (!first) return null;
  const phone = first.points?.find((p) => p.kind === "phone");
  return { name: first.name ?? "", phone: phone?.masked ?? null, pointId: phone?.id ?? null };
}

/** The two optional reads, each asked only for a role the server lets through: the review request (delivery.handover, the Quote area) and the storm watch (lead.create, the Leads area). */
export function pageReads(areas: AccessArea[] | undefined): { review: boolean; storm: boolean } {
  return { review: mayDoAction(areas, "quote", "delivery.handover"), storm: mayDoAction(areas, "leads", "lead.create") };
}

export function useCloseoutData(jobId: string, role: string): { data: PageData; reload: () => void } {
  const [data, setData] = useState<PageData>(LOADING);
  const [n, setN] = useState(0);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    const set = (patch: Partial<PageData>) => !ctl.signal.aborted && setData((d) => ({ ...d, ...patch }));
    const key = `${jobId}:${role}`;
    // A reload keeps what is drawn (an open sheet, typed text) and replaces each part as its answer comes: the first read of a job shows the loading state.
    if (shown.current !== key) {
      shown.current = key;
      setData(LOADING);
    }
    if (!opensPage(role)) {
      set({ head: "denied", overview: "denied", closeout: "denied", contact: "skipped", review: "skipped", storm: "skipped", send: "skipped", deliveries: "skipped" });
      return () => ctl.abort();
    }
    void read(api<JobHead>("GET", `/api/projects/${jobId}`, undefined, ctl.signal)).then((head) => set({ head }));
    void read(api<OverviewBody>("GET", `/api/projects/${jobId}/overview`, undefined, ctl.signal)).then((overview) => set({ overview }));
    void read(api<CloseoutBody>("GET", `/api/projects/${jobId}/closeout`, undefined, ctl.signal)).then((closeout) => set({ closeout }));
    void api<{ areas: AccessArea[] }>("GET", "/api/me/access", undefined, ctl.signal)
      .then((a) => {
        const levels = Object.fromEntries(a.areas.map((x) => [x.area, x.level]));
        set({ levels });
        // The review request and the storm watch are read only for a role that holds the server's key for them (delivery.handover, lead.create), from the access answer's level or its partial rights:
        // the General contractor's default Quote cell is Read, and the server refuses him the read. A refusal (Sales on a job they did not sell: 403 not_your_job) or a failure leaves that part "not read".
        const reads = pageReads(a.areas);
        if (reads.review) {
          void api<ReviewRead>("GET", `/api/projects/${jobId}/review-request`, undefined, ctl.signal).then((r) => set({ review: r && typeof r === "object" ? r : null })).catch(() => set({ review: null }));
        } else set({ review: "skipped" });
        if (reads.storm) {
          void api<StormRead>("GET", `/api/projects/${jobId}/watch`, undefined, ctl.signal).then((r) => set({ storm: r && typeof r === "object" ? r : null })).catch(() => set({ storm: null }));
        } else set({ storm: "skipped" });
      })
      .catch(() => set({ levels: null, review: "skipped", storm: "skipped" }));
    if (role === "owner_admin") {
      void api<AgreementContacts>("GET", `/api/projects/${jobId}/agreement`, undefined, ctl.signal)
        .then((a) => set({ contact: contactOf(a), send: sendReadOf(a) }))
        .catch(() => set({ contact: null, send: null }));
      void api<{ deliveries: DeliveryView[] }>("GET", `/api/projects/${jobId}/deliveries`, undefined, ctl.signal)
        .then((r) => set({ deliveries: Array.isArray(r?.deliveries) ? r.deliveries : null }))
        .catch(() => set({ deliveries: null }));
    } else set({ contact: "skipped", send: "skipped", deliveries: "skipped" });
    if (role === "general_contractor") {
      void Promise.all([
        api<{ userId: string }>("GET", "/api/me", undefined, ctl.signal),
        api<{ current: { generalContractor: { userId: string } } | null; generalContractors?: number }>("GET", `/api/projects/${jobId}/gc-assignment`, undefined, ctl.signal),
      ])
        .then(([me, a]) => set({ assignedToMe: !!me.userId && a.current?.generalContractor.userId === me.userId, generalContractors: typeof a.generalContractors === "number" ? a.generalContractors : null }))
        .catch(() => set({ assignedToMe: false, generalContractors: null }));
    }
    return () => ctl.abort();
  }, [jobId, role, n]);
  return { data, reload: useCallback(() => setN((x) => x + 1), []) };
}
