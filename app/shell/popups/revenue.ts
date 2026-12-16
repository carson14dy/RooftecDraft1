// Show revenue totals in Settings (P-08) and its confirm sheet (P-118), drawn from the real switches (A16a). The server holds each
// role's switch and leaves a company total out of every answer while it is off (server/visibility.ts); the Owner or an Admin
// turns it on here, after the design's sheet asks, and off with no question. The design's own sample logic for the same rows
// stays in the sample build only.
import { ROLE_LABEL } from "../../lib/people";
import type { RevenueSwitch, Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";
import type { PeopleActions } from "../people";
import type { PopupManager } from "./manager";

/** The sheet's own state, kept by the office layout between renders. */
export interface RevenueState {
  role: RevenueSwitch["role"] | null;
  busy: boolean;
}
export const NO_REVENUE: RevenueState = { role: null, busy: false };

/** The sheet's title: the design's words for each role. */
const TO: Readonly<Record<RevenueSwitch["role"], string>> = {
  owner_admin: "the Owner",
  project_manager: "the Project manager",
  estimator: "Sales",
  general_contractor: "the General contractor",
};

export function revenueValues(
  m: PopupManager,
  i: { viewer: Viewer; state: RevenueState; onState: (patch: Partial<RevenueState>) => void; act: PeopleActions },
): Bag {
  // The Owner's own totals are always on (Carson, 2026-12-16), so his row has no switch to show.
  const rows = (i.viewer.revenueSwitches ?? []).filter((r) => r.role !== "owner_admin");
  const open = m.state.open === "P-118";
  const role = i.state.role;
  const fail = (r: { ok: boolean; message?: string }) => {
    i.onState({ busy: false });
    if (!r.ok && r.message) m.toast.show(r.message);
  };
  return {
    shRevRows: rows.map((r) => ({
      id: "sv-rev-" + r.role,
      role: ROLE_LABEL[r.role],
      who: r.who || "Not assigned",
      on: r.on ? "true" : "false",
      toggle: (e?: { currentTarget: EventTarget | null }) => {
        if (i.state.busy) return;
        if (r.on) {
          i.onState({ busy: true });
          void i.act.setRevenue(r.role, false).then(fail);
          return;
        }
        i.onState({ role: r.role });
        m.open("P-118", (e?.currentTarget as Element | null | undefined) ?? null);
      },
    })),
    shRevOpen: open && role !== null,
    shRevTitle: role ? "Show revenue totals to " + TO[role] + "?" : "",
    shRevBusy: i.state.busy,
    shRevOn: () => {
      if (!role || i.state.busy) return;
      i.onState({ busy: true });
      void i.act.setRevenue(role, true).then((r) => {
        fail(r);
        if (r.ok) m.close(true);
      });
    },
  };
}
