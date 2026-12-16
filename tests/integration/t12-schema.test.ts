import { randomUUID } from "node:crypto";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VERSION_TRANSITIONS } from "@rooftec/domain";

import { buildRoof, createWorld, hasDatabase, type World } from "./helpers";
import { CASH, ODD_PRICES, accept, addPrices, approved, key, newOption, oneSection, prepared, syntheticFull } from "./quote-helpers";

// T12 migration 009, adversarially, in raw SQL (invariant 2, "an UPDATE on an accepted version fails even in SQL").
// The migration owner bypasses row-level security and column grants but not triggers or constraints; asApp runs
// as rooftec_app in company A, as the app does. Fixtures: the database half of FX07, Margin limit, FX02.

/** Every estimate_version column, as the migration's header classifies it. A new column fails until it is placed. */
const CONTENT = [
  "id", "company_id", "project_id", "property_id", "option_id", "number", "supersedes_id", "idempotency_key", "request_sha256",
  "pricing_mode", "price_basis", "base_cents", "extras_cents", "total_cents", "total_unknown_reason", "overhead_pct",
  "overhead_override_reason", "overhead_max_pct", "margin_pct", "floor_check", "constants_version", "recipe_id", "recipe_version",
  "priced_at", "hold_days", "snapshot_json", "snapshot_sha256", "customer_json", "view_estimate", "view_internal", "warnings",
  "prepared_by", "created_at", "created_xact",
  // T15 (migration 026): a change order names its accepted root.
  "amends_id",
];
const LIFECYCLE = [
  "state", "state_reason", "approved_by", "approved_at", "approved_snapshot_sha256", "document_sha256", "valid_until", "accepted_by",
  "accepted_at", "accepted_evidence_id", "acceptance_key", "closed_by", "closed_at", "revision", "updated_at",
  // T13 (migration 014): a version issued by a confirmed manual delivery.
  "issued_by", "issued_at", "issued_delivery_id",
  // A31b (migration 059): a draft returned by its own preparer.
  "withdrawn",
];
const APP_UPDATABLE = [
  "state", "state_reason", "approved_snapshot_sha256", "document_sha256", "valid_until", "accepted_evidence_id", "acceptance_key", "issued_delivery_id",
  "withdrawn",
];
const T12_TABLES = ["estimate_option", "estimate_version", "estimate_version_measurement", "estimate_version_price_event", "estimate_document"];

/** The columns a raw copy of a version names; the trigger sets the rest. */
const COPY_COLUMNS = [
  "company_id", "project_id", "property_id", "option_id", "number", "supersedes_id", "idempotency_key", "request_sha256", "pricing_mode",
  "price_basis", "base_cents", "extras_cents", "total_cents", "total_unknown_reason", "overhead_pct", "overhead_override_reason",
  "overhead_max_pct", "margin_pct", "floor_check", "constants_version", "recipe_id", "recipe_version", "priced_at", "hold_days",
  "snapshot_json", "snapshot_sha256", "customer_json", "view_estimate", "view_internal", "warnings",
];

const PDF = Buffer.from("%PDF-1.4\nsynthetic test bytes, not a real quote\n", "latin1");

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    return String((e as { code?: string }).code);
  }
  return "no error";
};

describe.skipIf(!hasDatabase)("T12: the quote-version schema refuses what the rules forbid, even in raw SQL", () => {
  let w: World;
  let A: string;
  let owner: string;
  const settings = syntheticFull("schema", { priceHoldDays: 1n });

  /** Statements in one transaction as the migration owner, acting as `user` in company A (null: no actor). */
  async function tx<T>(user: string | null, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [A, user ?? ""]);
      const out = await fn(c);
      await c.query("commit");
      return out;
    } catch (error) {
      await c.query("rollback");
      throw error;
    } finally {
      c.release();
    }
  }
  /** The same, as rooftec_app (row-level security and column grants apply). */
  async function asApp<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    return tx(owner, async (c) => {
      await c.query("set local role rooftec_app");
      return fn(c);
    });
  }

  /** A fresh Project with one 25-square section and a draft cash version in option 1, through the API. */
  async function draft() {
    const built = await buildRoof(w, w.ownerA, `${randomUUID().slice(0, 6)} Schema Quote Ave`, oneSection("2500", "6.00"));
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    return { id: v.version.id as string, projectId: built.projectId, propertyId: built.propertyId, optionId: v.version.optionId as string, snapshot: v.hashes.snapshotSha256 as string };
  }
  async function approvedVersion() {
    const d = await draft();
    const a = await approved(w, w.ownerA, d.id);
    return { ...d, document: a.documentSha256 as string };
  }
  async function acceptedVersion() {
    const v = await approvedVersion();
    const r = await accept(w, w.ownerA, v.id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return { ...v, evidence: r.body.evidenceId as string };
  }

  /** A raw copy of a version's content, with overrides, inserted in the open transaction. */
  async function copyVersion(c: pg.PoolClient, sourceId: string, over: Record<string, unknown>) {
    const params: unknown[] = [sourceId];
    const exprs = COPY_COLUMNS.map((col) => {
      if (!(col in over)) return col;
      params.push(over[col]);
      return `$${params.length}`;
    });
    const { rows } = await c.query<{ id: string }>(
      `insert into estimate_version (${COPY_COLUMNS.join(", ")}) select ${exprs.join(", ")} from estimate_version where id = $1 returning id`,
      params,
    );
    return rows[0]!.id;
  }
  const rawDocument = (c: pg.PoolClient, versionId: string, over: { sha256?: string; jsonSha256?: string } = {}) =>
    c.query<{ sha256: string }>(
      `insert into estimate_document (company_id, version_id, document_json, document_json_sha256, pdf, byte_size, sha256)
       values ($1, $2, '{}', coalesce($4, encode(sha256(convert_to('{}', 'UTF8')), 'hex')), $3::bytea, octet_length($3::bytea), coalesce($5, encode(sha256($3::bytea), 'hex')))
       returning sha256`,
      [A, versionId, PDF, over.jsonSha256 ?? null, over.sha256 ?? null],
    );
  const rawApprove = (c: pg.PoolClient, versionId: string, documentSha256: string, validUntilSql = "(now() at time zone 'America/Chicago')::date + hold_days") =>
    c.query(
      `update estimate_version set state = 'approved', approved_snapshot_sha256 = snapshot_sha256, document_sha256 = $2,
              valid_until = case when hold_days is null then null else ${validUntilSql} end where id = $1`,
      [versionId, documentSha256],
    );
  const rawEvidence = (c: pg.PoolClient, over: { mode?: string; kind?: string; subjectId: string; documentSha256: string; company?: string }) =>
    c.query<{ id: string }>(
      `insert into evidence (company_id, kind, capability_mode, captured_by, subject_table, subject_id, detail)
       values ($1, $2, $3, $4, 'estimate_version', $5, $6) returning id`,
      [over.company ?? A, over.kind ?? "quote_acceptance", over.mode ?? "manual", owner, over.subjectId, JSON.stringify({ documentSha256: over.documentSha256 })],
    );
  const rawAccept = (c: pg.PoolClient, versionId: string, evidenceId: string) =>
    c.query("update estimate_version set state = 'accepted', accepted_evidence_id = $2, acceptance_key = $3 where id = $1", [versionId, evidenceId, key("raw-accept")]);

  beforeAll(async () => {
    w = await createWorld({ engineSettings: settings });
    A = w.companyA;
    owner = w.ownerA.userId;
    // One priced line, so every version pins a price event too.
    await addPrices(w, w.ownerA, { underlayment: ODD_PRICES.underlayment });
  });
  afterAll(async () => w?.close());

  describe("an accepted version never changes (invariant 2)", () => {
    it("refuses every UPDATE in raw SQL, the no-op revision = revision and updated_at = now() included", async () => {
      const v = await acceptedVersion();
      const before = (await w.pool.query("select revision, updated_at, total_cents from estimate_version where id = $1", [v.id])).rows[0];
      for (const set of [
        "total_cents = 1",
        "snapshot_json = 'x'",
        "state = 'voided', state_reason = 'x'",
        "document_sha256 = repeat('0', 64)",
        "revision = revision",
        "updated_at = now()",
      ]) {
        await expect(w.pool.query(`update estimate_version set ${set} where id = $1`, [v.id]), set).rejects.toThrow(/accepted and never changes/);
      }
      await expect(asApp((c) => c.query("update estimate_version set state = 'voided', state_reason = 'x' where id = $1", [v.id]))).rejects.toThrow(/accepted and never changes/);
      expect((await w.pool.query("select revision, updated_at, total_cents from estimate_version where id = $1", [v.id])).rows[0]).toEqual(before);
    });

    it("refuses DELETE and TRUNCATE on every T12 table, and keeps every guard trigger enabled", async () => {
      const v = await acceptedVersion();
      await expect(w.pool.query("delete from estimate_version where id = $1", [v.id])).rejects.toThrow(/never deleted/);
      for (const t of ["estimate_option", "estimate_version_measurement", "estimate_version_price_event", "estimate_document"]) {
        await expect(w.pool.query(`delete from ${t}`), t).rejects.toThrow(/append-only/);
      }
      for (const t of T12_TABLES) await expect(w.pool.query(`truncate ${t} cascade`), t).rejects.toThrow(/append-only/);
      const { rows } = await w.pool.query<{ table: string; name: string; enabled: string }>(
        `select c.relname as table, t.tgname as name, t.tgenabled as enabled from pg_trigger t join pg_class c on c.oid = t.tgrelid
          where c.relname = any($1) and not t.tgisinternal order by 1, 2`,
        [T12_TABLES],
      );
      expect(rows.length).toBeGreaterThanOrEqual(18);
      expect(rows.filter((r) => r.enabled !== "O")).toEqual([]);
      expect(rows.map((r) => r.name)).toEqual(expect.arrayContaining(["estimate_version_guard", "estimate_version_revision", "estimate_version_no_truncate", "estimate_document_append_only"]));
      // The guard sorts before bump_revision, so it sees the row first (Postgres fires BEFORE triggers by name).
      expect("estimate_version_guard" < "estimate_version_revision").toBe(true);
    });

    it("refuses a second accepted version in the project (CG3) and a fork in the chain", async () => {
      const a = await approvedVersion();
      const optionB = await newOption(w, w.ownerA, a.projectId, "B");
      const b = await prepared(w, w.ownerA, a.projectId, { pricing: CASH, optionId: optionB, expectedHeadVersionId: null });
      const bDoc = (await approved(w, w.ownerA, b.version.id)).documentSha256;
      expect((await accept(w, w.ownerA, a.id)).status).toBe(200);
      const err = await tx(owner, async (c) => {
        const ev = await rawEvidence(c, { subjectId: b.version.id, documentSha256: bDoc });
        return code(rawAccept(c, b.version.id, ev.rows[0]!.id));
      });
      // The trigger refuses it under the project's lock (review F2); the partial unique index stays behind it.
      // Since T15 (migration 026) the index is per accepted root: an amendment (amends_id set) is not counted.
      expect(err).toBe("RT409");
      const { rows: index } = await w.pool.query("select indexdef from pg_indexes where indexname = 'estimate_version_one_accepted_root'");
      expect(index[0]?.indexdef).toMatch(/UNIQUE INDEX .* \(company_id, project_id\) WHERE \(\(state = 'accepted'::quote_version_state\) AND \(amends_id IS NULL\)\)/);
      // A fork: a second version 2 superseding the same version 1.
      const d = await draft();
      await prepared(w, w.ownerA, d.projectId, { pricing: CASH });
      const fork = await tx(owner, (c) => code(copyVersion(c, d.id, { idempotency_key: key("fork"), number: 2, supersedes_id: d.id })));
      expect(fork).toBe("RT409");
      const { rows } = await w.pool.query("select conname from pg_constraint where conname = 'quote_version_no_fork'");
      expect(rows).toHaveLength(1);
    });
  });

  describe("frozen content and the transition table", () => {
    it("refuses a change to any frozen column on a draft or an approved version", async () => {
      const d = await draft();
      const a = await approvedVersion();
      for (const id of [d.id, a.id]) {
        for (const set of ["total_cents = total_cents + 1", "view_internal = '{}'::jsonb", "warnings = '[]'::jsonb", `prepared_by = '${w.estimatorA.userId}'`, "pricing_mode = 'cost-derived', price_basis = null", "hold_days = 2"]) {
          await expect(tx(owner, (c) => c.query(`update estimate_version set ${set} where id = $1`, [id])), set).rejects.toThrow(/content is frozen/);
        }
      }
      // A move changes only its own fields: voiding an approved version cannot move its valid_until.
      await expect(tx(owner, (c) => c.query("update estimate_version set state = 'voided', state_reason = 'x', valid_until = valid_until + 7 where id = $1", [a.id]))).rejects.toThrow(/changes only its own fields/);
    });

    it("refuses illegal moves: draft to accepted, approved to draft, returned to approved", async () => {
      const d = await draft();
      expect(await tx(owner, (c) => code(c.query("update estimate_version set state = 'accepted' where id = $1", [d.id])))).toBe("RT409");
      const a = await approvedVersion();
      expect(await tx(owner, (c) => code(c.query("update estimate_version set state = 'draft' where id = $1", [a.id])))).toBe("RT409");
      const r = await draft();
      await tx(owner, (c) => c.query("update estimate_version set state = 'returned', state_reason = 'Synthetic: remeasure' where id = $1", [r.id]));
      await expect(tx(owner, (c) => c.query("update estimate_version set state = 'approved' where id = $1", [r.id]))).rejects.toThrow(/final/);
      // A same-state update is a conflict too.
      expect(await tx(owner, (c) => code(c.query("update estimate_version set state = 'draft' where id = $1", [d.id])))).toBe("RT409");
    });

    it("holds the same transition table as the domain (VERSION_TRANSITIONS)", async () => {
      const { rows } = await w.pool.query<{ from_state: string; to_state: string }>("select from_state::text, to_state::text from estimate_version_transitions() order by 1, 2");
      const domain = Object.entries(VERSION_TRANSITIONS).flatMap(([from, tos]) => (tos as readonly string[]).map((to) => ({ from_state: from, to_state: to })));
      const sort = (x: { from_state: string; to_state: string }[]) => [...x].sort((p, q) => `${p.from_state}>${p.to_state}`.localeCompare(`${q.from_state}>${q.to_state}`));
      expect(sort(rows)).toEqual(sort(domain));
      const { rows: states } = await w.pool.query<{ s: string }>("select unnest(enum_range(null::quote_version_state))::text as s");
      expect(states.map((s) => s.s).sort()).toEqual(Object.keys(VERSION_TRANSITIONS).sort());
    });
  });

  describe("approval (Dec. 15) and its document", () => {
    it("approves with an active Owner/Admin, a document rendered in the same transaction and the frozen hold", async () => {
      const d = await draft();
      await tx(owner, async (c) => {
        const doc = await rawDocument(c, d.id);
        await rawApprove(c, d.id, doc.rows[0]!.sha256);
      });
      const { rows } = await w.pool.query("select state, approved_by, valid_until is not null as has_valid_until from estimate_version where id = $1", [d.id]);
      expect(rows[0]).toEqual({ state: "approved", approved_by: owner, has_valid_until: true });
    });

    it("refuses approval with no actor, an Estimator, a revoked Owner/Admin, an earlier document and a wrong valid_until", async () => {
      const revoked = `revoked-${randomUUID()}`;
      await w.pool.query(`insert into auth_user ("id", "name", "email", "emailVerified") values ($1, 'Revoked Owner', $2, true)`, [revoked, `${revoked}@company-a.test`]);
      await w.pool.query("insert into membership (company_id, user_id, role, revoked_at) values ($1, $2, 'owner_admin', now())", [A, revoked]);
      for (const [who, user] of [["no actor", ""], ["the Estimator", w.estimatorA.userId], ["a revoked Owner/Admin", revoked]] as const) {
        const d = await draft();
        await expect(
          tx(owner, async (c) => {
            const doc = await rawDocument(c, d.id);
            await c.query("select set_config('app.user_id', $1, true)", [user]);
            await rawApprove(c, d.id, doc.rows[0]!.sha256);
          }),
          who,
        ).rejects.toThrow(/only an active Owner, Admin or Project manager approves/);
      }
      const earlier = await draft();
      const doc = await tx(owner, (c) => rawDocument(c, earlier.id));
      await expect(tx(owner, (c) => rawApprove(c, earlier.id, doc.rows[0]!.sha256))).rejects.toThrow(/rendered in the approving transaction/);
      const wrong = await draft();
      await expect(
        tx(owner, async (c) => {
          const d2 = await rawDocument(c, wrong.id);
          await rawApprove(c, wrong.id, d2.rows[0]!.sha256, "(now() at time zone 'America/Chicago')::date - 1");  // A31b: a date after the approval day is now a typed one; only a date before it is refused
        }),
      ).rejects.toThrow(/valid_until is on or after the approval day/);
      // The document guard: only an active Owner/Admin (or a Project manager, for a quote) renders it, and only while its version is a draft.
      const est = await draft();
      await expect(tx(w.estimatorA.userId, (c) => rawDocument(c, est.id))).rejects.toThrow(/only an active Owner, Admin or Project manager renders/);
    });

    it("checks the document's bytes, size and JSON against their SHA-256 (check_violation)", async () => {
      const d = await draft();
      expect(await tx(owner, (c) => code(rawDocument(c, d.id, { sha256: "0".repeat(64) })))).toBe("23514");
      expect(await tx(owner, (c) => code(rawDocument(c, d.id, { jsonSha256: "0".repeat(64) })))).toBe("23514");
      const notPdf = await tx(owner, (c) =>
        code(
          c.query(
            `insert into estimate_document (company_id, version_id, document_json, document_json_sha256, pdf, byte_size, sha256)
             values ($1, $2, '{}', encode(sha256(convert_to('{}', 'UTF8')), 'hex'), $3::bytea, octet_length($3::bytea), encode(sha256($3::bytea), 'hex'))`,
            [A, d.id, Buffer.from("not a pdf")],
          ),
        ),
      );
      expect(notPdf).toBe("23514");
    });

    it("refuses a margin of 100% in SQL (PRC-9), and stores the snapshot only with its own SHA-256", async () => {
      const d = await draft();
      const optionId = await newOption(w, w.ownerA, d.projectId, "Margin limit");
      const margin = await tx(owner, (c) => code(copyVersion(c, d.id, { idempotency_key: key("margin"), option_id: optionId, number: 1, supersedes_id: null, margin_pct: "100" })));
      expect(margin).toBe("23514");
      const hash = await tx(owner, (c) => code(copyVersion(c, d.id, { idempotency_key: key("hash"), option_id: optionId, number: 1, supersedes_id: null, snapshot_json: "{}" })));
      expect(hash).toBe("23514");
      // 99.9999% is allowed by the schema (the domain refuses only 100% or more).
      await tx(owner, (c) => copyVersion(c, d.id, { idempotency_key: key("margin-ok"), option_id: optionId, number: 1, supersedes_id: null, margin_pct: "99.9999" }));
    });
  });

  describe("acceptance needs manual or live evidence bound to the document hash (invariant 10)", () => {
    it("refuses simulated evidence, evidence about another version, a hash mismatch, an unset hold and a passed valid_until", async () => {
      const v = await approvedVersion();
      const other = await approvedVersion();
      const refuse = (ev: { mode?: string; subjectId: string; documentSha256: string }) =>
        tx(owner, async (c) => {
          const e = await rawEvidence(c, ev);
          await rawAccept(c, v.id, e.rows[0]!.id);
        });
      await expect(refuse({ mode: "simulated", subjectId: v.id, documentSha256: v.document })).rejects.toThrow(/manual or live evidence/);
      await expect(refuse({ subjectId: other.id, documentSha256: v.document })).rejects.toThrow(/manual or live evidence/);
      await expect(refuse({ subjectId: v.id, documentSha256: "0".repeat(64) })).rejects.toThrow(/manual or live evidence/);
      // A version frozen while CLK-10 was unset has no valid_until and is never accepted.
      const mutable = settings as { priceHoldDays: bigint | null };
      mutable.priceHoldDays = null;
      let unset: Awaited<ReturnType<typeof approvedVersion>>;
      try {
        unset = await approvedVersion();
      } finally {
        mutable.priceHoldDays = 1n;
      }
      expect((await w.pool.query("select hold_days, valid_until from estimate_version where id = $1", [unset.id])).rows[0]).toEqual({ hold_days: null, valid_until: null });
      expect(
        await tx(owner, async (c) => {
          const e = await rawEvidence(c, { subjectId: unset.id, documentSha256: unset.document });
          return code(rawAccept(c, unset.id, e.rows[0]!.id));
        }),
      ).toBe("RT409");
      // valid_until passed: a POSIX zone 100 hours ahead puts the company's local day past a one-day hold.
      try {
        await w.pool.query("update company set time_zone = 'XYZ-100' where id = $1", [A]);
        await expect(refuse({ subjectId: v.id, documentSha256: v.document })).rejects.toThrow(/expired/);
      } finally {
        await w.pool.query("update company set time_zone = 'America/Chicago' where id = $1", [A]);
      }
      // The control: manual evidence about this version and its hash is accepted.
      await refuse({ subjectId: v.id, documentSha256: v.document });
      expect((await w.pool.query("select state, accepted_by from estimate_version where id = $1", [v.id])).rows[0]).toEqual({ state: "accepted", accepted_by: owner });
    });
  });

  describe("pins and documents are append-only and written only with their version", () => {
    it("refuses update and delete on documents and pins, a pin added later, and a measurement from another property", async () => {
      const a = await approvedVersion();
      await expect(w.pool.query("update estimate_document set renderer = 'x' where version_id = $1", [a.id])).rejects.toThrow(/append-only/);
      await expect(w.pool.query("update estimate_version_measurement set created_at = now() where version_id = $1", [a.id])).rejects.toThrow(/append-only/);
      await expect(w.pool.query("delete from estimate_version_measurement where version_id = $1", [a.id])).rejects.toThrow(/append-only/);
      const pinned = (await w.pool.query("select count(*)::int as n from estimate_version_measurement where version_id = $1", [a.id])).rows[0].n;
      expect(pinned).toBeGreaterThan(0);

      const d = await draft();
      const m = (await w.pool.query<{ id: string }>("select id from measurement where property_id = $1 limit 1", [d.propertyId])).rows[0]!.id;
      await expect(tx(owner, (c) => c.query("insert into estimate_version_measurement (company_id, version_id, measurement_id) values ($1, $2, $3)", [A, d.id, m]))).rejects.toThrow(/written only with their version/);

      const other = await draft();
      const foreign = (await w.pool.query<{ id: string }>("select id from measurement where property_id = $1 limit 1", [other.propertyId])).rows[0]!.id;
      const optionId = await newOption(w, w.ownerA, d.projectId, "Pins");
      const err = await tx(owner, async (c) => {
        const id = await copyVersion(c, d.id, { idempotency_key: key("pin"), option_id: optionId, number: 1, supersedes_id: null });
        return code(c.query("insert into estimate_version_measurement (company_id, version_id, measurement_id) values ($1, $2, $3)", [A, id, foreign]));
      });
      expect(err).toBe("23514");
    });
  });

  describe("the runtime role (rooftec_app)", () => {
    it("may update only the lifecycle columns a move names, and every column is classified", async () => {
      const d = await draft();
      for (const set of ["total_cents = 1", "pricing_mode = 'cost-derived'", `prepared_by = '${w.estimatorA.userId}'`, "approved_by = prepared_by", "revision = 9"]) {
        expect(await code(asApp((c) => c.query(`update estimate_version set ${set} where id = $1`, [d.id]))), set).toBe("42501");
      }
      const { rows } = await w.pool.query<{ column_name: string }>(
        `select column_name from information_schema.column_privileges
          where table_schema = 'public' and table_name = 'estimate_version' and grantee = 'rooftec_app' and privilege_type = 'UPDATE' order by 1`,
      );
      expect(rows.map((r) => r.column_name)).toEqual([...APP_UPDATABLE].sort());
      const { rows: cols } = await w.pool.query<{ column_name: string }>(
        "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'estimate_version' order by ordinal_position",
      );
      expect(cols.map((c) => c.column_name).sort()).toEqual([...CONTENT, ...LIFECYCLE].sort());
      expect(CONTENT.filter((c) => LIFECYCLE.includes(c))).toEqual([]);
      // The guard's own lifecycle list is the same set.
      const { rows: src } = await w.pool.query<{ def: string }>("select pg_get_functiondef('estimate_version_guard'::regproc) as def");
      const listed = /lifecycle constant text\[\] := array\[([^\]]*)\]/.exec(src[0]!.def)![1]!.match(/'([a-z_0-9]+)'/g)!.map((s) => s.slice(1, -1));
      expect(listed.sort()).toEqual([...LIFECYCLE].sort());
      // No delete or truncate on any T12 table.
      const { rows: grants } = await w.pool.query<{ privilege: string }>(
        "select distinct privilege_type as privilege from information_schema.role_table_grants where grantee = 'rooftec_app' and table_name = any($1)",
        [T12_TABLES],
      );
      expect(grants.map((g) => g.privilege).sort()).toEqual(["INSERT", "SELECT"]);
    });

    it("reaches only company A's versions (row-level security)", async () => {
      const d = await draft();
      const seen = await tx(w.ownerB.userId, async (c) => {
        await c.query("select set_config('app.company_id', $1, true)", [w.companyB]);
        await c.query("set local role rooftec_app");
        return (await c.query("select id from estimate_version where id = $1", [d.id])).rows;
      });
      expect(seen).toEqual([]);
    });
  });

  describe("references stay inside the company (FX02, invariant 8)", () => {
    it("answers 23503 for another company's option, evidence, measurement or price event", async () => {
      const d = await draft();
      const bRoof = await buildRoof(w, w.ownerB, `${randomUUID().slice(0, 6)} Schema Quote Ave`, oneSection("2500", "6.00"), w.ownerB);
      const bVersion = await w.request(w.ownerB, "POST", `/api/projects/${bRoof.projectId}/quote-versions`, { idempotencyKey: key(), pricing: CASH, expectedHeadVersionId: null });
      expect(bVersion.status).toBe(201);
      const bOption = bVersion.body.version.optionId as string;
      expect(await tx(owner, (c) => code(copyVersion(c, d.id, { idempotency_key: key("x-option"), option_id: bOption, number: 1, supersedes_id: null })))).toBe("23503");

      const a = await approvedVersion();
      const bEvidence = (await w.pool.query<{ id: string }>(
        `insert into evidence (company_id, kind, capability_mode, subject_table, subject_id, detail) values ($1, 'quote_acceptance', 'manual', 'estimate_version', $2, $3) returning id`,
        [w.companyB, a.id, JSON.stringify({ documentSha256: a.document })],
      )).rows[0]!.id;
      expect(await tx(owner, (c) => code(rawAccept(c, a.id, bEvidence)))).toBe("23503");

      const bMeasurement = (await w.pool.query<{ id: string }>("select id from measurement where property_id = $1 limit 1", [bRoof.propertyId])).rows[0]!.id;
      const bPrices = await addPrices(w, w.ownerB, { underlayment: ODD_PRICES.underlayment });
      const bEvent = (await w.pool.query<{ id: string }>("select id from price_event where product_id = $1", [bPrices.underlayment])).rows[0]!.id;
      const optionId = await newOption(w, w.ownerA, d.projectId, "Foreign");
      for (const [table, col, ref] of [
        ["estimate_version_measurement", "measurement_id", bMeasurement],
        ["estimate_version_price_event", "price_event_id", bEvent],
      ] as const) {
        const err = await tx(owner, async (c) => {
          const id = await copyVersion(c, d.id, { idempotency_key: key("x-pin"), option_id: optionId, number: 1, supersedes_id: null });
          return code(c.query(`insert into ${table} (company_id, version_id, ${col}) values ($1, $2, $3)`, [A, id, ref]));
        });
        expect(err, table).toBe("23503");
      }
    });
  });

  describe("guards each layer holds on its own (review F32, F35, F36)", () => {
    /** The error a statement raises, as "code: message". */
    const refusal = async (p: Promise<unknown>): Promise<string> => {
      try {
        await p;
      } catch (e) {
        const err = e as { code?: string; message?: string };
        return `${err.code}: ${err.message}`;
      }
      return "no error";
    };
    /** A copy of a version's content and the named lifecycle columns, inserted as a new version 1 of a new option. */
    async function copyWithLifecycle(c: pg.PoolClient, sourceId: string, optionId: string, lifecycle: string[]) {
      const cols = [...COPY_COLUMNS, ...lifecycle];
      const params: unknown[] = [sourceId];
      const param = (value: unknown) => {
        params.push(value);
        return `$${params.length}`;
      };
      const exprs = cols.map((col) =>
        col === "option_id" ? param(optionId) : col === "number" ? "1" : col === "supersedes_id" ? "null" : col === "idempotency_key" || col === "acceptance_key" ? param(key("lifecycle")) : col,
      );
      return c.query(`insert into estimate_version (${cols.join(", ")}) select ${exprs.join(", ")} from estimate_version where id = $1`, params);
    }

    it("F32: the trigger refuses to approve a superseded draft, and to accept a superseded approved version", async () => {
      const d = await draft();
      await prepared(w, w.ownerA, d.projectId, { pricing: CASH });
      expect(
        await refusal(
          tx(owner, async (c) => {
            const doc = await rawDocument(c, d.id);
            await rawApprove(c, d.id, doc.rows[0]!.sha256);
          }),
        ),
      ).toMatch(/^RT409: superseded/);
      const a = await approvedVersion();
      await prepared(w, w.ownerA, a.projectId, { pricing: CASH });
      expect(
        await refusal(
          tx(owner, async (c) => {
            const e = await rawEvidence(c, { subjectId: a.id, documentSha256: a.document });
            await rawAccept(c, a.id, e.rows[0]!.id);
          }),
        ),
      ).toMatch(/^RT409: superseded/);
      expect((await w.pool.query("select state from estimate_version where id = any($1) order by number", [[d.id, a.id]])).rows.map((r) => r.state).sort()).toEqual(["approved", "draft"]);
    });

    it("F35: a version starts as a draft: an insert already approved or accepted is refused, as the owner and as rooftec_app", async () => {
      const a = await approvedVersion();
      const acc = await acceptedVersion();
      const approvedCols = ["state", "approved_by", "approved_at", "approved_snapshot_sha256", "document_sha256", "valid_until"];
      const acceptedCols = [...approvedCols, "accepted_by", "accepted_at", "accepted_evidence_id", "acceptance_key"];
      for (const [label, source, cols] of [
        ["approved", a, approvedCols],
        ["accepted", acc, acceptedCols],
      ] as const) {
        const optionId = await newOption(w, w.ownerA, source.projectId, `Starts as ${label}`);
        expect(await refusal(tx(owner, (c) => copyWithLifecycle(c, source.id, optionId, [...cols]))), `owner, ${label}`).toMatch(/^42501: a quote version starts as a draft/);
        expect(await refusal(asApp((c) => copyWithLifecycle(c, source.id, optionId, [...cols]))), `rooftec_app, ${label}`).toMatch(/^42501: a quote version starts as a draft/);
        expect((await w.pool.query("select count(*)::int as n from estimate_version where option_id = $1", [optionId])).rows[0].n).toBe(0);
      }
    });

    it("F36: approval of an unknown total is refused by the trigger until its warning is acknowledged (2026-12-16); then the total stays null", async () => {
      const built = await buildRoof(w, w.ownerA, `${randomUUID().slice(0, 6)} Schema Quote Ave`, oneSection("2500", "7.00"));
      const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
      expect(v.version.total.known).toBe(false);
      expect(
        await refusal(
          tx(owner, async (c) => {
            const doc = await rawDocument(c, v.version.id);
            await rawApprove(c, v.version.id, doc.rows[0]!.sha256);
          }),
        ),
      ).toMatch(/^RT409: total_unknown/);
      // With the acknowledgement recorded in the same transaction (the server's requireAcknowledged does this), the trigger lets it through; the total stays unknown.
      await tx(owner, async (c) => {
        await c.query(
          `insert into warning_ack (company_id, project_id, warning_key, subject_table, subject_id, fingerprint, warning_text, warning_values, acknowledged_by)
           values (app_company_id(), $1, 'quote.approve_total_unknown', 'estimate_version', $2, repeat('a', 64), 'Synthetic', '{}'::jsonb, app_user_id())`,
          [built.projectId, v.version.id],
        );
        const doc = await rawDocument(c, v.version.id);
        await rawApprove(c, v.version.id, doc.rows[0]!.sha256);
        const { rows } = await c.query("select state, total_cents from estimate_version where id = $1", [v.version.id]);
        expect(rows[0]).toEqual({ state: "approved", total_cents: null });
      });
      // The approval_fields check no longer asks for a total (migration 350); it still binds the snapshot.
      const { rows } = await w.pool.query<{ def: string }>("select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'approval_fields' and conrelid = 'estimate_version'::regclass");
      expect(rows[0]!.def).toMatch(/approved_snapshot_sha256 = snapshot_sha256/);
      expect(rows[0]!.def).not.toMatch(/total_cents/);
    });

    it("F36: only an active Owner/Admin accepts, returns or voids, and only Owner/Admin types a final price (PRC-11)", async () => {
      const a = await approvedVersion();
      expect(
        await refusal(
          tx(w.estimatorA.userId, async (c) => {
            const e = await rawEvidence(c, { subjectId: a.id, documentSha256: a.document });
            await rawAccept(c, a.id, e.rows[0]!.id);
          }),
        ),
      ).toMatch(/^42501: only an active Owner\/Admin records an acceptance/);
      const d = await draft();
      for (const to of ["returned", "voided"]) {
        expect(
          await refusal(tx(w.estimatorA.userId, (c) => c.query("update estimate_version set state = $2, state_reason = 'Synthetic: x' where id = $1", [d.id, to]))),
          to,
        ).toMatch(/^42501: only an active Owner, Admin or Project manager returns a quote version/);
      }
      expect((await w.pool.query("select state from estimate_version where id = any($1)", [[a.id, d.id]])).rows.map((r) => r.state).sort()).toEqual(["approved", "draft"]);

      const typed = await prepared(w, w.ownerA, d.projectId, { pricing: { mode: "final-entered", total: "12500.00" } });
      const optionId = await newOption(w, w.ownerA, d.projectId, "Typed by the Estimator");
      const copy = (user: string | null) => tx(user, (c) => copyVersion(c, typed.version.id, { idempotency_key: key("typed"), option_id: optionId, number: 1, supersedes_id: null }));
      expect(await refusal(copy(w.estimatorA.userId))).toMatch(/^42501: a typed final price is entered by Owner\/Admin \(PRC-11\)/);
      // No member at all prepares nothing.
      expect(await refusal(copy(null))).toMatch(/^42501: only an active Owner\/Admin, Project manager or Estimator prepares a quote version/);
      expect((await w.pool.query("select count(*)::int as n from estimate_version where option_id = $1", [optionId])).rows[0].n).toBe(0);
    });

    it("F36: no customer document is written for a version that is no longer a draft", async () => {
      const a = await approvedVersion();
      expect(await refusal(tx(owner, (c) => rawDocument(c, a.id)))).toMatch(/^42501: the customer document is rendered once, while its version is being approved/);
      const r = await draft();
      await tx(owner, (c) => c.query("update estimate_version set state = 'returned', state_reason = 'Synthetic: remeasure' where id = $1", [r.id]));
      expect(await refusal(tx(owner, (c) => rawDocument(c, r.id)))).toMatch(/^42501: the customer document is rendered once/);
    });
  });

  describe("the audit trail", () => {
    it("audits every insert and move as 'insert' or 'update', without the large frozen texts or the PDF bytes", async () => {
      const v = await acceptedVersion();
      const { rows } = await w.pool.query<{ action: string; after: Record<string, unknown> }>(
        "select action, after from audit_event where table_name = 'estimate_version' and record_id = $1 order by id",
        [v.id],
      );
      expect(rows.map((r) => [r.action, r.after.state])).toEqual([
        ["insert", "draft"],
        ["update", "approved"],
        ["update", "accepted"],
      ]);
      for (const r of rows) {
        for (const k of ["snapshot_json", "customer_json", "view_estimate", "view_internal"]) expect(r.after, k).not.toHaveProperty(k);
        expect(r.after).toHaveProperty("snapshot_sha256");
      }
      const { rows: docs } = await w.pool.query<{ after: Record<string, unknown> }>(
        "select a.after from audit_event a join estimate_document d on d.id::text = a.record_id where a.table_name = 'estimate_document' and d.version_id = $1",
        [v.id],
      );
      expect(docs).toHaveLength(1);
      expect(docs[0]!.after).not.toHaveProperty("pdf");
      expect(docs[0]!.after).not.toHaveProperty("document_json");
      expect(docs[0]!.after.sha256).toBe(v.document);
    });
  });
});
