// The Payments page's data (A34c), on A28's pattern (app/pages/project/overview/data.ts): one page load reads the job's head (GET /api/projects/:id) and the job's
// Overview (the frame's step, person and due day, and the funding line). For the Owner or an Admin it then reads the payments (GET /api/projects/:id/payments,
// server/payments.ts: payment.read, theirs alone), the agreement page (GET /api/projects/:id/agreement: the people a payment may name, the company's day and zone)
// and the job's deliveries (GET /api/projects/:id/deliveries: the hand-overs). Every other office role reads the balance word and, where the role may,
// the schedule's amounts (GET /api/projects/:id/balance, server/job-scope.ts) and nothing of the ledger. On the client, so the loading and unavailable
// states can be reached. Every shape below is what the server sends; a field that is absent is absent, and the page never fills it in.
import { useCallback, useEffect, useRef, useState } from "react";

import type { AgreementPageData, DeliveryView } from "../../../components/agreement/view";
import type { PaymentsData as PaymentsBody } from "../../../components/payments/payments-view";
import { api, ApiError } from "../../../lib/api";
import type { JobHead, Load, OverviewBody } from "../overview/data";

export type { AgreementPageData, DeliveryView, JobHead, Load, OverviewBody, PaymentsBody };

/** GET /api/projects/:id/balance for a role that is not the Owner's office: one word, and the schedule's amounts where the role may read them. */
export interface BalanceBody {
  balance: { word: "Paid" | "Outstanding" | "Not paid" | "Unknown" };
  schedule?: { known: true; installments: Array<{ kind: "deposit" | "progress" | "final"; amount: string; dueUpon: string; dueOn: string | null }> } | { known: false };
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
  /** The role's level on each access area (GET /api/me/access); null until read. */
  levels: Record<string, string> | null;
}

export const LOADING: PageData = { head: "loading", overview: "loading", payments: "loading", agreement: "loading", deliveries: "loading", balance: "loading", levels: null };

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
      set({ head: "denied", overview: "denied", payments: "skipped", agreement: "skipped", deliveries: "skipped", balance: "skipped" });
      return () => ctl.abort();
    }
    const ledger = readsLedger(role);
    void read(api<JobHead>("GET", `/api/projects/${jobId}`, undefined, ctl.signal)).then((head) => set({ head }));
    void read(api<OverviewBody>("GET", `/api/projects/${jobId}/overview`, undefined, ctl.signal)).then((overview) => set({ overview }));
    void api<{ areas: Array<{ area: string; level: string }> }>("GET", "/api/me/access", undefined, ctl.signal)
      .then((a) => set({ levels: Object.fromEntries(a.areas.map((x) => [x.area, x.level])) }))
      .catch(() => set({ levels: null }));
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
