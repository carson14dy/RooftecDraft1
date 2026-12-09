import { COSTS_INCOMPLETE, formatDollars } from "@rooftec/domain";
import type express from "express";

import { type Action, HttpError } from "./authorize";
import { type Handler, idParam } from "./http";

// A46: a Sales person's Commission section on the People page. A projection over commission_line (A15b), read inside the same tenant context:
// one row per job, with the lead type, the rate, the count of lines and the amount (the sum of this person's lines on that job). No payment
// amount, received amount, clearing day, cost or profit, and no sum over jobs or people. The amount is never below 0.00: a reversal or a negative
// closeout adjustment takes it down to nothing and no further (A15b: a line never charges the rep). The rate and lead type are those of the latest line
// that has a rate, so an adjustment line does not blank them. No rate is set here. The Owner, an Admin and that
// person read it; the Project manager, the General contractor and Crew are refused by the same fixed lock as A15b ("commission.read").

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/** 120000 is "12", 125000 is "12.5": a percent held to 4 decimals, written plainly (the same text as commission.ts). */
const pctText = (n: bigint): string => {
  const f = (n % 10000n).toString().padStart(4, "0").replace(/0+$/, "");
  return f ? `${n / 10000n}.${f}` : `${n / 10000n}`;
};

export function registerPeopleCommissionRoutes(api: express.Router, route: Route): void {
  // A target who is not Sales answers 404 (the Sales role is "estimator"); a caller who may not read answers 403 first.
  api.get("/members/:id/commission", route("commission.read", async (req, a, c) => {
    const id = idParam(req);
    if (id !== a.membershipId && a.role !== "owner_admin") throw new HttpError(403, "own_commission_only", "You see only your own commission.");
    const target = (await c.query<{ user_id: string }>("select user_id from membership where id = $1 and role = 'estimator'", [id])).rows[0];
    if (!target) throw new HttpError(404, "not_found", "Not found.");
    const { rows } = await c.query<{
      project_id: string; job_number: number; address_line: string | null; unit: string | null; city: string | null;
      lead_type: string; rate_pct: string | null; line_count: number; total: string | null; any_unknown: boolean; reason: string | null;
    }>(
      `select l.project_id, p.job_number, pr.address_line, pr.unit, pr.city,
              coalesce((array_agg(l.lead_type::text order by l.seq desc) filter (where l.rate_pct is not null))[1], (array_agg(l.lead_type::text order by l.seq desc))[1]) as lead_type,
              (array_agg(l.rate_pct order by l.seq desc) filter (where l.rate_pct is not null))[1]::text as rate_pct,
              count(*)::int as line_count,
              greatest(sum(l.amount_cents), 0)::text as total,
              bool_or(l.amount_cents is null) as any_unknown,
              (array_agg(l.unknown_reason) filter (where l.amount_cents is null))[1] as reason
         from commission_line l
         join project p on p.company_id = l.company_id and p.id = l.project_id
         join property pr on pr.company_id = p.company_id and pr.id = p.property_id
        where l.person_id = $1
        group by l.project_id, p.job_number, pr.address_line, pr.unit, pr.city
        order by p.job_number`,
      [target.user_id],
    );
    return {
      body: {
        commission: rows.map((r) => {
          const reason = r.reason ?? COSTS_INCOMPLETE;
          return {
            job: { id: r.project_id, jobNumber: r.job_number, addressLine: r.address_line, unit: r.unit, city: r.city },
            leadType: r.lead_type,
            rate: r.rate_pct === null ? null : pctText(BigInt(r.rate_pct)),
            lineCount: r.line_count,
            amount: r.any_unknown ? { known: false as const, reason, text: `unknown: ${reason}` } : { known: true as const, dollars: formatDollars(BigInt(r.total ?? "0")) },
          };
        }),
      },
    };
  }));
}
