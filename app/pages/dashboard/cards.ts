// The Dashboard's data (A25a): the three cards read GET /api/home/pipeline, /projects and /leads once per page load for the signed-in person,
// on the client as the notices do (app/shell/notices.ts), so the loading and unavailable states can be reached. No timer reads them.
// A 403 is the card's denied state (the person may not have it); any other failure is "unavailable", which is not the same as none.
import { useEffect, useState } from "react";

import { api, ApiError } from "../../lib/api";
import type { LeadsBody, PipelineBody, ProductivityBody, ProjectsBody } from "../../../server/dashboard-cards";
import type { ApprovalsBody } from "../../../server/approvals";
import type { PaperworkBody } from "../../../server/paperwork-dates";
import type { CalendarFeedBody } from "../../../server/tools/calendar";
import type { CardData } from "./bag";

export interface DashboardCards {
  pipeline: CardData<PipelineBody>;
  projects: CardData<ProjectsBody>;
  leads: CardData<LeadsBody>;
  /** A25b: the Calendar feed for the week, and this month's counts. */
  schedule: CardData<CalendarFeedBody>;
  productivity: CardData<ProductivityBody>;
  /** A26: what waits on the person, and the legal and money dates still running. */
  approvals: CardData<ApprovalsBody>;
  paperwork: CardData<PaperworkBody>;
}

export const LOADING_CARDS: DashboardCards = { pipeline: "loading", projects: "loading", leads: "loading", schedule: "loading", productivity: "loading", approvals: "loading", paperwork: "loading" };

/** One card's data from its call: the answer, "denied" for a 403, "unavailable" for anything else. */
export async function cardFrom<T>(call: Promise<T>): Promise<CardData<T>> {
  try {
    const body = await call;
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : "unavailable";
  }
}

/** `week` is the first and last day (YYYY-MM-DD) of the week to read, known only once the page has a clock; null until then (the schedule stays loading). */
export function useDashboardCards(who: { userId: string; companyId: string }, week: { from: string; to: string } | null = null): DashboardCards {
  const [cards, setCards] = useState<DashboardCards>(LOADING_CARDS);
  const { userId, companyId } = who;
  useEffect(() => {
    const ctl = new AbortController();
    const set = (patch: Partial<DashboardCards>) => !ctl.signal.aborted && setCards((c) => ({ ...c, ...patch }));
    setCards(LOADING_CARDS);
    void cardFrom(api<PipelineBody>("GET", "/api/home/pipeline", undefined, ctl.signal)).then((pipeline) => set({ pipeline }));
    void cardFrom(api<ProjectsBody>("GET", "/api/home/projects", undefined, ctl.signal)).then((projects) => set({ projects }));
    void cardFrom(api<LeadsBody>("GET", "/api/home/leads", undefined, ctl.signal)).then((leads) => set({ leads }));
    void cardFrom(api<ProductivityBody>("GET", "/api/home/productivity", undefined, ctl.signal)).then((productivity) => set({ productivity }));
    void cardFrom(api<ApprovalsBody>("GET", "/api/home/approvals", undefined, ctl.signal)).then((approvals) => set({ approvals }));
    void cardFrom(api<PaperworkBody>("GET", "/api/home/paperwork", undefined, ctl.signal)).then((paperwork) => set({ paperwork }));
    return () => ctl.abort();
  }, [userId, companyId]);
  // The week is read again when its first day changes (a new week), and never on a timer.
  const from = week?.from, to = week?.to;
  useEffect(() => {
    if (!from || !to) return;
    const ctl = new AbortController();
    setCards((c) => ({ ...c, schedule: "loading" }));
    void cardFrom(api<CalendarFeedBody>("GET", `/api/tools/calendar?from=${from}&to=${to}`, undefined, ctl.signal)).then((schedule) => !ctl.signal.aborted && setCards((c) => ({ ...c, schedule })));
    return () => ctl.abort();
  }, [userId, companyId, from, to]);
  return cards;
}
