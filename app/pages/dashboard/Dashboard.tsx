// The Dashboard page (A25a): the generated screen's Page and PageAfter (app/ui/generated/Artboard-brj7.tsx) drawn from the page bag
// (./bag.ts) on the data of ./cards.ts. The shell's own values come from the office layout's bag (app/routes/_office.tsx, Outlet context).
import { useEffect, useMemo, useState } from "react";

import { Page, PageAfter } from "../../ui/generated/_pages/Artboard-brj7";
import type { Bag } from "../../ui/runtime";
import { dashBag } from "./bag";
import { useDashboardCards } from "./cards";

export function Dashboard({ office, userId, companyId, timeZone }: { office: Bag; userId: string; companyId: string; timeZone?: string }) {
  const cards = useDashboardCards({ userId, companyId });
  // The date line, periods, months and "Last worked" read the clock. The server and the first client render have none (null: those texts are
  // empty), so a minute rolling over between them cannot break hydration; the clock is set on mount, read again each minute, and the timer
  // ends when the page does.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  const v = useMemo(() => dashBag({ ...cards, now, timeZone, office }), [cards, now, timeZone, office]);
  return (
    <>
      {Page(v)}
      {PageAfter(v)}
    </>
  );
}
