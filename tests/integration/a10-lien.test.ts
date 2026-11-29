import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { HttpError } from "../../server/authorize";
import { lienView, recordMaterialDay, recordWorkDay } from "../../server/lien";
import { attemptWithMessage, backdateExecution, sha256 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, type ExecutedAgreement } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// A10 (plan 1.4f, Carson 2026-11-17): the lien deadline is 120 days after the later of the last work day and the last
// material delivery recorded on the job. A callback, a warranty visit, a return, a credit and a pick-up never move it; with
// one date recorded the reader counts from that one; with neither it reads "unknown"; and until the Owner accepts the 120
// days once the deadline reads "unknown" on every job. Function level, on the request role. Synthetic values only.

const NOT_ACCEPTED = { days: null, coversThrough: "2028-12-31" };
type Kind = "delivery" | "return" | "credit" | "pickup";
type WorkKind = "work" | "callback" | "warranty_visit";

describe.skipIf(!hasDatabase)("A10: the lien reader counts the later of the last work day and the last material delivery", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentsWorld("a10lien");
  });
  afterAll(async () => w?.close?.());

  const sql = async (text: string, params: unknown[]) => (await w.pool.query(text, params)).rows[0].d as string;
  const today = (ea: ExecutedAgreement, plus = 0) => sql("select to_char(((now() at time zone $1)::date) + $2::int,'YYYY-MM-DD') d", [ea.timeZone, plus]);
  const work = (ea: ExecutedAgreement, day: string, kind: WorkKind = "work", correctsId: string | null = null) =>
    asMember(w, w.ownerA, (c: pg.PoolClient) => recordWorkDay(c, ea.agreementId, { day: day as never, kind, correctsId, note: null, key: key("wd"), requestSha256: sha256(`${day}|${kind}|${correctsId}`) }, NOT_ACCEPTED));
  const material = (ea: ExecutedAgreement, day: string, kind: Kind = "delivery", correctsId: string | null = null) =>
    asMember(w, w.ownerA, (c: pg.PoolClient) => recordMaterialDay(c, ea.agreementId, { day: day as never, kind, correctsId, note: null, key: key("md"), requestSha256: sha256(`${day}|${kind}|${correctsId}`) }, NOT_ACCEPTED));
  const view = (ea: ExecutedAgreement) => asMember(w, w.ownerA, (c: pg.PoolClient) => lienView(c, ea.agreementId, NOT_ACCEPTED));
  const aged = async () => {
    const ea = await executedAgreement(w);
    await backdateExecution(w, ea.agreementId, 20);
    return ea;
  };
  const refused = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      expect(e).toBeInstanceOf(HttpError);
      return e as HttpError;
    }
    throw new Error("expected a refusal");
  };

  // The one accepted setting is the company's, so it is set once, in the test that proves the setting; the tests before it
  // run with the 120 days not accepted and the tests after it with them accepted.
  it("until the Owner accepts the 120 days the deadline reads unknown, whatever dates are recorded; the dates still show", async () => {
    const ea = await aged();
    await work(ea, await today(ea, -5));
    const r = await material(ea, await today(ea, -2));
    expect(r.lien.lastWorkDay).toEqual({ known: true, value: await today(ea, -5) });
    expect(r.lien.lastMaterialDay).toEqual({ known: true, value: await today(ea, -2) });
    expect(r.lien.lienBasis).toBe("material_delivery");
    expect(r.lien.lienDeadline).toEqual({ known: false, reason: "lien days not yet accepted in Settings (CLK-9)" });
    expect(r.lien.lienDays).toMatchObject({ days: null, acceptedAt: null, acceptedBy: null });
  });

  it("with neither date recorded the deadline reads unknown and names why", async () => {
    const ea = await aged();
    const v = await view(ea);
    expect(v.lienBasis).toBeNull();
    expect(v.lastWorkDay.known).toBe(false);
    expect(v.lastMaterialDay).toEqual({ known: false, reason: "no material delivery recorded" });
    expect(v.lienDeadline).toEqual({ known: false, reason: "no work day or material delivery recorded" });
    // a return and a callback alone are still neither date
    await material(ea, await today(ea, -3), "return");
    await work(ea, await today(ea, -4), "callback");
    expect((await view(ea)).lienDeadline).toEqual({ known: false, reason: "no work day or material delivery recorded" });
  });

  it("the stored setting: accepted once, by the Owner, recording who and when; it never changes after", async () => {
    const accept = (m = w.ownerA) => asMember(w, m, (c) => c.query("update company set lien_days = 120 where id = app_company_id()"));
    // Crew and an Estimator are refused in SQL by a role check (the company guard of 013 fires first; the lien guard repeats the check)
    for (const m of [w.crewA, w.estimatorA]) {
      expect(await asMember(w, m, (c) => attemptWithMessage(c, "update company set lien_days = 120 where id = app_company_id()", []))).toMatch(/^42501: only an active Owner\/Admin/);
    }
    const guard = (await w.pool.query<{ src: string }>("select prosrc as src from pg_proc where proname = 'company_lien_days_guard'")).rows[0]!.src;
    expect(guard).toContain("is_active_member(old.id, array['owner_admin']::member_role[])");
    expect((await w.pool.query("select lien_days from company where id = $1", [w.companyA])).rows[0].lien_days).toBeNull();
    await accept();
    const { rows } = await w.pool.query("select lien_days, lien_days_accepted_by, lien_days_accepted_at is not null as at from company where id = $1", [w.companyA]);
    expect(rows[0]).toMatchObject({ lien_days: 120, lien_days_accepted_by: w.ownerA.userId, at: true });
    // not again, not another value, not cleared
    for (const set of ["lien_days = 90", "lien_days = null", "lien_days_accepted_by = null"]) {
      expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, `update company set ${set} where id = app_company_id()`, [])), set).toMatch(/^(42501|23514):/);
    }
    // company B did not accept: its setting is still unset
    expect((await w.pool.query("select lien_days from company where id = $1", [w.companyB])).rows[0].lien_days).toBeNull();
  });

  it("T14-LIEN-1 at this level: a work day and no material delivery gives that day plus 120", async () => {
    const ea = await aged();
    await work(ea, await today(ea, -5));
    const v = await view(ea);
    expect(v.lienBasis).toBe("work_day");
    expect(v.lienDeadline).toEqual({ known: true, value: await today(ea, 115) });
    expect(v.lienDeadlineLabel).toBe("provisional - counsel");
    expect(v.lienDays.days).toBe(120);
  });

  it("a later material delivery moves the deadline, and the view says which date was used", async () => {
    const ea = await aged();
    await work(ea, await today(ea, -5));
    await material(ea, await today(ea, -2));
    const v = await view(ea);
    expect(v.lienBasis).toBe("material_delivery");
    expect(v.lienDeadline).toEqual({ known: true, value: await today(ea, 118) });
    // an earlier delivery does not move it back
    const earlier = await aged();
    await work(earlier, await today(earlier, -2));
    await material(earlier, await today(earlier, -6));
    expect((await view(earlier)).lienDeadline).toEqual({ known: true, value: await today(earlier, 118) });
    expect((await view(earlier)).lienBasis).toBe("work_day");
  });

  it("with only a material delivery recorded the reader counts from it", async () => {
    const ea = await aged();
    await material(ea, await today(ea, -4));
    const v = await view(ea);
    expect(v.lienBasis).toBe("material_delivery");
    expect(v.lienDeadline).toEqual({ known: true, value: await today(ea, 116) });
  });

  it("a return, a credit and a pick-up never move it", async () => {
    const ea = await aged();
    await work(ea, await today(ea, -8));
    await material(ea, await today(ea, -6));
    const before = (await view(ea)).lienDeadline;
    expect(before).toEqual({ known: true, value: await today(ea, 114) });
    for (const kind of ["return", "credit", "pickup"] as const) {
      await material(ea, await today(ea, -1), kind);
      expect((await view(ea)).lienDeadline, kind).toEqual(before);
    }
    expect((await view(ea)).materialDays.map((m) => m.kind).sort()).toEqual(["credit", "delivery", "pickup", "return"]);
  });

  it("a callback and a warranty visit never move it, however late they are recorded", async () => {
    const ea = await aged();
    await work(ea, await today(ea, -8));
    const before = (await view(ea)).lienDeadline;
    expect(before).toEqual({ known: true, value: await today(ea, 112) });
    for (const kind of ["callback", "warranty_visit"] as const) {
      await work(ea, await today(ea, -1), kind);
      expect((await view(ea)).lienDeadline, kind).toEqual(before);
    }
    const v = await view(ea);
    expect(v.lastWorkDay).toEqual({ known: true, value: await today(ea, -8) });
    expect(v.workDays.map((d) => d.kind).sort()).toEqual(["callback", "warranty_visit", "work"]);
  });

  it("a correction replaces a delivery day of the same kind only; the database is the backstop", async () => {
    const ea = await aged();
    const d = await material(ea, await today(ea, -2));
    const fix = await material(ea, await today(ea, -9), "delivery", d.materialDay.id);
    expect(fix.lien.lastMaterialDay).toEqual({ known: true, value: await today(ea, -9) });
    expect(fix.lien.materialDays.find((m) => m.id === d.materialDay.id)?.superseded).toBe(true);
    const again = await refused(material(ea, await today(ea, -7), "delivery", d.materialDay.id));
    expect([again.status, again.code]).toEqual([409, "already_corrected"]);
    // another kind cannot correct it (a return cannot erase a delivery)
    const e2 = await aged();
    const d2 = await material(e2, await today(e2, -2));
    const day3 = await today(e2, -3);
    expect((await refused(material(e2, day3, "return", d2.materialDay.id))).status).toBe(400);
    expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "insert into material_day (company_id, agreement_id, kind, occurred_on, corrects_id, idempotency_key, request_sha256, entered_by, entered_xact) values (app_company_id(), $1, 'return', $2, $3, $4, $5, app_user_id(), 0)", [e2.agreementId, day3, d2.materialDay.id, key("md"), "0".repeat(64)]))).toMatch(/^23514:/);
  });

  it("a material day needs an executed agreement, a day inside its span, and the Owner/Admin's hand", async () => {
    const ea = await aged();
    const outside = await refused(material(ea, await today(ea, 3)));
    expect([outside.status, outside.code]).toEqual([400, "invalid"]);
    const before = await refused(material(ea, await today(ea, -40)));
    expect(before.status).toBe(400);
    const yesterday = await today(ea, -1);
    for (const m of [w.crewA, w.estimatorA]) {
      expect(await asMember(w, m, (c) => attemptWithMessage(c, "insert into material_day (company_id, agreement_id, kind, occurred_on, idempotency_key, request_sha256, entered_by, entered_xact) values (app_company_id(), $1, 'delivery', $2, $3, $4, app_user_id(), 0)", [ea.agreementId, yesterday, key("md"), "0".repeat(64)]))).toMatch(/^42501:/);
    }
    // replay by key returns the stored row; the same key for another body is key_reused
    const k = key("md");
    const body = { day: (await today(ea, -2)) as never, kind: "delivery" as Kind, correctsId: null, note: null, key: k, requestSha256: sha256("same") };
    const a = await asMember(w, w.ownerA, (c) => recordMaterialDay(c, ea.agreementId, body, NOT_ACCEPTED));
    const b = await asMember(w, w.ownerA, (c) => recordMaterialDay(c, ea.agreementId, body, NOT_ACCEPTED));
    expect([a.replayed, b.replayed, b.materialDay.id]).toEqual([false, true, a.materialDay.id]);
    expect((await refused(asMember(w, w.ownerA, (c) => recordMaterialDay(c, ea.agreementId, { ...body, requestSha256: sha256("other") }, NOT_ACCEPTED)))).code).toBe("key_reused");
  });
});
