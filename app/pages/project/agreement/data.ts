// The Agreement page's data (A33c2), on A34c's pattern (app/pages/project/payments/data.ts): one page load reads the job's head (GET /api/projects/:id), the job's Overview
// (the frame's step, person and due day) and the agreement page (GET /api/projects/:id/agreement, server/agreements.ts: agreement.read; its `can` flags say who may
// prepare, record, execute and void). The Owner or an Admin (`can.manage`) also reads the company record (GET /api/company: the display name and the revision a change
// sends back), which only the identity sheet needs. On the client, so the loading and unavailable states can be reached. Every shape below is what the server sends;
// a field that is absent is absent, and the page never fills it in. The job's deliveries (A33d1) are read beside it: the delivery log and its controls.
import { useCallback, useEffect, useRef, useState } from "react";

import type { agreementView } from "../../../../server/agreements";
import type { AgreementPageData as ReadBody, DeliveryView } from "../../../components/agreement/view";
import type { WarningView } from "../../../lib/acknowledge";
import { api, ApiError } from "../../../lib/api";
import type { JobHead, Load, OverviewBody } from "../overview/data";

export type { DeliveryView, JobHead, Load, OverviewBody };

/** One agreement as the server writes it: the view the old screen's own types leave some fields out of (the gate, the notices, the paper, the answers). */
type FullBody = Awaited<ReturnType<typeof agreementView>>;
/** The contract total is customer paper: a General contractor without the Customer amounts permission is sent the agreement with no `total` at all. */
export type AgreementBody = Omit<FullBody, "version"> & { version: Omit<FullBody["version"], "total"> & { total?: FullBody["version"]["total"] } };

/** GET /api/projects/:id/agreement. */
export interface AgreementPage extends Omit<ReadBody, "agreement" | "can"> {
  /** `attach`: this person may attach a signed copy (the Owner or an Admin, or Sales on a job they sold). */
  /** `handover`: this person may queue an agreement delivery for the Owner or an Admin to approve and hand off (Sales and the Project manager; the server holds Sales to their own job). */
  can: ReadBody["can"] & { attach: boolean; handover: boolean };
  /** The job's sales language ("en" or "es"), whether or not an agreement exists. */
  salesLanguage: string;
  /** The server stripped the customer amounts (an Estimator on a job they did not sell; every General contractor body). */
  amountsWithheld?: true;
  /** The paperwork rule set the job runs under (A60c). Absent on an older read: the page is then as it always was. */
  ruleSet?: { known: true; key: string } | { known: false; reason: string };
  /** legal1: the legal warnings that apply now (the rule set unknown, a Spanish paper before execution, what the hold's override would warn about), pending or acknowledged. `agreement.warnings` stays the signer codes. */
  warnings?: WarningView[];
  agreement: AgreementBody | null;
}

/** GET /api/company: what the identity sheet starts from. */
export interface CompanyBody {
  name: string;
  legal_name: string | null;
  legal_address: string | null;
  city_license_no: string | null;
  excise_license_no: string | null;
  revision: number;
}

export interface PageData {
  head: Load<JobHead>;
  overview: Load<OverviewBody>;
  agreement: Load<AgreementPage>;
  /** The Owner's or an Admin's read; "skipped" for every other role (and until the agreement page says they may manage). */
  company: Load<CompanyBody> | "skipped";
  /** GET /api/projects/:id/deliveries (agreement.read): every delivery of the job; the page draws the agreement's own (`isAgreementDelivery`). */
  deliveries: Load<{ deliveries: DeliveryView[] }>;
  /** The role's level on each access area (GET /api/me/access); null until read. */
  levels: Record<string, string> | null;
}

export const LOADING: PageData = { head: "loading", overview: "loading", agreement: "loading", company: "loading", deliveries: "loading", levels: null };

async function read<T>(call: Promise<T>): Promise<Load<T>> {
  try {
    const body = await call;
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : e instanceof ApiError && e.status === 404 ? "missing" : "unavailable";
  }
}

/** The roles that open the Agreement page at all: every office role. The Crew role has none (and the server answers 403 to anyone without agreement.read). */
export const opensPage = (role: string): boolean => role === "owner_admin" || role === "project_manager" || role === "estimator" || role === "general_contractor";

export function useAgreementData(jobId: string, role: string): { data: PageData; reload: () => void; reloadCompany: () => void } {
  const [data, setData] = useState<PageData>(LOADING);
  const [n, setN] = useState(0);
  const shown = useRef<string | null>(null);
  // Each company read takes a number; only the newest one's answer is kept, so a Retry and a page reload never leave an older revision drawn.
  const companySeq = useRef(0);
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
      set({ head: "denied", overview: "denied", agreement: "denied", company: "skipped", deliveries: "denied" });
      return () => ctl.abort();
    }
    void read(api<JobHead>("GET", `/api/projects/${jobId}`, undefined, ctl.signal)).then((head) => set({ head }));
    void read(api<OverviewBody>("GET", `/api/projects/${jobId}/overview`, undefined, ctl.signal)).then((overview) => set({ overview }));
    void read(api<{ deliveries: DeliveryView[] }>("GET", `/api/projects/${jobId}/deliveries`, undefined, ctl.signal)).then((deliveries) => set({ deliveries }));
    void api<{ areas: Array<{ area: string; level: string }> }>("GET", "/api/me/access", undefined, ctl.signal)
      .then((a) => set({ levels: Object.fromEntries(a.areas.map((x) => [x.area, x.level])) }))
      .catch(() => set({ levels: null }));
    void read(api<AgreementPage>("GET", `/api/projects/${jobId}/agreement`, undefined, ctl.signal)).then((agreement) => {
      set({ agreement });
      // The company record is the Owner's or an Admin's: the server's own flag decides, never the role.
      const seq = ++companySeq.current;
      if (typeof agreement !== "string" && agreement.can.manage)
        void read(api<CompanyBody>("GET", "/api/company", undefined, ctl.signal)).then((company) => {
          if (seq === companySeq.current) set({ company });
        });
      else set({ company: "skipped" });
    });
    return () => ctl.abort();
  }, [jobId, role, n]);
  // Retry on a failed company read (old rule F39): only the company record is read again; the rest of the page stays as drawn. The answer is dropped if the job or role changed meanwhile.
  const live = useRef(`${jobId}:${role}`);
  live.current = `${jobId}:${role}`;
  const reloadCompany = useCallback(() => {
    const at = `${jobId}:${role}`;
    const seq = ++companySeq.current;
    setData((d) => (d.company === "unavailable" ? { ...d, company: "loading" } : d));
    void read(api<CompanyBody>("GET", "/api/company")).then((company) => {
      if (live.current === at && seq === companySeq.current) setData((d) => (d.company === "skipped" ? d : { ...d, company }));
    });
  }, [jobId, role]);
  return { data, reload: useCallback(() => setN((x) => x + 1), []), reloadCompany };
}
