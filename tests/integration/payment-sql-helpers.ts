import type pg from "pg";
import { expect } from "vitest";

import { withTenant } from "../../server/db";
import { execute, readyToExecute, setS49, sha256 } from "./agreement-helpers";
import { createWorld, type Member, type World } from "./helpers";
import { ODD_PRICES, addPrices, key, syntheticFull } from "./quote-helpers";

// T14 SQL test helpers (payments): the world, an executed agreement, and raw schedule inserts that go through the
// guards as a request session. Every value is synthetic.

/** Runs fn as a member of their company, through the request pool (role rooftec_app, row-level security applies). */
export const asMember = <T>(w: World, m: Member, fn: (c: pg.PoolClient) => Promise<T>) =>
  withTenant(w.requests, { companyId: m === w.ownerB ? w.companyB : w.companyA, userId: m.userId }, fn);

/** A world with the T14 synthetic settings, a price book and the S49 block. */
export async function paymentsWorld(tag: string): Promise<World> {
  const w = await createWorld({ engineSettings: syntheticFull(tag) });
  await addPrices(w, w.ownerA, ODD_PRICES);
  await setS49(w);
  return w;
}

export interface ExecutedAgreement {
  agreementId: string;
  projectId: string;
  versionId: string;
  totalCents: bigint;
  ownerProjectContactId: string;
  timeZone: string;
  revision: number;
}

/** A project taken through to an executed agreement (a fresh one each call). */
export async function executedAgreement(w: World): Promise<ExecutedAgreement> {
  const r = await readyToExecute(w);
  const ran = await execute(w, r.agreement, r.owner);
  expect(ran.status, JSON.stringify(ran.body)).toBe(200);
  expect(ran.body.agreement.state).toBe("executed");
  const { rows } = await w.pool.query<{ total_cents: string; time_zone: string }>(
    "select v.total_cents::text, a.time_zone from estimate_version v join agreement a on a.company_id = v.company_id and a.version_id = v.id where v.id = $1",
    [r.versionId],
  );
  return {
    agreementId: r.agreement.id,
    projectId: r.projectId,
    versionId: r.versionId,
    totalCents: BigInt(rows[0]!.total_cents),
    ownerProjectContactId: r.owner.projectContactId,
    timeZone: rows[0]!.time_zone,
    revision: ran.body.agreement.revision,
  };
}

/** Three amounts that add up to the total: 30%, 30% (whole cents, rounded down) and the rest. */
export function splitThree(total: bigint): { deposit: bigint; progress: bigint; final: bigint } {
  const deposit = (total * 3n) / 10n;
  const progress = (total * 3n) / 10n;
  return { deposit, progress, final: total - deposit - progress };
}

export const RULE_UNSET = { rule: "unset" };
export const RULE_CAP_OFF = { cap: "off" };
export const RULE_CAP_ON = { cap: "on", percent: "100000", maxCents: "100000" };

const capCheckOf = (rule: object): string => {
  const r = rule as Record<string, unknown>;
  if (r.rule === "unset") return "not_checked_mny7_unset";
  return r.cap === "off" ? "no_cap" : "passed";
};

/**
 * One payment_schedule row and its installments, in the caller's transaction (no commit). Project, version and contract
 * come from the agreement and its version in SQL unless overridden. Returns the schedule's id.
 */
export async function rawSchedule(
  c: pg.PoolClient,
  s: {
    agreementId: string;
    amounts: { deposit: bigint; progress: bigint; final: bigint };
    depositRule?: object;
    capCheck?: string;
    scheduleNumber?: number;
    supersedesId?: string | null;
    contractCents?: bigint;
    projectId?: string;
    versionId?: string;
    lienWaiver?: { progress?: string; final?: string };
    skipKinds?: string[];
  },
): Promise<string> {
  const rule = s.depositRule ?? RULE_UNSET;
  const k = key("sched");
  const { rows } = await c.query<{ id: string }>(
    `insert into payment_schedule (company_id, project_id, agreement_id, version_id, schedule_number, supersedes_id, contract_cents,
                                   deposit_rule, cap_check, settings_version, idempotency_key, request_sha256, created_by, created_xact)
     select a.company_id, coalesce($2::uuid, a.project_id), a.id, coalesce($3::uuid, a.version_id), $4::int, $5::uuid,
            coalesce($6::bigint, v.total_cents), $7::jsonb, $8, 'synthetic-t14', $9, $10, app_user_id(), 0
       from agreement a join estimate_version v on v.company_id = a.company_id and v.id = a.version_id
      where a.id = $1
     returning id`,
    [
      s.agreementId, s.projectId ?? null, s.versionId ?? null, s.scheduleNumber ?? 1, s.supersedesId ?? null,
      s.contractCents === undefined ? null : s.contractCents.toString(), JSON.stringify(rule), s.capCheck ?? capCheckOf(rule), k, sha256(k),
    ],
  );
  const id = rows[0]!.id;
  const kinds: Array<[string, bigint, string, string]> = [
    ["deposit", s.amounts.deposit, "at signing", "none"],
    ["progress", s.amounts.progress, "at material delivery", s.lienWaiver?.progress ?? "none"],
    ["final", s.amounts.final, "at completion", s.lienWaiver?.final ?? "none"],
  ];
  for (const [kind, amount, dueUpon, lien] of kinds) {
    if (s.skipKinds?.includes(kind)) continue;
    await c.query(
      `insert into installment (company_id, schedule_id, agreement_id, kind, amount_cents, due_upon, lien_waiver_point, created_by, created_xact)
       select company_id, id, agreement_id, $2::installment_kind, $3::bigint, $4, $5, app_user_id(), 0 from payment_schedule where id = $1`,
      [id, kind, amount.toString(), dueUpon, lien],
    );
  }
  return id;
}
