// Part G on every board of the draft (Carson, 2026-11-29, decision register part G; adversarial check M2): "Opportunity
// Leads hold only storm opportunities", and an Interested door stays a door status. The pinned files keep their rule
// (an Interested door is an Opportunity Lead: Pipeline.logic.ts pgOpp, the shared door toast in _shell.logic.ts); the
// draft overrides it here, in the draft layer only, for every board but Maps (whose own subclass does the same in
// draft/live-maps.ts). The Pipeline's other Opportunity Leads rows (the 6.4a website form, booking and referral rows)
// are left as pinned: turning them into full Leads is the server step's (an open item).
import type { LogicClass } from "../app/ui/dc";

/** The pinned door toast's last words for an Interested door, which part G drops. */
export const DOOR_TOAST_TAIL = / recorded\. Added to Opportunity Leads\.$/;

/** Whether a row of the pinned pgOpp comes from a canvass door (an Interested door), not from a call, form or referral. */
const doorRow = (r: { lead?: unknown } | null | undefined): boolean => Boolean(r && typeof r.lead === "string" && /^Canvass door\b/.test(r.lead));

type Ctor = new (...args: any[]) => any;

/** The board's logic with part G's draft overrides: the door toast always, pgOpp where the board has one. */
export function partGClass(Base: LogicClass): LogicClass {
  const B = Base as unknown as Ctor;
  const hasOpp = typeof (B.prototype as { pgOpp?: unknown }).pgOpp === "function";
  class PartG extends B {
    /** An Interested door is recorded as a door status, never "Added to Opportunity Leads." */
    shToast(msg: unknown, ...rest: unknown[]) {
      return super.shToast(typeof msg === "string" ? msg.replace(DOOR_TOAST_TAIL, " recorded.") : msg, ...rest);
    }
  }
  if (hasOpp) {
    Object.defineProperty(PartG.prototype, "pgOpp", {
      configurable: true,
      writable: true,
      /** The pinned Opportunity Leads without the Interested doors (they stay door statuses). */
      value: function pgOpp(this: { constructor: Ctor }, ...args: unknown[]) {
        const rows = (B.prototype as { pgOpp: (...a: unknown[]) => unknown }).pgOpp.apply(this, args);
        return Array.isArray(rows) ? rows.filter((r) => !doorRow(r)) : rows;
      },
    });
  }
  return PartG as unknown as LogicClass;
}
