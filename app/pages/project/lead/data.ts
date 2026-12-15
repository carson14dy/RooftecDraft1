// The lead page's data (A29 T2), as A28's Overview and A30's Measure do it: one page load reads the job (GET /api/projects/:id, which carries the contacts, the
// calls, the visits, the language history and `may`), the frame's step (GET /api/projects/:id/overview, step only), what the role may open (GET /api/me/access)
// and, for a General contractor, whether the job is assigned to him. On the client, so the loading and unavailable states can be reached.
import { useCallback, useEffect, useState } from "react";

import { api, ApiError } from "../../../lib/api";
import type { MemberRole } from "../../../lib/viewer";
import type { LeadData, LeadHead, LeadStep } from "./bag";
import type { Entry } from "../../property/values";
import type { Load } from "../overview/data";

export type { LeadData, LeadHead, Load };

export const LOADING: LeadData = { head: "loading", step: null, levels: null, assignedToMe: null };

async function read<T>(call: Promise<T>): Promise<Load<T>> {
  try {
    const body = await call;
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : e instanceof ApiError && e.status === 404 ? "missing" : "unavailable";
  }
}

interface OverviewStep {
  step?: { id: string; label: string; accountable?: { name: string } | null; due?: { text: string; on: string | null } | null };
}

const stepOf = (o: OverviewStep | null | undefined): LeadStep | null =>
  o?.step ? { id: o.step.id, label: o.step.label, accountable: o.step.accountable?.name ?? null, next: o.step.due?.text ?? null, due: o.step.due?.on ?? null } : null;

export function useLeadData(jobId: string, who: { userId: string; role: MemberRole }): { data: LeadData; readAt: Date | null; reload: () => void; fresh: () => Promise<LeadHead | null> } {
  const [data, setData] = useState<LeadData>(LOADING);
  const [readAt, setReadAt] = useState<Date | null>(null);
  const [n, setN] = useState(0);
  const { userId, role } = who;
  useEffect(() => {
    const ctl = new AbortController();
    const set = (patch: Partial<LeadData>) => !ctl.signal.aborted && setData((d) => ({ ...d, ...patch }));
    setData(LOADING);
    void read(api<LeadHead>("GET", `/api/projects/${jobId}`, undefined, ctl.signal)).then((head) => {
      set({ head });
      if (typeof head !== "string" && !ctl.signal.aborted) setReadAt(new Date());
      // The property's roof history: its own read, so a refusal or a failure there never touches the rest of the page.
      if (typeof head !== "string" && head.property_id) {
        void api<{ history: Entry[] }>("GET", `/api/properties/${head.property_id}`, undefined, ctl.signal)
          .then((p) => set({ history: Array.isArray(p?.history) ? p.history : "unavailable" }))
          .catch((e) => set({ history: e instanceof ApiError && e.status === 403 ? "denied" : "unavailable" }));
      }
    });
    void api<OverviewStep>("GET", `/api/projects/${jobId}/overview`, undefined, ctl.signal).then((o) => set({ step: stepOf(o) })).catch(() => set({ step: null }));
    void api<{ areas: Array<{ area: string; level: string }> }>("GET", "/api/me/access", undefined, ctl.signal)
      .then((a) => set({ levels: Object.fromEntries(a.areas.map((x) => [x.area, x.level])) }))
      .catch(() => set({ levels: null }));
    if (role === "general_contractor") {
      void api<{ current: { generalContractor: { userId: string } } | null }>("GET", `/api/projects/${jobId}/gc-assignment`, undefined, ctl.signal)
        .then((a) => set({ assignedToMe: a.current?.generalContractor.userId === userId }))
        .catch(() => set({ assignedToMe: false }));
    }
    return () => ctl.abort();
  }, [jobId, userId, role, n]);
  /** The latest, read without clearing the page: the job and its step. null when the job cannot be read now. Used after a write and by a sheet's Reload. */
  const fresh = useCallback(async (): Promise<LeadHead | null> => {
    const [head, o] = await Promise.all([read(api<LeadHead>("GET", `/api/projects/${jobId}`)), api<OverviewStep>("GET", `/api/projects/${jobId}/overview`).catch(() => undefined)]);
    if (typeof head === "string") return null;
    setData((d) => ({ ...d, head, ...(o === undefined ? {} : { step: stepOf(o) }) }));
    setReadAt(new Date());
    return head;
  }, [jobId]);
  return { data, readAt, reload: useCallback(() => setN((x) => x + 1), []), fresh };
}
