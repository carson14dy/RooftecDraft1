// The Payments page's data (A34c), on A28's pattern (app/pages/project/overview/data.ts): one page load reads the job's head (GET /api/projects/:id) and the job's
// Overview (the frame's step, person and due day, and the funding line). For the Owner or an Admin it then reads the payments (GET /api/projects/:id/payments,
// server/payments.ts: payment.read, theirs alone), the agreement page (GET /api/projects/:id/agreement: the people a payment may name, the company's day and zone)
// and the job's deliveries (GET /api/projects/:id/deliveries: the hand-overs). Every other office role reads the balance word and, where the role may,
// the schedule's amounts (GET /api/projects/:id/balance, server/job-scope.ts) and nothing of the ledger. On the client, so the loading and unavailable
// states can be reached. Every shape below is what the server sends; a field that is absent is absent, and the page never fills it in.
import { useCallback, useEffect, useRef, useState } from "react";

import type { DeliveryChannel, DeliveryPurpose, DeliveryStatus, SuppressReason } from "@rooftec/domain";

import type { PaymentsData as PaymentsBody } from "../../../components/payments/payments-view";
import { api, ApiError } from "../../../lib/api";
import type { JobHead, Load, OverviewBody } from "../overview/data";

export type { JobHead, Load, OverviewBody, PaymentsBody };

/** The people the agreement page lists (GET /api/projects/:id/agreement): the only part of that read this page uses. */
export interface AgreementPageData {
  contacts: Array<{ projectContactId: string; name: string; role: string }>;
}

/** A person and the time of a step of a hand-over, as the server writes them (GET /api/projects/:id/deliveries). */
type Step = { userId: string; name: string | null; at: string } | null;
/** One hand-over row as the deliveries read sends it: the fields this page reads. */
export interface DeliveryView {
  id: string;
  purpose: DeliveryPurpose;
  channel: DeliveryChannel;
  channelText: string;
  projectContactId: string;
  contactName: string;
  paymentDocumentId?: string | null;
  status: DeliveryStatus;
  suppressedReason: SuppressReason | null;
  created: Step;
  approved: Step;
  handed: Step;
  sentAt: string | null;
  /** Who confirmed the hand-over sent or failed, and when (the server's `outcome`); absent or null when nobody has. */
  outcome?: Step;
  /** Why a failed hand-over failed (the server's `failedReason`); absent or null when none was recorded. */
  failedReason?: string | null;
  /** The row's version, which a follow-up (Mark sent, Mark failed) sends back so the server refuses a row that changed since it was read. */
  revision: number;
  /** The customer's link: revoked or live, until the end of `expiresOn`; null for a hand-over with no link. */
  link: { linkId: string | null; expiresOn: string | null; revoked: boolean } | null;
}

/** GET /api/projects/:id/balance for a role that is not the Owner's office: one word, and the schedule's amounts where the role may read them. */
export interface BalanceBody {
  balance: { word: "Paid" | "Outstanding" | "Not paid" | "Unknown" };
  schedule?: { known: true; installments: Array<{ kind: "deposit" | "progress" | "final"; amount: string; dueUpon: string; dueOn: string | null }> } | { known: false };
}

/** One line of GET /api/projects/:id/commission (server/commission.ts salesView and ownerView): the seller's answer holds no `working`; the Owner's or an Admin's does. */
export interface CommissionAmount {
  known: boolean;
  /** Written by the server as plain dollar text ("360.00", "-120.00"): the page adds the sign. */
  dollars?: string;
  /** The server's own words for an unknown amount ("unknown: this job's costs are not complete"). */
  text?: string;
}
export interface CommissionLine {
  id: string;
  kind: "payment" | "reversal" | "closeout_adjustment";
  installment: "deposit" | "progress" | "final" | null;
  leadType: "company" | "found";
  rate: string | null;
  amount: CommissionAmount;
  state: "earned" | "approved" | "paid_out";
  working?: { payment: string | null; clearedOn: string | null; profit?: { known: boolean } } /* payment: written by the server ("3000.00") */;
}
export interface CommissionBody {
  commission: { seller?: { userId: string; name: string | null } | null; leadType: "company" | "found"; lines: CommissionLine[] };
}

export interface PageData {
  head: Load<JobHead>;
  overview: Load<OverviewBody>;
  /** The Owner's or an Admin's read; "skipped" for any other role (no request is sent). */
  payments: Load<PaymentsBody> | "skipped";
  agreement: Load<AgreementPageData> | "skipped";
  deliveries: Load<{ deliveries: DeliveryView[] }> | "skipped";
  /** Any other office role's read; "skipped" for the Owner or an Admin. */
  balance: Load<BalanceBody> | "skipped";
  /** The commission read (GET /api/projects/:id/commission): the Owner or an Admin, and Sales (the server refuses a job that is not theirs); "skipped" for every other role. */
  commission?: Load<CommissionBody> | "skipped";
  /** The role's level on each access area (GET /api/me/access); null until read. */
  levels: Record<string, string> | null;
}

export const LOADING: PageData = { head: "loading", overview: "loading", payments: "loading", agreement: "loading", deliveries: "loading", balance: "loading", commission: "loading", levels: null };

async function read<T>(call: Promise<T>): Promise<Load<T>> {
  try {
    const body = await call;
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : e instanceof ApiError && e.status === 404 ? "missing" : "unavailable";
  }
}

/** Who reads the ledger: payment.read is the Owner's or an Admin's alone (server/authorize.ts), the one stored role `owner_admin`. */
export const readsLedger = (role: string): boolean => role === "owner_admin";
/** Who reads the commission: the Owner or an Admin, and Sales (commission.read; the Project manager and the General contractor never). */
export const readsCommission = (role: string): boolean => role === "owner_admin" || role === "estimator";
/** Whether Sales's own lines (GET /api/commission) include a line on this job: only then does the job's commission read answer for them. */
export function hasOwnLines(mine: unknown, jobId: string): boolean {
  const lines = (mine as { commission?: { lines?: unknown } } | null)?.commission?.lines;
  return Array.isArray(lines) && lines.some((l) => (l as { projectId?: string } | null)?.projectId === jobId);
}
/** The roles that open a Payments page at all: every office role. The Crew role has none. */
export const opensPage = (role: string): boolean => role === "owner_admin" || role === "project_manager" || role === "estimator" || role === "general_contractor";

export function usePaymentsData(jobId: string, role: string): { data: PageData; reload: () => void } {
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
      set({ head: "denied", overview: "denied", payments: "skipped", agreement: "skipped", deliveries: "skipped", balance: "skipped", commission: "skipped" });
      return () => ctl.abort();
    }
    const ledger = readsLedger(role);
    void read(api<JobHead>("GET", `/api/projects/${jobId}`, undefined, ctl.signal)).then((head) => set({ head }));
    void read(api<OverviewBody>("GET", `/api/projects/${jobId}/overview`, undefined, ctl.signal)).then((overview) => set({ overview }));
    void api<{ areas: Array<{ area: string; level: string }> }>("GET", "/api/me/access", undefined, ctl.signal)
      .then((a) => set({ levels: Object.fromEntries(a.areas.map((x) => [x.area, x.level])) }))
      .catch(() => set({ levels: null }));
    const readCommission = () => void read(api<CommissionBody>("GET", `/api/projects/${jobId}/commission`, undefined, ctl.signal)).then((commission) => set({ commission }));
    if (role === "owner_admin") readCommission();
    else if (readsCommission(role)) {
      // Sales: the job's read answers 403 for a job that is not theirs (a console error), and nothing client-side names the seller. Their own lines
      // (GET /api/commission, always open to them) name the jobs they have lines on, so the job's read is sent only for one of those.
      void api<{ commission: { lines: Array<{ projectId?: string }> } }>("GET", "/api/commission", undefined, ctl.signal)
        .then((mine) => (hasOwnLines(mine, jobId) ? readCommission() : set({ commission: "skipped" })))
        .catch(() => set({ commission: "skipped" }));
    } else set({ commission: "skipped" });
    if (ledger) {
      set({ balance: "skipped" });
      void read(api<PaymentsBody>("GET", `/api/projects/${jobId}/payments`, undefined, ctl.signal)).then((payments) => set({ payments }));
      void read(api<AgreementPageData>("GET", `/api/projects/${jobId}/agreement`, undefined, ctl.signal)).then((agreement) => set({ agreement }));
      void read(api<{ deliveries: DeliveryView[] }>("GET", `/api/projects/${jobId}/deliveries`, undefined, ctl.signal)).then((deliveries) => set({ deliveries }));
    } else {
      set({ payments: "skipped", agreement: "skipped", deliveries: "skipped" });
      void read(api<BalanceBody>("GET", `/api/projects/${jobId}/balance`, undefined, ctl.signal)).then((balance) => set({ balance }));
    }
    return () => ctl.abort();
  }, [jobId, role, n]);
  return { data, reload: useCallback(() => setN((x) => x + 1), []) };
}
