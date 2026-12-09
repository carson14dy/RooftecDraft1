// The Dashboard page (A25a): the generated screen's Page and PageAfter (app/ui/generated/Artboard-brj7.tsx) drawn from the page bag
// (./bag.ts) on the data of ./cards.ts. The shell's own values come from the office layout's bag (app/routes/_office.tsx, Outlet context).
import { useMemo, useState } from "react";

import { Page, PageAfter } from "../../ui/generated/Artboard-brj7";
import type { Bag } from "../../ui/runtime";
import { dashBag } from "./bag";
import { useDashboardCards } from "./cards";

export function Dashboard({ office, userId, companyId }: { office: Bag; userId: string; companyId: string }) {
  const cards = useDashboardCards({ userId, companyId });
  const [now] = useState(() => new Date());
  const v = useMemo(() => dashBag({ ...cards, now, office }), [cards, now, office]);
  return (
    <>
      {Page(v)}
      {PageAfter(v)}
    </>
  );
}
