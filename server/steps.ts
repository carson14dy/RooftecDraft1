import type pg from "pg";

import { deriveStep, type QuoteState, type StageState, type Step } from "@rooftec/domain/server";

/** The step of each job (A17), worked out from its stages, quote versions, closeout records and retirement. */
export async function stepsOf(c: pg.PoolClient, ids: string[]): Promise<Map<string, Step>> {
  const { rows } = await c.query<{ id: string; retired_reason: string | null; stages: Record<string, StageState>; quote_states: QuoteState[]; completions: string[] }>(
    `select p.id, case when p.status = 'retired' then p.retirement_reason::text end as retired_reason,
       (select coalesce(json_object_agg(s.stage_key, s.state), '{}') from project_stage_status s where s.project_id = p.id) as stages,
       (select coalesce(array_agg(distinct v.state::text), '{}') from estimate_version v where v.project_id = p.id) as quote_states,
       (select coalesce(array_agg(distinct r.kind), '{}') from completion_record r where r.project_id = p.id) as completions
     from project p where p.id = any($1::uuid[])`,
    [ids],
  );
  return new Map(rows.map((r) => [r.id, deriveStep({
    stages: r.stages, quoteStates: r.quote_states, physicalComplete: r.completions.includes("physical"), closed: r.completions.includes("closed"), retiredReason: r.retired_reason,
  })]));
}

/**
 * Logs the step a job is in when it differs from the last one logged (the "entered this period" count). Every write that can
 * change a job's step calls it in the same transaction: project create, stage move, retire and restore; quote draft, approve,
 * return, void, accept and decline; agreement execution; change-order accept; a version's issue on delivery; a completion
 * record and a callback create.
 */
export async function recordStep(c: pg.PoolClient, projectId: string): Promise<Step> {
  // The row lock makes two writes of one job log in order, and the later one sees the earlier one's entry.
  await c.query("select 1 from project where id = $1 for update", [projectId]);
  const step = (await stepsOf(c, [projectId])).get(projectId)!;
  await c.query(
    `insert into project_step_entered (company_id, project_id, step)
     select app_company_id(), $1, $2 where (select step from project_step_entered where project_id = $1 order by seq desc limit 1) is distinct from $2`,
    [projectId, step],
  );
  return step;
}

