import { randomBytes } from "node:crypto";

import type pg from "pg";

import { sha256 } from "./agreement-helpers";
import { paymentsWorld } from "./payment-sql-helpers";
import type { World } from "./helpers";
import { key } from "./quote-helpers";

// T15 SQL test helpers (change orders). Each takes a client inside the caller's withTenant transaction, acting as an
// Owner/Admin, and goes through the guards. Every value is synthetic. Other T15 test files import these names.

/** The world with the synthetic settings, a price book and the S49 block (the T14 payments world; argument: a tag). */
export const t15World = paymentsWorld;

export type ChangeKind = "scope" | "price" | "hidden_condition" | "credit";

const SYNTHETIC_CHANGE_PDF = Buffer.from("%PDF-1.4\n% synthetic change order\n", "latin1");

/** One change line, as the change_order row stores it: text and a whole number of cents. */
export interface ChangeLine {
  text: string;
  cents: bigint;
}

/**
 * A change version of an accepted root (a draft, final-entered) and its change_order row, written in this transaction:
 * copies the root's frozen columns, takes the option head's number plus one, supersedes the head, amends the root.
 * holdDays overrides the copied price-hold days (null: unset, as CLK-10 is in production).
 */
export async function rawChangeVersion(
  c: pg.PoolClient,
  r: {
    rootVersionId: string;
    totalCents: bigint;
    kind?: ChangeKind;
    reason?: string;
    midInstall?: boolean;
    lines?: ChangeLine[];
    holdDays?: number | null;
    /** Leaves the change_order row out (the caller writes it, or tests the commit without it). */
    skipChangeOrder?: boolean;
    /** Raw overrides for refusal tests: the amended version (null: none), another option's head, an explicit supersedes_id and number. */
    amendsId?: string | null;
    optionId?: string;
    supersedesId?: string | null;
    number?: number;
  },
): Promise<{ versionId: string; changeOrderId: string }> {
  const k = key("chg");
  const hold = "case when $11::boolean then $6::int else r.hold_days end";
  const params: unknown[] = [r.rootVersionId, r.totalCents.toString(), k, sha256(k), r.amendsId === undefined ? r.rootVersionId : r.amendsId, r.holdDays === undefined ? null : r.holdDays];
  params.push(r.optionId ?? null, r.supersedesId === undefined ? null : r.supersedesId, r.supersedesId !== undefined, r.number ?? null, r.holdDays !== undefined);
  const head = "(select h.id from estimate_version h where h.company_id = r.company_id and h.option_id = coalesce($7::uuid, r.option_id) order by h.number desc limit 1)";
  const { rows } = await c.query<{ id: string }>(
    `insert into estimate_version (company_id, project_id, property_id, option_id, number, supersedes_id, amends_id, idempotency_key, request_sha256,
        pricing_mode, price_basis, base_cents, extras_cents, total_cents, total_unknown_reason, overhead_pct, overhead_override_reason,
        overhead_max_pct, margin_pct, floor_check, constants_version, recipe_id, recipe_version, priced_at, hold_days,
        snapshot_json, snapshot_sha256, customer_json, view_estimate, view_internal, warnings)
     select r.company_id, r.project_id, r.property_id, coalesce($7::uuid, r.option_id),
            coalesce($10::int, (select coalesce(max(h.number), 0) + 1 from estimate_version h where h.company_id = r.company_id and h.option_id = coalesce($7::uuid, r.option_id))),
            case when $9::boolean then $8::uuid else ${head} end,
            $5::uuid, $3, $4,
            'final-entered', null, $2::bigint, 0, $2::bigint, null, r.overhead_pct, r.overhead_override_reason,
            r.overhead_max_pct, r.margin_pct, r.floor_check, r.constants_version, r.recipe_id, r.recipe_version, r.priced_at, ${hold},
            r.snapshot_json, r.snapshot_sha256, r.customer_json, r.view_estimate, r.view_internal, r.warnings
       from estimate_version r where r.id = $1
     returning id`,
    params,
  );
  const versionId = rows[0]!.id;
  let changeOrderId = "";
  if (!r.skipChangeOrder) changeOrderId = await rawChangeOrder(c, versionId, r);
  return { versionId, changeOrderId };
}

/** The change_order row of a change version, with the base, old total and new total the database will check. */
export async function rawChangeOrder(
  c: pg.PoolClient,
  versionId: string,
  r: { kind?: ChangeKind; reason?: string; midInstall?: boolean; lines?: ChangeLine[] },
  over: { baseVersionId?: string; oldTotalCents?: bigint } = {},
): Promise<string> {
  const lines = (r.lines ?? []).map((l) => ({ text: l.text, cents: l.cents.toString() }));
  const { rows } = await c.query<{ id: string }>(
    `insert into change_order (company_id, project_id, option_id, version_id, root_version_id, base_version_id, kind, reason, mid_install,
                               old_total_cents, new_total_cents, change_cents, change_lines)
     select v.company_id, v.project_id, v.option_id, v.id, v.amends_id, coalesce($6::uuid, b.id), $2, $3, $4,
            coalesce($7::bigint, b.total_cents), v.total_cents, v.total_cents - coalesce($7::bigint, b.total_cents), $5::jsonb
       from estimate_version v
       join agreement a on a.company_id = v.company_id and a.version_id = v.amends_id and a.state = 'executed'
       join estimate_version b on b.company_id = a.company_id and b.id = agreement_contract_version(a.company_id, a.id)
      where v.id = $1
     returning id`,
    [
      versionId, r.kind ?? "price", r.reason ?? "synthetic reason for the change", r.midInstall ?? false, JSON.stringify(lines),
      over.baseVersionId ?? null, over.oldTotalCents === undefined ? null : over.oldTotalCents.toString(),
    ],
  );
  return rows[0]!.id;
}

/** The change-order document of a version, rendered in this transaction (kind and JSON overridable for refusal tests). */
export async function rawChangeDocument(
  c: pg.PoolClient,
  versionId: string,
  over: { kind?: string; documentJson?: string } = {},
): Promise<string> {
  const json = over.documentJson ?? '{"number":null,"schema":"rooftec.change-order/1"}';
  const { rows } = await c.query<{ sha256: string }>(
    `insert into estimate_document (company_id, version_id, kind, document_json, document_json_sha256, pdf, byte_size, sha256)
     values (app_company_id(), $1, $2, $3, encode(sha256(convert_to($3, 'UTF8')), 'hex'), $4::bytea, octet_length($4::bytea), encode(sha256($4::bytea), 'hex'))
     returning sha256`,
    [versionId, over.kind ?? "change_order", json, SYNTHETIC_CHANGE_PDF],
  );
  return rows[0]!.sha256;
}

/** Renders the change-order document and moves the version to approved, with valid_until the local day plus its hold days (null when unset). */
export async function rawApproveChange(c: pg.PoolClient, versionId: string): Promise<string> {
  const documentSha256 = await rawChangeDocument(c, versionId);
  await c.query(
    `update estimate_version set state = 'approved', approved_snapshot_sha256 = snapshot_sha256, document_sha256 = $2,
            valid_until = case when hold_days is null then null
                               else (select (now() at time zone co.time_zone)::date from company co where co.id = app_company_id()) + hold_days end
      where id = $1`,
    [versionId, documentSha256],
  );
  return documentSha256;
}

/** A returned signed change order (a synthetic PDF) for an approved version; returns the file's id. */
export async function rawChangeReturnFile(c: pg.PoolClient, versionId: string, bytes: Buffer = Buffer.from(`%PDF-1.4\n% synthetic signed change ${randomBytes(6).toString("hex")}\n`, "latin1")): Promise<string> {
  const k = key("chgfile");
  const { rows } = await c.query<{ id: string }>(
    `insert into change_order_return_file (company_id, version_id, method, media_type, bytes, byte_size, sha256, document_sha256, idempotency_key, request_sha256)
     select app_company_id(), v.id, 'paper_in_person', 'application/pdf', $2::bytea, octet_length($2::bytea), encode(sha256($2::bytea), 'hex'), v.document_sha256, $3, $4
       from estimate_version v where v.id = $1
     returning id`,
    [versionId, bytes, k, sha256(k)],
  );
  return rows[0]!.id;
}

/** The acceptance evidence of a change: manual quote_acceptance naming the version, its document and the returned file. */
export async function rawChangeEvidence(
  c: pg.PoolClient,
  versionId: string,
  returnFileId: string,
  over: { capabilityMode?: "manual" | "simulated" | "live"; documentSha256?: string; omitReturnFile?: boolean } = {},
): Promise<string> {
  const v = (await c.query<{ document_sha256: string }>("select document_sha256 from estimate_version where id = $1", [versionId])).rows[0]!;
  const detail: Record<string, string> = { documentSha256: over.documentSha256 ?? v.document_sha256 };
  if (!over.omitReturnFile) detail.returnFileId = returnFileId;
  const { rows } = await c.query<{ id: string }>(
    "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id, detail) values (app_company_id(), 'quote_acceptance', $3, 'estimate_version', $1, $2) returning id",
    [versionId, JSON.stringify(detail), over.capabilityMode ?? "manual"],
  );
  return rows[0]!.id;
}

/** The move of a change version to accepted, naming the evidence, with a fresh acceptance key. */
export async function rawAcceptChange(c: pg.PoolClient, versionId: string, evidenceId: string): Promise<void> {
  await c.query("update estimate_version set state = 'accepted', accepted_evidence_id = $2, acceptance_key = $3 where id = $1", [versionId, evidenceId, key("chgacc")]);
}

/** The returned file, the manual evidence and the acceptance of an approved change version in one call; returns the evidence id. */
export async function acceptChange(c: pg.PoolClient, versionId: string): Promise<string> {
  const fileId = await rawChangeReturnFile(c, versionId);
  const evidenceId = await rawChangeEvidence(c, versionId, fileId);
  await rawAcceptChange(c, versionId, evidenceId);
  return evidenceId;
}

/** An md5 of the rows' jsonb text in id order, for immutability proofs: the query must select an id column. */
export async function md5Rows(c: pg.PoolClient, sql: string, params: unknown[] = []): Promise<string> {
  const { rows } = await c.query<{ h: string }>(`select md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.id::text), '')) as h from (${sql}) t`, params);
  return rows[0]!.h;
}

/**
 * Removes the execution draft material order that the agreement execute route writes (T15 stage 3), with its lines, so a
 * raw-SQL test can write its own draft under the same one-per-agreement rule. Test database only: the triggers are set
 * aside for this one transaction (replica role, a test-only tool that tests/unit/no-trigger-bypass.test.ts allows in tests/).
 * Returns how many drafts were removed: exactly 1 for an agreement executed through the route.
 */
export async function dropExecutionDraft(w: World, agreementId: string): Promise<number> {
  const c = await w.pool.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query(
      "delete from material_order_line where order_id in (select id from material_order where agreement_id = $1 and source = 'execution_draft')",
      [agreementId],
    );
    const { rowCount } = await c.query("delete from material_order where agreement_id = $1 and source = 'execution_draft'", [agreementId]);
    await c.query("commit");
    return rowCount ?? 0;
  } catch (error) {
    await c.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}
