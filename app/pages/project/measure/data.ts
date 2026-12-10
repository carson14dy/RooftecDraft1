// The Measure page's data (A30 T3), as A28's Overview does it (../overview/data.ts): one page load reads the job's head (GET /api/projects/:id), the
// job's inspection (GET /api/projects/:id/inspection: the measure view, the checklist, the takeoff and what the person may do, in one call), the frame's
// step (GET /api/projects/:id/overview, step only) and what the role may open (GET /api/me/access). On the client, so the loading and unavailable
// states can be reached. `fresh()` reads the inspection again without clearing the screen: a sheet that met a 409 takes the latest from it.
import { useCallback, useEffect, useRef, useState } from "react";

import { api, ApiError } from "../../../lib/api";
import type { InspectionBody, MeasureData, MeasureStep } from "./bag";
import type { JobHead, Load } from "../overview/data";

export type { JobHead, Load, MeasureData };

export const LOADING: MeasureData = { head: "loading", inspection: "loading", step: null, levels: null };

async function read<T>(call: Promise<T>): Promise<Load<T>> {
  try {
    const body = await call;
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : e instanceof ApiError && e.status === 404 ? "missing" : "unavailable";
  }
}

interface OverviewStep {
  canOpenPhotos?: boolean;
  step?: { id: string; label: string; accountable?: { name: string } | null; due?: { text: string; on: string | null } | null };
}

const stepOf = (o: OverviewStep | null | undefined): MeasureStep | null =>
  o?.step ? { id: o.step.id, label: o.step.label, accountable: o.step.accountable?.name ?? null, next: o.step.due?.text ?? null, due: o.step.due?.on ?? null } : null;

export function useMeasureData(jobId: string): { data: MeasureData; readAt: Date | null; reload: () => void; fresh: () => Promise<InspectionBody | null> } {
  const [data, setData] = useState<MeasureData>(LOADING);
  const [readAt, setReadAt] = useState<Date | null>(null);
  const [n, setN] = useState(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const ctl = new AbortController();
    const set = (patch: Partial<MeasureData>) => !ctl.signal.aborted && setData((d) => ({ ...d, ...patch }));
    setData(LOADING);
    void read(api<JobHead>("GET", `/api/projects/${jobId}`, undefined, ctl.signal)).then((head) => set({ head }));
    void read(api<InspectionBody>("GET", `/api/projects/${jobId}/inspection`, undefined, ctl.signal)).then((inspection) => {
      set({ inspection });
      if (typeof inspection !== "string") !ctl.signal.aborted && setReadAt(new Date());
    });
    void api<OverviewStep>("GET", `/api/projects/${jobId}/overview`, undefined, ctl.signal).then((o) => set({ step: stepOf(o), canListPhotos: o?.canOpenPhotos === true })).catch(() => set({ step: null, canListPhotos: false }));
    void api<{ areas: Array<{ area: string; level: string }> }>("GET", "/api/me/access", undefined, ctl.signal)
      .then((a) => set({ levels: Object.fromEntries(a.areas.map((x) => [x.area, x.level])) }))
      .catch(() => set({ levels: null }));
    return () => {
      alive.current = false;
      ctl.abort();
    };
  }, [jobId, n]);
  const fresh = useCallback(async (): Promise<InspectionBody | null> => {
    try {
      const body = await api<InspectionBody>("GET", `/api/projects/${jobId}/inspection`);
      if (body === null || typeof body !== "object") return null;
      if (alive.current) {
        setData((d) => ({ ...d, inspection: body }));
        setReadAt(new Date());
      }
      return body;
    } catch {
      return null;
    }
  }, [jobId]);
  return { data, readAt, reload: useCallback(() => setN((x) => x + 1), []), fresh };
}
