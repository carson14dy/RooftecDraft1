import { spawnSync } from "node:child_process";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  approvedProject,
  erecordsConsent,
  execute,
  expireLink,
  localDay,
  prepareAgreement,
  publicLink,
  queue,
  readyToExecute,
  seedContact,
  setS49,
  sha256,
  tokenOf,
} from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, fixture, flat, key, pdfText, syntheticFull } from "./quote-helpers";

// The customer's public link (T13; FX15-f, line 5, C.2): the token travels only in the X-Rooftec-Link header and the
// URL fragment, is stored only as its SHA-256, and opens only its own audience's files under its own signed context.

const FX15 = fixture<{ cases: Array<{ id: string; expect: Record<string, unknown> }> }>("fx15-communications.json");
const expected = (id: string) => FX15.cases.find((c) => c.id === id)!.expect as { status: number; code: string };

describe.skipIf(!hasDatabase)("T13: the public link", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13pl") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  it("line 5: the handoff's log row holds who, when, the version, the file hashes, the link and the redacted text; the token is nowhere", async () => {
    const r = await readyToExecute(w);
    const { rows } = await w.pool.query(
      "select handed_by, handed_at is not null as handed, version_id, files, link_id, message_text, message_sha256, recipient_snapshot from delivery where id = $1",
      [r.delivery.id],
    );
    const row = rows[0];
    expect(row).toMatchObject({ handed_by: w.ownerA.userId, handed: true, version_id: r.versionId });
    expect(row.files).toEqual([{ kind: "contract", sha256: r.agreement.hashes.contract }, { kind: "notice", sha256: r.agreement.hashes.notice }]);
    expect(row.link_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(row.message_text).toContain("[link]");
    expect(row.message_text).not.toContain(r.token);
    expect(row.message_sha256).toBe(sha256(row.message_text));
    // A full flow: consent, a simulated signature, execution.
    expect((await publicLink(w, r.token, "POST", "/consent", {})).status).toBe(201);
    expect((await publicLink(w, r.token, "POST", "/sign", { typedName: "Pat Example", shownDocumentSha256: r.agreement.hashes.contract, idempotencyKey: key("s") })).status).toBe(201);
    expect((await execute(w, r.agreement, r.owner)).status).toBe(200);
    // The token is in no column of any table, no audit row, and not in pg_dump; its hash only in signed_link.
    const { rows: tables } = await w.pool.query<{ t: string }>("select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'");
    const hash = sha256(r.token);
    for (const { t } of tables) {
      const found = (await w.pool.query(`select count(*)::int as n from "${t}" x where x::text like '%' || $1 || '%'`, [r.token])).rows[0].n;
      expect(found, t).toBe(0);
      if (t !== "signed_link") expect((await w.pool.query(`select count(*)::int as n from "${t}" x where x::text like '%' || $1 || '%'`, [hash])).rows[0].n, `${t} (hash)`).toBe(0);
    }
    // PG_DUMP may be a command line, not a file (CI: "docker exec pg pg_dump"), so it runs through the shell as the T9 tests do.
    const dumped = spawnSync("sh", ["-c", `${process.env.PG_DUMP ?? "pg_dump"} --no-owner --data-only --dbname='${w.dbUrl}'`], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    expect(dumped.status, dumped.stderr).toBe(0);
    const dump = dumped.stdout;
    expect(dump.length).toBeGreaterThan(1000);
    expect(dump.includes(r.token)).toBe(false);
  });

  it("answers 404 link_unavailable for no token or an unknown one, with no-store, no-referrer and noindex", async () => {
    for (const token of [null, "short", "A".repeat(43)]) {
      const res = await publicLink(w, token, "GET");
      expect(res.status, String(token)).toBe(404);
      expect(res.body.error).toBe("link_unavailable");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("referrer-policy")).toBe("no-referrer");
      expect(res.headers.get("x-robots-tag")).toBe("noindex");
    }
  });

  it("shows a review link's S49 block, property and files with full hashes; files open only after this link's consent (C.2: no cost)", async () => {
    const r = await readyToExecute(w);
    const page = await publicLink(w, r.token, "GET");
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(page.body).toMatchObject({
      purpose: "review_and_sign",
      simulated: true,
      contractor: { legalName: "Synthetic Roofing LLC", cityLicenseNo: "not set", exciseLicenseNo: "not set" },
      consented: false,
      wording: "pending counsel",
    });
    expect(page.body.files.map((f: { kind: string; sha256: string }) => `${f.kind}:${f.sha256}`)).toEqual([`contract:${r.agreement.hashes.contract}`, `notice:${r.agreement.hashes.notice}`]);
    expect(page.headers.get("cache-control")).toBe("no-store");
    const before = await publicLink(w, r.token, "GET", `/files/${r.agreement.hashes.contract}`);
    expect(before.status).toBe(403);
    expect(before.body.error).toBe("consent_required");
    // A manual consent for the same contact does not open this link's files: only this link's own consent does.
    expect((await publicLink(w, r.token, "POST", "/consent", {})).status).toBe(201);
    expect((await publicLink(w, r.token, "POST", "/consent", {})).status).toBe(200);
    const file = await publicLink(w, r.token, "GET", `/files/${r.agreement.hashes.contract}`);
    expect(file.status).toBe(200);
    expect(sha256(file.bytes)).toBe(r.agreement.hashes.contract);
    expect(file.headers.get("content-type")).toBe("application/pdf");
    // C.2: no internal cost in the JSON or the bytes.
    const text = `${JSON.stringify(page.body)} ${flat(pdfText(file.bytes))}`;
    for (const price of Object.values(ODD_PRICES).map((x) => x.price)) expect(text.includes(price), price).toBe(false);
    for (const k of ["labor", "materials", "directCost", "margin", "overhead", "floor"]) expect(text.toLowerCase()).not.toContain(`"${k.toLowerCase()}"`);
    // FX15-f3: a file the link was not issued with.
    const unbound = await publicLink(w, r.token, "GET", `/files/${"e".repeat(64)}`);
    expect([unbound.status, unbound.body.error]).toEqual([expected("FX15-f3").status, expected("FX15-f3").code]);
    // A body over 4 kB is refused.
    const big = await publicLink(w, r.token, "POST", "/sign", { typedName: "x".repeat(5000) });
    expect(big.status).toBe(413);
  });

  it("FX15-f5: the link's audience signs, whatever the body names; the signature is simulated and moves nothing", async () => {
    const p = await approvedProject(w, false);
    const other = await seedContact(w, w.companyA, p.projectId, "Sam Cosigner", "signer");
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }, { projectContactId: other.projectContactId, relationship: "co_owner" }]);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const [d] = await queue(w, {
      purpose: "agreement",
      versionId: p.versionId,
      agreementId: agreement.id,
      recipients: [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 3),
    });
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    const token = tokenOf(h.body);
    expect((await publicLink(w, token, "POST", "/sign", { typedName: "Pat", shownDocumentSha256: agreement.hashes.contract, idempotencyKey: key("s") })).body.error).toBe("consent_required");
    expect((await publicLink(w, token, "POST", "/consent", {})).status).toBe(201);
    const mismatch = await publicLink(w, token, "POST", "/sign", { typedName: "Pat", shownDocumentSha256: agreement.hashes.notice, idempotencyKey: key("s") });
    expect([mismatch.status, mismatch.body.error]).toEqual([409, "document_mismatch"]);
    const s = await publicLink(w, token, "POST", "/sign", {
      typedName: "Pat Example",
      shownDocumentSha256: agreement.hashes.contract,
      idempotencyKey: key("s"),
      projectContactId: other.projectContactId,
      signerId: other.projectContactId,
    });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    expect(s.body).toMatchObject({ recorded: "simulated", counts: false, message: "Recorded as a simulated signature. It does not sign the agreement." });
    const { rows } = await w.pool.query("select project_contact_id, capability_mode, method, recorded_by, link_id, signed_at_stated <= now() as stamped from agreement_signature where id = $1", [s.body.signatureId]);
    expect(rows[0]).toMatchObject({ project_contact_id: p.owner.projectContactId, capability_mode: "simulated", method: "signing_page", recorded_by: null, stamped: true });
    const page = (await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/agreement`)).body.agreement;
    expect(page.state).toBe("approved");
    expect(page.version.state).toBe("approved");
    // FX15-f6: a voided agreement closes the link.
    expect((await w.request(w.ownerA, "POST", `/api/agreements/${agreement.id}/void`, { reason: "Synthetic", revision: page.revision })).status).toBe(200);
    const closed = await publicLink(w, token, "GET");
    expect([closed.status, closed.body.error]).toEqual([expected("FX15-f6").status, expected("FX15-f6").code]);
  });

  it("FX15-f1, f2: an expired link answers 410 link_expired and a revoked one 410 link_revoked (revoked wins)", async () => {
    const r = await readyToExecute(w);
    const linkId = (await w.pool.query("select link_id from delivery where id = $1", [r.delivery.id])).rows[0].link_id;
    await expireLink(w, linkId);
    const expired = await publicLink(w, r.token, "GET");
    expect([expired.status, expired.body.error]).toEqual([expected("FX15-f1").status, expected("FX15-f1").code]);
    expect((await w.request(w.estimatorA, "POST", `/api/links/${linkId}/revoke`, { reason: "x" })).status).toBe(403);
    const revoke = await w.request(w.ownerA, "POST", `/api/links/${linkId}/revoke`, { reason: "Synthetic: sent to the wrong number" });
    expect(revoke.status, JSON.stringify(revoke.body)).toBe(200);
    expect((await w.request(w.ownerA, "POST", `/api/links/${linkId}/revoke`, { reason: "again" })).body.error).toBe("already_revoked");
    const revoked = await publicLink(w, r.token, "POST", "/consent", {});
    expect([revoked.status, revoked.body.error]).toEqual([expected("FX15-f2").status, expected("FX15-f2").code]);
    const log = (await w.request(w.ownerA, "GET", `/api/projects/${r.projectId}/deliveries`)).body.deliveries;
    const entry = log.find((d: { id: string }) => d.id === r.delivery.id);
    expect(entry.link).toMatchObject({ revoked: true });
    expect(JSON.stringify(log)).not.toContain(r.token);
    expect(JSON.stringify(log)).not.toContain(sha256(r.token));
    expect(entry.recipient).toMatch(/^phone ending \d{4}$/);
  });

  // Review F13: an executed or cancelled agreement's signing link still offered consent and a typed name, which the
  // database then refused as late_signature. It now answers 410 link_closed on every route, writes nothing, and the
  // executed copy's documents link still opens.
  it("closes the signing link once the agreement is executed, and after its cancellation; the executed copy's link still opens", async () => {
    const r = await readyToExecute(w);
    const open = await publicLink(w, r.token, "GET");
    expect([open.status, open.body.purpose]).toEqual([200, "review_and_sign"]);
    const contract = (open.body.files as Array<{ kind: string; sha256: string }>).find((f) => f.kind === "contract")!.sha256;
    const ran = await execute(w, r.agreement, r.owner, {
      executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "sms_carson_phone", contactPointId: r.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 7),
    });
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const copy = (await w.pool.query("select id from delivery where agreement_id = $1 and purpose = 'executed_copy'", [r.agreement.id])).rows[0].id as string;
    const handed = await w.request(w.ownerA, "POST", `/api/deliveries/${copy}/handoff`, {});
    expect([handed.status, handed.body.status], JSON.stringify(handed.body)).toEqual([200, "handed"]);
    const copyToken = tokenOf(handed.body);
    const counts = async () =>
      (
        await w.pool.query(
          `select (select count(*)::int from evidence where kind = 'e_records_consent' and subject_id = $1) as consents,
                  (select count(*)::int from agreement_signature where agreement_id = $2 and capability_mode = 'simulated') as simulated`,
          [r.owner.projectContactId, r.agreement.id],
        )
      ).rows[0];
    const before = await counts();
    const sign = { typedName: "Pat Example", shownDocumentSha256: contract, idempotencyKey: key("sign") };
    const closedEverywhere = async () => {
      const answers = [
        await publicLink(w, r.token, "GET"),
        await publicLink(w, r.token, "GET", `/files/${contract}`),
        await publicLink(w, r.token, "POST", "/consent", {}),
        await publicLink(w, r.token, "POST", "/sign", sign),
      ];
      expect(answers.map((a) => [a.status, a.body?.error])).toEqual(Array(4).fill([410, "link_closed"]));
      const page = await publicLink(w, copyToken, "GET");
      expect([page.status, page.body?.purpose], JSON.stringify(page.body)).toEqual([200, "documents"]);
    };
    await closedEverywhere();
    const cancelled = await w.request(w.ownerA, "POST", `/api/agreements/${r.agreement.id}/cancellation`, {
      customerSentAt: new Date(Date.now() - 600_000).toISOString(),
      receivedAt: new Date(Date.now() - 300_000).toISOString(),
      method: "hand_delivery",
      revision: ran.body.agreement.revision,
    });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    await closedEverywhere();
    expect(await counts()).toEqual(before);
  });

  // F-D (Carson-delegated, 2026-11-07): link reads are left to the public routes for the pilot (no link role, no
  // restrictive policies), so the routes themselves keep a link to its own project inside one company.
  it("F-D: in one company, a link for project 1 shows only project 1; project 2's file answers wrong_audience and its contract document_mismatch", async () => {
    const one = await approvedProject(w, false);
    const two = await approvedProject(w, false);
    const agreementOne = await prepareAgreement(w, one.versionId, [{ projectContactId: one.owner.projectContactId }]);
    const agreementTwo = await prepareAgreement(w, two.versionId, [{ projectContactId: two.owner.projectContactId }]);
    await erecordsConsent(w, one.owner, one.projectId, "sms");
    const [d] = await queue(w, {
      purpose: "agreement",
      versionId: one.versionId,
      agreementId: agreementOne.id,
      recipients: [{ projectContactId: one.owner.projectContactId, channel: "sms_carson_phone", contactPointId: one.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 3),
    });
    const token = tokenOf((await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {})).body);
    const address = async (projectId: string) =>
      (await w.pool.query<{ a: string }>("select pr.address_line as a from project p join property pr on pr.id = p.property_id where p.id = $1", [projectId])).rows[0]!.a;
    const [addressOne, addressTwo] = [await address(one.projectId), await address(two.projectId)];
    expect(addressOne).not.toBe(addressTwo);
    const quoteTwo = (await w.pool.query<{ s: string }>("select document_sha256 as s from estimate_version where id = $1", [two.versionId])).rows[0]!.s;

    const page = await publicLink(w, token, "GET");
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(page.body.property).toContain(addressOne);
    const shown = JSON.stringify(page.body);
    for (const leak of [addressTwo, quoteTwo, agreementTwo.hashes.contract, agreementTwo.hashes.notice, two.owner.name, two.owner.phone, two.owner.email]) expect(shown).not.toContain(leak);
    expect(page.body.files.map((f: { sha256: string }) => f.sha256)).toEqual([agreementOne.hashes.contract, agreementOne.hashes.notice]);

    expect((await publicLink(w, token, "POST", "/consent", {})).status).toBe(201);
    for (const sha of [quoteTwo, agreementTwo.hashes.contract, agreementTwo.hashes.notice]) {
      const file = await publicLink(w, token, "GET", `/files/${sha}`);
      expect([file.status, file.body?.error], sha).toEqual([403, "wrong_audience"]);
    }
    const sign = await publicLink(w, token, "POST", "/sign", { typedName: "Pat Example", shownDocumentSha256: agreementTwo.hashes.contract, idempotencyKey: key("s") });
    expect([sign.status, sign.body.error]).toEqual([409, "document_mismatch"]);
    const { rows } = await w.pool.query("select count(*)::int as n from agreement_signature where agreement_id = any($1)", [[agreementOne.id, agreementTwo.id]]);
    expect(rows[0].n).toBe(0);
  });

  it("FX15-f4: a documents link (a quote) cannot consent or sign; company B's link reads only B", async () => {
    const p = await approvedProject(w, false);
    await erecordsConsent(w, p.owner, p.projectId, "email");
    const [d] = await queue(w, {
      purpose: "quote",
      versionId: p.versionId,
      recipients: [{ projectContactId: p.owner.projectContactId, channel: "email_carson_mailbox", contactPointId: p.owner.emailPointId }],
      linkExpiresOn: await localDay(w, 3),
    });
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {});
    expect(h.body.status, JSON.stringify(h.body)).toBe("handed");
    expect(h.body.uri).toMatch(/^mailto:/);
    const token = tokenOf(h.body);
    const page = await publicLink(w, token, "GET");
    expect(page.body).toMatchObject({ purpose: "documents", simulated: false });
    expect(page.body.files).toHaveLength(1);
    // A documents link's file opens without a consent step; a sign or consent is the wrong purpose.
    expect((await publicLink(w, token, "GET", `/files/${page.body.files[0].sha256}`)).status).toBe(200);
    for (const path of ["/sign", "/consent"]) {
      const r = await publicLink(w, token, "POST", path, { typedName: "x", shownDocumentSha256: "a".repeat(64), idempotencyKey: key("s") });
      expect([r.status, r.body.error], path).toEqual([expected("FX15-f4").status, expected("FX15-f4").code]);
    }
    // Company B: its own S49, project, consent and quote link.
    await addPrices(w, w.ownerB, ODD_PRICES);
    await setS49(w, w.ownerB, { legalName: "Synthetic B Roofing LLC", legalAddress: "300 Example Rd, Sioux Falls, SD 57105" });
    const b = await approvedProject(w, false, w.ownerB);
    await erecordsConsent(w, b.owner, b.projectId, "email", w.ownerB);
    const [bd] = await queue(
      w,
      { purpose: "quote", versionId: b.versionId, recipients: [{ projectContactId: b.owner.projectContactId, channel: "email_carson_mailbox", contactPointId: b.owner.emailPointId }], linkExpiresOn: await localDay(w, 3) },
      w.ownerB,
    );
    const bh = await w.request(w.ownerB, "POST", `/api/deliveries/${bd!.id}/handoff`, {});
    const bToken = tokenOf(bh.body);
    const bPage = await publicLink(w, bToken, "GET");
    expect(bPage.body.contractor.legalName).toBe("Synthetic B Roofing LLC");
    expect(JSON.stringify(bPage.body)).not.toContain("Synthetic Roofing LLC\"");
    // B's token never opens A's file, and A's never opens B's.
    expect((await publicLink(w, bToken, "GET", `/files/${page.body.files[0].sha256}`)).status).toBe(403);
    expect((await publicLink(w, token, "GET", `/files/${bPage.body.files[0].sha256}`)).status).toBe(403);
  });
});
