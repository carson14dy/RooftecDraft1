import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RULES_PACK } from "@rooftec/domain/server";

import { buildRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { withTenant } from "../../server/db";
import { erecordsConsent, localDay, oralNotice, prepareAgreement, rawAcceptAndRecord, rawClocks, rawExecutedCopy, rawExecuteMove, recordSignature, seedContact, sendAgreementSms, setS49 } from "./agreement-helpers";
import { prepareChange } from "./t15-api-helpers";
import { CASH, ODD_PRICES, addPrices, approved, oneSection, prepared, syntheticFull } from "./quote-helpers";

// A18: the settings store and custom prices (plan 1.4c). Synthetic data only. Runs against PostgreSQL with PostGIS (TEST_DATABASE_URL);
// the world uses synthetic settings that set CLK-10 (the database refuses an acceptance without it), and the stored custom prices go on top of them (seamSettingsFor).
describe.skipIf(!hasDatabase)("A18: the settings store", () => {
  let w: World;
  let gc: Member;
  let pm: Member;
  let salesGrant: Member;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a18") });
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a18@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a18@company-a.test");
    salesGrant = await w.addMember(w.companyA, "estimator", "sales-grant-a18@company-a.test");
    await w.pool.query("update membership set internal_cost_grant = true where id = $1", [salesGrant.membershipId]);
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const put = (m: Member, id: string, value: unknown) => w.request(m, "PUT", `/api/rates/${id}`, { value });
  const restore = (m: Member, id: string) => w.request(m, "POST", `/api/rates/${id}/restore`, {});
  const history = async (table: string, id: string) => (await w.pool.query(`select * from ${table} where company_id = $1 and constant_id = $2 order by seq`, [w.companyA, id])).rows;
  const baseCash = async (projectId: string) => (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/draft-quote`)).body.directRate.cash.baseKnownPart;

  it("role refusals: General contractor on a customer rate, Sales without the grant on a labor rate, Crew on every price", async () => {
    expect((await put(gc, "PRC-1", "380.00")).status).toBe(403);
    expect((await put(w.estimatorA, "LAB-1", "110.00")).status).toBe(403);
    for (const id of ["PRC-1", "PRC-2", "LAB-1", "LAB-2", "LAB-3", "LAB-4", "MAT-2"]) expect((await put(w.crewA, id, "1.00")).status, id).toBe(403);
    expect((await w.request(w.crewA, "GET", "/api/settings")).body.settings.every((s: { value?: unknown }) => !("value" in s))).toBe(true);
    expect(await history("custom_rate", "PRC-1")).toEqual([]);
  });

  it("General contractor, Sales and a Project manager are refused a custom LAB-2 or LAB-4; every role is refused MAT-2", async () => {
    for (const m of [gc, w.estimatorA, salesGrant, pm]) {
      expect((await put(m, "LAB-2", "6.00")).status).toBe(403);
      expect((await put(m, "LAB-4", { rise: "12.00", inclusive: true })).status).toBe(403);
    }
    for (const m of [w.ownerA, gc, pm, w.estimatorA, salesGrant, w.crewA]) expect((await put(m, "MAT-2", "30.0")).status).toBe(403);
    expect(await history("custom_rate", "MAT-2")).toEqual([]);
    // The database holds the same line for MAT-2 and for the Owner/Admin-only lines.
    await expect(w.pool.query("insert into custom_rate (company_id, constant_id, value_after, created_by) values ($1, 'MAT-2', '30.0', $2)", [w.companyA, w.ownerA.userId])).rejects.toThrow();
  });

  it("a custom price is used by a new draft and by no version already made; Restore the default brings the signed value back and keeps the history", async () => {
    const roof = await buildRoof(w, w.ownerA, "18 Custom Price Ave", oneSection("2500", "6.00"));
    expect(await baseCash(roof.projectId)).toBe("9250.00");
    const before = await prepared(w, w.ownerA, roof.projectId, { pricing: CASH });
    const frozen = async (id: string) => (await w.pool.query("select base_cents::text as base, snapshot_sha256 as sha from estimate_version where id = $1", [id])).rows[0];
    const beforeRow = await frozen(before.version.id);
    expect(beforeRow.base).toBe("925000");

    const set = await put(w.ownerA, "PRC-1", "385.00");
    expect(set.status, JSON.stringify(set.body)).toBe(201);
    expect(set.body).toMatchObject({ id: "PRC-1", source: "custom", value: "385.00", signedValue: "370.00" });
    expect(await baseCash(roof.projectId)).toBe("9625.00");
    expect(await frozen(before.version.id)).toEqual(beforeRow);
    const after = await prepared(w, w.ownerA, roof.projectId, { pricing: CASH });
    expect((await frozen(after.version.id)).base).toBe("962500");

    const back = await restore(w.ownerA, "PRC-1");
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ source: "signed", value: "370.00" });
    expect(await baseCash(roof.projectId)).toBe("9250.00");
    expect(await frozen(after.version.id)).toMatchObject({ base: "962500" });
    expect((await restore(w.ownerA, "PRC-1")).status).toBe(409);
    const rows = await history("custom_rate", "PRC-1");
    expect(rows.map((r) => [r.value_before, r.value_after])).toEqual([["370.00", "385.00"], ["385.00", null]]);
    expect(rows.every((r) => r.created_by === w.ownerA.userId && r.source === "typed" && r.created_at)).toBe(true);
    await expect(w.pool.query("update custom_rate set value_after = '1.00'")).rejects.toThrow(/append-only/);
    await expect(w.pool.query("truncate custom_rate")).rejects.toThrow(/append-only/);
  });

  it("Sales with the grant changes a labor rate; a role with the Customer amounts level changes a customer rate; Sales without it is refused", async () => {
    expect((await put(salesGrant, "LAB-1", "105.00")).status).toBe(201);
    expect((await put(pm, "PRC-2", "430.00")).status).toBe(201);
    // A customer rate is company-wide; Sales hold customer amounts only on their own jobs (A15), so they are refused it.
    expect((await put(w.estimatorA, "PRC-2", "431.00")).status).toBe(403);
    expect((await w.request(w.ownerA, "GET", "/api/company/rates")).body).toMatchObject({ laborPerSquare: "105.00", baseInsurancePerSquare: "430.00" });
    await restore(w.ownerA, "LAB-1");
    await restore(w.ownerA, "PRC-2");
  });

  it("a custom LAB-2 set by the Owner moves the pitch add-on on a new draft and on no version already made", async () => {
    const roof = await buildRoof(w, w.ownerA, "18 Pitch Step Ave", oneSection("2500", "6.00"));
    const draft = async () => JSON.stringify((await w.request(w.ownerA, "GET", `/api/projects/${roof.projectId}/draft-quote`)).body.sections);
    const v = await prepared(w, w.ownerA, roof.projectId, { pricing: CASH });
    const sha = async (id: string) => (await w.pool.query("select snapshot_sha256 as s from estimate_version where id = $1", [id])).rows[0].s;
    const draftBefore = await draft();
    const shaBefore = await sha(v.version.id);
    const set = await put(w.ownerA, "LAB-2", "6.00");
    expect(set.status, JSON.stringify(set.body)).toBe(201);
    expect(await draft()).not.toBe(draftBefore);
    expect(await sha(v.version.id)).toBe(shaBefore);
    expect((await restore(w.ownerA, "LAB-2")).status).toBe(200);
    expect(await draft()).toBe(draftBefore);
  });

  it("the General contractor changes a labor price line but not a customer rate; Crew sees no custom marker (1.4c)", async () => {
    expect((await put(gc, "LAB-1", "104.00")).status).toBe(201);
    expect((await put(gc, "PRC-1", "380.00")).status).toBe(403);
    const asGc = (await w.request(gc, "GET", "/api/settings")).body.settings;
    expect(asGc.find((x: { id: string }) => x.id === "LAB-1")).toMatchObject({ source: "custom", value: "104.00" });
    expect(asGc.find((x: { id: string }) => x.id === "PRC-1")).toMatchObject({ source: "signed", word: "Set" });
    expect("value" in asGc.find((x: { id: string }) => x.id === "PRC-1")).toBe(false);
    // Sales and the Project manager read LAB-2 and LAB-4 but do not set them.
    expect((await w.request(pm, "GET", "/api/settings")).body.settings.find((x: { id: string }) => x.id === "LAB-2")).toMatchObject({ value: "7.00" });
    const asCrew = (await w.request(w.crewA, "GET", "/api/settings")).body.settings;
    expect(asCrew.find((x: { id: string }) => x.id === "LAB-1")).toMatchObject({ source: "signed", word: "Set" });
    expect(asCrew.some((x: { source: string }) => x.source === "custom")).toBe(false);
    await restore(w.ownerA, "LAB-1");
  });

  it("a custom price is a positive amount in canonical form, and LAB-4 must be above LAB-2", async () => {
    for (const bad of ["0", "0.00", "-5.00", "007.00", "05", "385.001", ""]) expect((await put(w.ownerA, "PRC-1", bad)).status, bad).toBe(400);
    expect((await put(w.ownerA, "LAB-4", { rise: "7.00", inclusive: true })).status).toBe(400);
    expect((await put(w.ownerA, "LAB-4", { rise: "25.00", inclusive: true })).status).toBe(400);
    expect((await put(w.ownerA, "LAB-4", { rise: "06.00", inclusive: true })).status).toBe(400);
    expect((await put(w.ownerA, "LAB-4", { rise: "12.00", inclusive: true })).status).toBe(201);
    expect((await put(w.ownerA, "LAB-2", "12.00")).status).toBe(400); // LAB-2 may not reach the custom LAB-4
    await restore(w.ownerA, "LAB-4");
  });

  it("a change order prices with its accepted root's frozen settings, not a custom price set after acceptance", async () => {
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    const built = await buildRoof(w, w.ownerA, "18 Frozen Root Ave", oneSection("2200", "6.00"));
    const owner = await seedContact(w, w.companyA, built.projectId, "Pat Frozen", "owner");
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    await approved(w, w.ownerA, v.version.id);
    const agreement = await prepareAgreement(w, v.version.id, [{ projectContactId: owner.projectContactId }]);
    await erecordsConsent(w, owner, built.projectId, "sms");
    await sendAgreementSms(w, { versionId: v.version.id, agreementId: agreement.id, contact: owner, linkExpiresOn: await localDay(w, 7) });
    const sig = await recordSignature(w, agreement, owner);
    await oralNotice(w, agreement.id, sig.body.agreement.revision);
    // Executed in raw SQL, as the t15 tests do.
    await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, async (c) => {
      await rawExecuteMove(c, agreement.id, await rawAcceptAndRecord(c, { versionId: v.version.id, agreementId: agreement.id }));
      await rawClocks(c, agreement.id, RULES_PACK);
      await rawExecutedCopy(c, { projectId: built.projectId, versionId: v.version.id, agreementId: agreement.id, projectContactId: owner.projectContactId });
    });
    const total = async (id: string) => (await w.pool.query("select total_cents::text as t from estimate_version where id = $1", [id])).rows[0].t;
    expect(await total(v.version.id)).toBe("814000"); // 22.00 squares at the signed $370

    expect((await put(w.ownerA, "PRC-1", "385.00")).status).toBe(201);
    // The Quote page of a job with an executed agreement reports from the root's frozen settings, as the change order prices.
    expect((await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/quote`)).status).toBe(200);
    expect(await baseCash(built.projectId)).toBe("8470.00"); // a new draft reads the custom price
    const change = await prepareChange(w, w.ownerA, built.projectId, { pricing: CASH, kind: "scope", total: undefined, lines: [] });
    expect(change.status, JSON.stringify(change.body)).toBe(201);
    expect(await total(change.body.version.id)).toBe("814000"); // the change uses the root's frozen rate: no delta from the new price
    await restore(w.ownerA, "PRC-1");
  });

  it("an unset line with no custom price stays unknown: LAB-4 reads unknown and a bad value is refused", async () => {
    const list = (await w.request(w.ownerA, "GET", "/api/settings")).body.settings;
    expect(list.find((s: { id: string }) => s.id === "LAB-4")).toMatchObject({ word: "Unknown", source: "unknown", value: null });
    expect((await put(w.ownerA, "PRC-1", "abc")).status).toBe(400);
    expect((await put(w.ownerA, "PRC-1", "-5")).status).toBe(400);
  });

  it("typed settings: only the Owner or an Admin, only an Owner-set line the page leaves unset, with history", async () => {
    const type = (m: Member, id: string, value: unknown) => w.request(m, "PUT", `/api/settings/${id}`, { value });
    expect((await type(pm, "PRC-3", "25.00")).status).toBe(403);
    expect((await type(w.estimatorA, "PRC-3", "25.00")).status).toBe(403);
    expect((await type(w.ownerA, "LAB-1", "1.00")).status).toBe(400); // a price line goes through /api/rates
    expect((await type(w.ownerA, "CLK-1", "x")).status).toBe(409); // a signed line wins
    expect((await type(w.ownerA, "MAT-1", "x")).status).toBe(409);
    expect((await type(w.ownerA, "PRC-5", "10")).status).toBe(403); // CPA line
    expect((await type(w.ownerA, "CLK-6", "5")).status).toBe(403); // counsel line
    expect((await type(w.ownerA, "PRC-1", "1.00")).status).toBe(400); // a price line goes through /api/rates
    expect((await type(w.ownerA, "PRC-6", "100")).status).toBe(400); // PRC-9: a margin of 100% or more
    const set = await type(w.ownerA, "PRC-3", "25.00");
    expect(set.status, JSON.stringify(set.body)).toBe(201);
    expect(set.body).toMatchObject({ word: "Set", source: "typed", value: "25.00" });
    expect((await type(w.ownerA, "PRC-3", "30.00")).status).toBe(201);
    // A typed value on a line nothing reads yet is stored and flagged, and the line keeps its own word.
    const stored = await type(w.ownerA, "PRM-1", "365");
    expect(stored.body).toMatchObject({ word: "Unknown", source: "typed", storedNotRead: true });
    expect((await type(w.ownerA, "PRC-3", null)).status).toBe(201);
    const rows = await history("setting_value", "PRC-3");
    expect(rows.map((r) => r.value)).toEqual(["25.00", "30.00", null]);
    expect(rows.every((r) => r.created_by === w.ownerA.userId)).toBe(true);
    const list = (await w.request(w.ownerA, "GET", "/api/settings")).body;
    expect(list.settings.find((s: { id: string }) => s.id === "PRC-3")).toMatchObject({ word: "Unknown", value: null });
    expect(list.settings.find((s: { id: string }) => s.id === "MNY-8").word).toBe("Off");
    expect(list.companyValues).toEqual({ lienDays: null, laborWarrantyYears: null });
    expect((await w.request(pm, "GET", "/api/settings")).body.companyValues).toBeUndefined();
    // Customer-money typed lines show to no role without customer amounts; non-money typed lines show to every reader.
    expect((await type(w.ownerA, "PRC-3", "25.00")).status).toBe(201);
    const asGc = (await w.request(gc, "GET", "/api/settings")).body.settings;
    const prc3 = asGc.find((x: { id: string }) => x.id === "PRC-3");
    expect(prc3).toMatchObject({ source: "signed", word: "Unknown" });
    expect("value" in prc3 || "storedNotRead" in prc3).toBe(false);
    expect((await w.request(w.crewA, "GET", "/api/settings")).body.settings.find((x: { id: string }) => x.id === "PRC-3")).toMatchObject({ source: "signed" });
    expect(asGc.find((x: { id: string }) => x.id === "PRM-1")).toMatchObject({ source: "typed", storedNotRead: true });
    await type(w.ownerA, "PRC-3", null);
    await expect(w.pool.query("delete from setting_value")).rejects.toThrow(/append-only/);
  });
});
