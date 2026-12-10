import type express from "express";

import { can } from "../authorize";
import type { Route } from "./common";

/**
 * The Tools badges (A23): the counts the shell shows beside Calendar and Website.
 *
 *   GET /api/tools/badges     activity.read (every Tools reader; Crew is refused): { bookings, siteRequests }
 *
 * Each count is for the holders of the right that acts on it, and 0 for everyone else (a count is a hint to act):
 * bookings are the pending booking requests, for those who may decide them (booking.decide and calendar.write, as the decide routes hold it);
 * siteRequests are the open website_form inquiries (not filed, not dismissed), for lead.create holders.
 */
export function registerBadgeRoutes(api: express.Router, route: Route): void {
  api.get("/tools/badges", route("activity.read", async (_req, a, c) => {
    const bookings = can(a, "booking.decide") && can(a, "calendar.write")
      ? Number((await c.query<{ n: string }>("select count(*) as n from booking_request where state = 'pending'")).rows[0]!.n)
      : 0;
    const siteRequests = can(a, "lead.create")
      ? Number((await c.query<{ n: string }>("select count(*) as n from inquiry where source_kind = 'website_form' and filed_project_id is null and dismissed_at is null")).rows[0]!.n)
      : 0;
    return { body: { bookings, siteRequests } };
  }));
}
