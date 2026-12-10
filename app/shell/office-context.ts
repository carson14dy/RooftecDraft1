import { useOutletContext } from "react-router";

import type { Bag } from "../ui/runtime";
import type { LeadOpeners } from "./lead-sheets/LeadSheets";
import type { PopupManager } from "./popups/manager";

/** What the office layout (app/routes/_office.tsx) hands every office page through `<Outlet context>`: the frame bag, the one popup manager and the openers of the New lead and Log a call sheets (app/shell/lead-sheets/). */
export type OfficeContext = { bag: Bag; m: PopupManager } & LeadOpeners;

/** Returns the office context, or says plainly that the page is outside the office layout. */
export function requireOffice(ctx: OfficeContext | null | undefined): OfficeContext {
  if (!ctx || !ctx.m || !ctx.bag) throw new Error("useOffice() was used outside the office layout (app/routes/_office.tsx).");
  return ctx;
}

/** Office pages read the frame bag and the popup manager here; there is no second popup manager. */
export function useOffice(): OfficeContext {
  return requireOffice(useOutletContext<OfficeContext | undefined>());
}
