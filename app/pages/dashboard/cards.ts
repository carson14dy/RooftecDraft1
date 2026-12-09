// The Dashboard's data (A25a): the three cards read GET /api/home/pipeline, /projects and /leads once per page load for the signed-in person,
// on the client as the notices do (app/shell/notices.ts), so the loading and unavailable states can be reached. No timer reads them.
// A 403 is the card's denied state (the person may not have it); any other failure is "unavailable", which is not the same as none.
import { useEffect, useState } from "react";

import { api, ApiError } from "../../lib/api";
import type { LeadsBody, PipelineBody, ProjectsBody } from "../../../server/dashboard-cards";
import type { CardData } from "./bag";

export interface DashboardCards {
  pipeline: CardData<PipelineBody>;
  projects: CardData<ProjectsBody>;
  leads: CardData<LeadsBody>;
}

export const LOADING_CARDS: DashboardCards = { pipeline: "loading", projects: "loading", leads: "loading" };

/** One card's data from its call: the answer, "denied" for a 403, "unavailable" for anything else. */
export async function cardFrom<T>(call: Promise<T>): Promise<CardData<T>> {
  try {
    const body = await call;
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : "unavailable";
  }
}

export function useDashboardCards(who: { userId: string; companyId: string }): DashboardCards {
  const [cards, setCards] = useState<DashboardCards>(LOADING_CARDS);
  const { userId, companyId } = who;
  useEffect(() => {
    const ctl = new AbortController();
    const set = (patch: Partial<DashboardCards>) => !ctl.signal.aborted && setCards((c) => ({ ...c, ...patch }));
    setCards(LOADING_CARDS);
    void cardFrom(api<PipelineBody>("GET", "/api/home/pipeline", undefined, ctl.signal)).then((pipeline) => set({ pipeline }));
    void cardFrom(api<ProjectsBody>("GET", "/api/home/projects", undefined, ctl.signal)).then((projects) => set({ projects }));
    void cardFrom(api<LeadsBody>("GET", "/api/home/leads", undefined, ctl.signal)).then((leads) => set({ leads }));
    return () => ctl.abort();
  }, [userId, companyId]);
  return cards;
}
