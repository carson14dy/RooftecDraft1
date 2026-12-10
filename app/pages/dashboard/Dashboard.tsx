// The Dashboard page (A25a): the generated screen's Page and PageAfter (app/ui/generated/Artboard-brj7.tsx) drawn from the page bag
// (./bag.ts) on the data of ./cards.ts. The shell's own values come from the office layout's bag (app/routes/_office.tsx, Outlet context).
import { useEffect, useMemo, useState } from "react";

import { Page, PageAfter } from "../../ui/generated/_pages/Artboard-brj7";
import type { Bag } from "../../ui/runtime";
import { dashBag, weekDays } from "./bag";
import type { SchedView } from "./schedule";
import { useDashboardCards } from "./cards";

export function Dashboard({ office, userId, companyId, timeZone }: { office: Bag; userId: string; companyId: string; timeZone?: string }) {
  // The date line, periods, months and "Last worked" read the clock. The server and the first client render have none (null: those texts are
  // empty), so a minute rolling over between them cannot break hydration; the clock is set on mount, read again each minute, and the timer
  // ends when the page does.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  // The schedule reads the week holding today, so it waits for the clock. The day or week view and the day picked live here; the bag stays pure.
  const week = useMemo(() => (now ? weekDays(now, timeZone) : null), [now, timeZone]);
  const from = week?.[0], to = week?.[6];
  const cards = useDashboardCards({ userId, companyId }, useMemo(() => (from && to ? { from, to } : null), [from, to]));
  const [view, setView] = useState<SchedView>("day");
  const [selDay, setSelDay] = useState<string | null>(null);
  const onDay = (iso: string, index: number) => {
    setSelDay(iso);
    if (view === "week") setTimeout(() => document.getElementById(`sv-day-${index}`)?.scrollIntoView({ block: "nearest" }), 0);
  };
  const v = useMemo(() => dashBag({ ...cards, now, timeZone, office, view, selDay, onView: setView, onDay }), [cards, now, timeZone, office, view, selDay]);
  return (
    <>
      {Page(v)}
      {PageAfter(v)}
    </>
  );
}
