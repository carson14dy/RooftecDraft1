import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { linkTag, type LinkTenant, tenantTag, withLinkTenant, withTenant } from "../../server/db";
import {
  approvedProject,
  erecordsConsent,
  localDay,
  oneConnectionPool,
  prepareAgreement,
  publicLink,
  queue,
  readyToExecute,
  setS49,
  sha256,
  tokenOf,
} from "./agreement-helpers";
import { createWorld, hasDatabase, TEST_LOGIN_SECRET, type World } from "./helpers";
import { ODD_PRICES, addPrices, key, syntheticFull } from "./quote-helpers";

// The signed link context (T13 addendum section 2) and F12 escape-6 (section 0), on the request login (rooftec_web):
// request SQL in a user's session cannot pose as a link; a link session cannot pose as a user, another link or another
// company, and writes only its own consent and signature rows; temporary tables never stand in for the guards' tables;
// and nothing one request leaves on a pooled connection reaches the next.

/** The SQLSTATE a statement fails with, or "no error"; always rolled back to a savepoint. */
async function attempt(c: pg.PoolClient, sql: string, params: unknown[] = []): Promise<string> {
  await c.query("savepoint t13l");
  try {
    await c.query(sql, params);
    return "no error";
  } catch (error) {
    return String((error as { code?: string }).code);
  } finally {
    await c.query("rollback to savepoint t13l");
  }
}

/** The SQLSTATE of the last statement after the setup statements, inside one rolled-back savepoint. */
async function after(c: pg.PoolClient, setup: Array<[string, unknown[]?]>, sql: string, params: unknown[] = []): Promise<string> {
  await c.query("savepoint t13l");
  try {
    for (const [s, p] of setup) await c.query(s, p);
    await c.query(sql, params);
    return "no error";
  } catch (error) {
    return String((error as { code?: string }).code);
  } finally {
    await c.query("rollback to savepoint t13l");
  }
}

const TXN = "select pg_backend_pid()::text as pid, ((extract(epoch from transaction_timestamp()) * 1000000)::bigint)::text as at";

describe.skipIf(!hasDatabase)("T13: the signed link context and F12 escape-6", () => {
  let w: World;
  let key32: Buffer;
  let r: Awaited<ReturnType<typeof readyToExecute>>;
  let linkId: string;
  let link2: { id: string; token: string };
  let owner: { companyId: string; userId: string };

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13lc") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    key32 = (await w.pool.query<{ key: Buffer }>("select key from tenant_key")).rows[0]!.key;
    r = await readyToExecute(w);
    linkId = (await w.pool.query("select link_id from delivery where id = $1", [r.delivery.id])).rows[0].link_id;
    // A second link of the same company, to the same audience.
    const [d] = await queue(w, {
      purpose: "reminder",
      versionId: r.versionId,
      agreementId: r.agreement.id,
      recipients: [{ projectContactId: r.owner.projectContactId, channel: "sms_carson_phone", contactPointId: r.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 4),
    });
    await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/approve`, {});
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    link2 = { id: (await w.pool.query("select link_id from delivery where id = $1", [d!.id])).rows[0].link_id, token: tokenOf(h.body) };
    owner = { companyId: w.companyA, userId: w.ownerA.userId };
  });
  afterAll(async () => w?.close());

  const asLink = <T>(token: string, fn: (c: pg.PoolClient, l: LinkTenant) => Promise<T>, readOnly = false) => withLinkTenant(w.requests, sha256(token), { readOnly }, fn);

  it("a live link's context reads back its company and link, no user, and only its company", async () => {
    const out = await asLink(r.token, async (c) => (await c.query("select app_company_id()::text as c, app_link_id()::text as l, app_user_id() is null as u, (select count(*)::int from company) as n, current_user::text as role")).rows[0]);
    expect(out).toEqual({ status: "live", link: { companyId: w.companyA, linkId }, value: { c: w.companyA, l: linkId, u: true, n: 1, role: "rooftec_app" } });
  });

  it("an unknown or malformed hash, and an expired or revoked link, get no context and never run fn", async () => {
    let ran = 0;
    const fn = async () => (ran += 1);
    expect(await withLinkTenant(w.requests, "not-a-hash", { readOnly: true }, fn)).toEqual({ status: "unknown" });
    expect(await withLinkTenant(w.requests, "0".repeat(64), { readOnly: true }, fn)).toEqual({ status: "unknown" });
    const p = await approvedProject(w, false);
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const [d] = await queue(w, { purpose: "agreement", versionId: p.versionId, agreementId: ag.id, recipients: [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }], linkExpiresOn: await localDay(w, 2) });
    const token = tokenOf((await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {})).body);
    const id = (await w.pool.query("select link_id from delivery where id = $1", [d!.id])).rows[0].link_id;
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      await c.query("update signed_link set expires_at = now() - interval '1 second' where id = $1", [id]);
      await c.query("commit");
    } finally {
      c.release();
    }
    expect(await asLink(token, fn)).toEqual({ status: "expired" });
    expect((await w.request(w.ownerA, "POST", `/api/links/${id}/revoke`, { reason: "Synthetic" })).status).toBe(200);
    expect(await asLink(token, fn)).toEqual({ status: "revoked" });
    expect(ran).toBe(0);
    expect((await publicLink(w, token, "GET")).status).toBe(410);
  });

  it("request SQL in a user's session cannot pose as a link, name a malformed company, or write a signing-page row", async () => {
    const out = await withTenant(w.requests, owner, async (c) => ({
      setLink: await after(c, [["select set_config('app.link_id', $1, true)", [linkId]]], "select count(*) from project"),
      badCompany: await after(c, [["select set_config('app.company_id', 'not-a-uuid', true)", []]], "select count(*) from project"),
      signingPage: await attempt(
        c,
        `insert into agreement_signature (company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, method, capability_mode,
           signed_at_stated, typed_name, link_id, idempotency_key, request_sha256, created_xact)
         values (app_company_id(), $1, $2, $3, $4, $5, 'signing_page', 'simulated', now(), 'Pat', $6, $7, $8, 0)`,
        [r.agreement.id, r.versionId, r.owner.projectContactId, r.agreement.hashes.contract, r.agreement.hashes.notice, linkId, `link:${linkId}:${key("k")}`, "a".repeat(64)],
      ),
      signingPageWithLink: await after(
        c,
        [["select set_config('app.link_id', $1, true)", [linkId]]],
        `insert into agreement_signature (company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, method, capability_mode,
           signed_at_stated, typed_name, link_id, idempotency_key, request_sha256, created_xact)
         values ($9, $1, $2, $3, $4, $5, 'signing_page', 'simulated', now(), 'Pat', $6, $7, $8, 0)`,
        [r.agreement.id, r.versionId, r.owner.projectContactId, r.agreement.hashes.contract, r.agreement.hashes.notice, linkId, `link:${linkId}:${key("k")}`, "a".repeat(64), w.companyA],
      ),
      tempTable: await attempt(c, "create temp table t13_probe (a int)"),
    }));
    expect(out).toEqual({ setLink: "42501", badCompany: "42501", signingPage: "42501", signingPageWithLink: "42501", tempTable: "42501" });
  });

  it("a link session cannot become a user, another link or another company, drop its tag, or replay a tag", async () => {
    // A tag from an earlier link transaction, and the owner's user tag from a user transaction.
    const earlier = await asLink(r.token, async (c) => (await c.query<{ t: string }>("select current_setting('app.tenant_tag') as t")).rows[0]!.t);
    const ownerTag = await withTenant(w.requests, owner, async (c) => (await c.query<{ t: string }>("select current_setting('app.tenant_tag') as t")).rows[0]!.t);
    const out = await asLink(r.token, async (c) => {
      const txn = (await c.query<{ pid: string; at: string }>(TXN)).rows[0]!;
      return {
        becomeOwner: await after(c, [["select set_config('app.user_id', $1, true)", [w.ownerA.userId]]], "select count(*) from project"),
        userNoLink: await after(c, [["select set_config('app.user_id', $1, true), set_config('app.link_id', '', true)", [w.ownerA.userId]]], "select count(*) from project"),
        otherLink: await after(c, [["select set_config('app.link_id', $1, true)", [link2.id]]], "select count(*) from project"),
        otherCompany: await after(c, [["select set_config('app.company_id', $1, true)", [w.companyB]]], "select count(*) from company"),
        noTag: await after(c, [["select set_config('app.tenant_tag', '', true)", []]], "select count(*) from project"),
        userTagForLinkId: await after(c, [["select set_config('app.tenant_tag', $1, true)", [tenantTag(key32, { companyId: w.companyA, userId: linkId }, txn)]]], "select count(*) from project"),
        // Control: the right link tag, recomputed here, is accepted.
        ownTag: await after(c, [["select set_config('app.tenant_tag', $1, true)", [linkTag(key32, { companyId: w.companyA, linkId }, txn)]]], "select count(*) from project"),
        replayedLinkTag: await after(c, [["select set_config('app.tenant_tag', $1, true)", [earlier.status === "live" ? earlier.value : ""]]], "select count(*) from project"),
        ownerTagHere: await after(
          c,
          [["select set_config('app.user_id', $1, true), set_config('app.link_id', '', true), set_config('app.tenant_tag', $2, true)", [w.ownerA.userId, ownerTag]]],
          "select count(*) from project",
        ),
        tempTable: await attempt(c, "create temp table t13_probe (a int)"),
      };
    });
    expect(out.status).toBe("live");
    expect(out.status === "live" && out.value).toEqual({
      becomeOwner: "42501",
      userNoLink: "42501",
      otherLink: "42501",
      otherCompany: "42501",
      noTag: "42501",
      userTagForLinkId: "42501",
      ownTag: "no error",
      replayedLinkTag: "42501",
      ownerTagHere: "42501",
      tempTable: "42501",
    });
    // A link tag replayed in a later user transaction.
    const replayInUser = await withTenant(w.requests, owner, (c) =>
      after(c, [["select set_config('app.user_id', '', true), set_config('app.link_id', $1, true), set_config('app.tenant_tag', $2, true)", [linkId, earlier.status === "live" ? earlier.value : ""]]], "select count(*) from project"),
    );
    expect(replayInUser).toBe("42501");
  });

  it("rooftec_web without SET ROLE may run neither resolve_signed_link() nor app_request_context()", async () => {
    const c = await w.requests.connect();
    try {
      await c.query("begin");
      expect(await attempt(c, "select * from resolve_signed_link($1)", ["0".repeat(64)])).toBe("42501");
      expect(await attempt(c, "select * from app_request_context()")).toBe("42501");
      await c.query("rollback");
    } finally {
      await c.query("discard all").catch(() => undefined);
      c.release();
    }
  });

  it("a link records only its own audience's simulated consent, stamped now and naming the link, audited as the link", async () => {
    const out = await asLink(r.token, async (c) => {
      const ok = await c.query<{ id: string; captured_by: string | null; recent: boolean; link: string }>(
        `insert into evidence (company_id, kind, capability_mode, captured_at, subject_table, subject_id, detail)
         values (app_company_id(), 'e_records_consent', 'simulated', now() - interval '30 days', 'project_contact', $1, $2)
         returning id, captured_by, captured_at > now() - interval '1 minute' as recent, detail ->> 'link_id' as link`,
        [r.owner.projectContactId, JSON.stringify({ link_id: link2.id })],
      );
      const audit = await c.query("select actor_user_id, actor_link_id::text from audit_event where table_name = 'evidence' and record_id = $1", [ok.rows[0]!.id]);
      return {
        row: ok.rows[0],
        audit: audit.rows,
        acceptance: await attempt(c, "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values (app_company_id(), 'quote_acceptance', 'simulated', 'estimate_version', $1)", [r.versionId]),
        manual: await attempt(c, "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values (app_company_id(), 'e_records_consent', 'manual', 'project_contact', $1)", [r.owner.projectContactId]),
        otherSubject: await attempt(c, "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values (app_company_id(), 'e_records_consent', 'simulated', 'project_contact', $1)", [r.versionId]),
        photo: await attempt(c, "insert into evidence (company_id, kind, capability_mode) values (app_company_id(), 'photo', 'live')"),
      };
    });
    expect(out.status === "live" && out.value).toMatchObject({
      row: { captured_by: null, recent: true, link: linkId },
      audit: [{ actor_user_id: null, actor_link_id: linkId }],
      acceptance: "42501",
      manual: "42501",
      otherSubject: "42501",
      photo: "42501",
    });
  });

  it("consent through one link, or recorded manually, does not open another link's files", async () => {
    // r.token's link has consent now (the test above committed it); link2 has none of its own.
    const contract = r.agreement.hashes.contract;
    expect((await publicLink(w, r.token, "GET", `/files/${contract}`)).status).toBe(200);
    const before = await publicLink(w, link2.token, "GET", `/files/${contract}`);
    expect([before.status, before.body.error]).toEqual([403, "consent_required"]);
    expect((await publicLink(w, link2.token, "POST", "/consent", {})).status).toBe(201);
    expect((await publicLink(w, link2.token, "GET", `/files/${contract}`)).status).toBe(200);
  });

  it("a link's signature names its own link, its key prefix and no acknowledgment; its stated time is now", async () => {
    const sign = (over: Record<string, string | null>) =>
      `insert into agreement_signature (company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, method, capability_mode,
         signed_at_stated, typed_name, link_id, idempotency_key, request_sha256, notice_acknowledged_at, created_xact)
       values (app_company_id(), '${r.agreement.id}', '${r.versionId}', '${r.owner.projectContactId}', '${r.agreement.hashes.contract}', '${r.agreement.hashes.notice}',
               'signing_page', 'simulated', now() - interval '3 days', 'Pat Example', ${over.link ?? "app_link_id()"}, ${over.key ?? "'link:' || app_link_id()::text || ':' || gen_random_uuid()::text"},
               '${"b".repeat(64)}', ${over.ack ?? "null"}, 0) returning signed_at_stated > now() - interval '1 minute' as now_stamped`;
    const out = await asLink(r.token, async (c) => ({
      otherLink: await attempt(c, sign({ link: `'${link2.id}'` })),
      noPrefix: await attempt(c, sign({ key: "'plain-key-12345'" })),
      ack: await attempt(c, sign({ ack: "now()" })),
      ok: (await c.query<{ now_stamped: boolean }>(sign({}))).rows[0]!.now_stamped,
    }));
    expect(out.status === "live" && out.value).toEqual({ otherLink: "42501", noPrefix: "42501", ack: "42501", ok: true });
  });

  it("a link revoked after its context was signed writes nothing more", async () => {
    const p = await approvedProject(w, false);
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const [d] = await queue(w, { purpose: "agreement", versionId: p.versionId, agreementId: ag.id, recipients: [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }], linkExpiresOn: await localDay(w, 2) });
    const token = tokenOf((await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {})).body);
    const id = (await w.pool.query("select link_id from delivery where id = $1", [d!.id])).rows[0].link_id;
    const out = await asLink(token, async (c) => {
      expect((await w.request(w.ownerA, "POST", `/api/links/${id}/revoke`, { reason: "Synthetic: revoked mid-request" })).status).toBe(200);
      return {
        consent: await attempt(c, "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values (app_company_id(), 'e_records_consent', 'simulated', 'project_contact', $1)", [p.owner.projectContactId]),
        signature: await attempt(
          c,
          `insert into agreement_signature (company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, method, capability_mode,
             signed_at_stated, typed_name, link_id, idempotency_key, request_sha256, created_xact)
           values (app_company_id(), $1, $2, $3, $4, $5, 'signing_page', 'simulated', now(), 'Pat', app_link_id(), 'link:' || app_link_id()::text || ':k-12345678', $6, 0)`,
          [ag.id, p.versionId, p.owner.projectContactId, ag.hashes.contract, ag.hashes.notice, "c".repeat(64)],
        ),
      };
    });
    expect(out.status === "live" && out.value).toEqual({ consent: "42501", signature: "42501" });
  });

  it("a link's audit rows name its link only, and every other table refuses its writes; a read-only session writes nothing", async () => {
    const out = await asLink(r.token, async (c) => ({
      auditNoLink: await attempt(c, "insert into audit_event (company_id, actor_user_id, action, table_name, record_id) values (app_company_id(), null, 'update', 'agreement', 'x')"),
      auditUser: await attempt(c, "insert into audit_event (company_id, actor_user_id, actor_link_id, action, table_name, record_id) values (app_company_id(), $1, null, 'update', 'agreement', 'x')", [w.ownerA.userId]),
      auditOwnLink: await attempt(c, "insert into audit_event (company_id, actor_link_id, action, table_name, record_id) values (app_company_id(), app_link_id(), 'update', 'agreement', 'x')"),
      company: await attempt(c, "update company set legal_name = 'Forged LLC'"),
      project: await attempt(c, "update project set next_action = 'forged' where id = $1", [r.projectId]),
      membership: await attempt(c, "insert into membership (company_id, user_id, role) values (app_company_id(), $1, 'crew')", [w.ownerB.userId]),
      agreement: await attempt(c, "update agreement set void_reason = 'x', state = 'voided' where id = $1", [r.agreement.id]),
      delivery: await attempt(c, "update delivery set status = 'suppressed', suppressed_reason = 'opted_out' where id = $1", [r.delivery.id]),
      version: await attempt(c, "update estimate_version set state = 'voided', state_reason = 'x' where id = $1", [r.versionId]),
      revoke: await attempt(c, "update signed_link set revoke_reason = 'x' where id = app_link_id()"),
    }));
    expect(out.status === "live" && out.value).toEqual({
      auditNoLink: "42501",
      auditUser: "42501",
      auditOwnLink: "no error",
      company: "42501",
      project: "42501",
      membership: "42501",
      agreement: "42501",
      delivery: "42501",
      version: "42501",
      revoke: "42501",
    });
    const readOnly = await asLink(
      r.token,
      (c) => attempt(c, "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values (app_company_id(), 'e_records_consent', 'simulated', 'project_contact', $1)", [r.owner.projectContactId]),
      true,
    );
    expect(readOnly).toEqual({ status: "live", link: { companyId: w.companyA, linkId }, value: "25006" });
    expect((await w.pool.query("select legal_name from company where id = $1", [w.companyA])).rows[0].legal_name).toBe("Synthetic Roofing LLC");
  });

  // F12 escape-6, defence in depth: even with TEMPORARY granted back, a temporary membership or pg_class changes nothing.
  it("with TEMPORARY granted to PUBLIC, a Crew session's temporary membership and pg_class still promote nothing", async () => {
    await w.pool.query(`grant temporary on database ${pg.escapeIdentifier(w.dbName)} to public`);
    try {
      // A fresh connection, so the grant is seen.
      const out = await withTenant(w.requests, { companyId: w.companyA, userId: w.crewA.userId }, async (c) => {
        await c.query("create temp table membership (company_id uuid, user_id text, revoked_at timestamptz, role member_role)");
        await c.query("insert into pg_temp.membership values ($1, $2, null, 'owner_admin')", [w.companyA, w.crewA.userId]);
        await c.query("create temp table pg_class (oid oid, relowner oid)");
        await c.query("insert into pg_temp.pg_class values ('public.membership'::regclass, (select oid from pg_roles where rolname = 'rooftec_app'))");
        return {
          member: (await c.query<{ ok: boolean }>("select is_active_member($1, array['owner_admin']::member_role[]) as ok", [w.companyA])).rows[0]!.ok,
          promote: await attempt(c, "update public.membership set role = 'owner_admin' where user_id = $1", [w.crewA.userId]),
        };
      });
      expect(out).toEqual({ member: false, promote: "42501" });
    } finally {
      await w.pool.query(`revoke temporary on database ${pg.escapeIdentifier(w.dbName)} from public`);
    }
    expect((await w.pool.query("select role from membership where id = $1", [w.crewA.membershipId])).rows[0].role).toBe("crew");
  });

  it("nothing one request leaves on a pooled connection reaches the next (DISCARD ALL)", async () => {
    const one = await oneConnectionPool(w, TEST_LOGIN_SECRET);
    try {
      const pid = await withTenant(one.pool, owner, async (c) => {
        await c.query("set default_transaction_isolation = 'serializable'");
        await c.query("set search_path = pg_catalog");
        await c.query("set statement_timeout = '7s'");
        await c.query("select set_config('app.link_id', $1, false)", [linkId]);
        return (await c.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]!.pid;
      });
      const next = await withTenant(one.pool, owner, async (c) => {
        const v = (await c.query<{ project_id: string; option_id: string }>("select project_id, option_id from estimate_version where id = $1", [r.versionId])).rows[0]!;
        await c.query("select lock_quote_chain($1, $2)", [v.project_id, v.option_id]);
        return {
          pid: (await c.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]!.pid,
          isolation: (await c.query("show transaction_isolation")).rows[0].transaction_isolation,
          defaultIsolation: (await c.query("show default_transaction_isolation")).rows[0].default_transaction_isolation,
          timeout: (await c.query("show statement_timeout")).rows[0].statement_timeout,
          projects: (await c.query<{ n: number }>("select count(*)::int as n from project")).rows[0]!.n,
        };
      });
      expect(next).toEqual({ pid, isolation: "read committed", defaultIsolation: "read committed", timeout: "0", projects: expect.any(Number) });
      expect(next.projects).toBeGreaterThan(0);
    } finally {
      await one.end();
    }
  });
});
