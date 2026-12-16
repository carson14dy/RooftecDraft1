import { createHash, randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { flat, pdfText } from "../pdf-text";
import { approvedProject, erecordsConsent, localDay } from "./agreement-helpers";
import { executedAt, paymentApiWorld } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { CASH, accept, approve, key, oneSection, prepare, prepared } from "./quote-helpers";
import { preparedChange } from "./t15-api-helpers";
import { rawChangeDocument, rawChangeVersion } from "./t15-sql-helpers";

// A31b engine: withdraw, valid-until at approval (steps 1 and 2). The raw-SQL cases go through the guard as a member, with no route
// in between; the route cases read the stored rows. Every value is synthetic.

let address = 900;
const nextAddress = () => `${(address += 2)} Withdraw Ave`;
const long = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

describe.skipIf(!hasDatabase)("A31b: the guard, raw SQL as a member", () => {
  let w: World;
  let pm: Member;
  const state = async (id: string) =>
    (await w.pool.query<{ state: string; withdrawn: boolean; closed_by: string | null }>("select state, withdrawn, closed_by from estimate_version where id = $1", [id])).rows[0]!;
  const draftBy = async (m: Member) => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const r = await prepare(w, m, built.projectId, { pricing: CASH });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.version.id as string;
  };
  const withdraw = (m: Member, id: string, reason = "Withdrawn by the preparer") =>
    asMember(w, m, (c) => c.query("update estimate_version set state = 'returned', state_reason = $2, withdrawn = true where id = $1", [id, reason]));

  beforeAll(async () => {
    w = await paymentApiWorld("a31b-guard");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a31b@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  it("refuses a withdrawal by anyone but the preparer, even the Owner", async () => {
    const id = await draftBy(w.estimatorA);
    for (const m of [w.ownerA, pm]) await expect(withdraw(m, id)).rejects.toThrow(/only the active preparer of a quote version withdraws it/);
    expect(await state(id)).toMatchObject({ state: "draft", withdrawn: false });
  });

  it("lets the preparer withdraw a draft: returned, flagged, closed by the preparer, final afterwards", async () => {
    const id = await draftBy(w.estimatorA);
    await withdraw(w.estimatorA, id);
    expect(await state(id)).toEqual({ state: "returned", withdrawn: true, closed_by: w.estimatorA.userId });
    await expect(withdraw(w.estimatorA, id)).rejects.toThrow(/final/);
  });

  it("keeps a plain return from Sales refused", async () => {
    const id = await draftBy(w.estimatorA);
    await expect(
      asMember(w, w.estimatorA, (c) => c.query("update estimate_version set state = 'returned', state_reason = 'No' where id = $1", [id])),
    ).rejects.toThrow(/only an active Owner, Admin or Project manager returns a quote version/);
    expect(await state(id)).toMatchObject({ state: "draft", withdrawn: false });
  });

  it("still lets the Owner and a Project manager return a plain one, unflagged", async () => {
    const id = await draftBy(w.estimatorA);
    await asMember(w, pm, (c) => c.query("update estimate_version set state = 'returned', state_reason = 'Fix the scope' where id = $1", [id]));
    expect(await state(id)).toMatchObject({ state: "returned", withdrawn: false });
  });

  it("needs a reason, and the flag rides only the draft -> returned move", async () => {
    const id = await draftBy(w.ownerA);
    await expect(withdraw(w.ownerA, id, "  ")).rejects.toThrow(/closed_fields/);
    await expect(asMember(w, w.ownerA, (c) => c.query("update estimate_version set state = 'voided', state_reason = 'x', withdrawn = true where id = $1", [id]))).rejects.toThrow(
      /a move to voided changes only its own fields/,
    );
    await expect(asMember(w, w.ownerA, (c) => c.query("update estimate_version set withdrawn = true where id = $1", [id]))).rejects.toThrow();
    expect(await state(id)).toMatchObject({ state: "draft", withdrawn: false });
  });

  describe("on a change-order version", () => {
    let rootId: string;
    beforeAll(async () => {
      rootId = (await executedAt(w, "10000.00")).versionId;
    }, 120_000);

    it("refuses a withdrawal, even by its own preparer", async () => {
      const ids = await asMember(w, w.ownerA, (c) => rawChangeVersion(c, { rootVersionId: rootId, totalCents: 1_120_000n }));
      await expect(withdraw(w.ownerA, ids.versionId)).rejects.toThrow(/a withdrawal is a quote version returned from a draft/);
      expect(await state(ids.versionId)).toMatchObject({ state: "draft", withdrawn: false });
    });

    it("refuses a typed valid-until before the approval day, and no date while hold days are set; takes the approval day itself", async () => {
      const ids = await asMember(w, w.ownerA, (c) => rawChangeVersion(c, { rootVersionId: rootId, totalCents: 1_130_000n, holdDays: 30 }));
      const approveWith = (valid: string) =>
        asMember(w, w.ownerA, async (c) => {
          const sha = await rawChangeDocument(c, ids.versionId);
          await c.query(
            `update estimate_version set state = 'approved', approved_snapshot_sha256 = snapshot_sha256, document_sha256 = $2, valid_until = ${valid} where id = $1`,
            [ids.versionId, sha],
          );
        });
      const local = "(select (now() at time zone co.time_zone)::date from company co where co.id = app_company_id())";
      await expect(approveWith(`${local} - 1`)).rejects.toThrow(/valid_until is on or after the approval day/);
      await expect(approveWith("null")).rejects.toThrow(/valid_until is the approval day plus the frozen price-hold days/);
      expect(await state(ids.versionId)).toMatchObject({ state: "draft" });
      await approveWith(`${local}`);
      const row = await w.pool.query("select valid_until = (now() at time zone (select time_zone from company where id = company_id))::date as same_day from estimate_version where id = $1", [ids.versionId]);
      expect(row.rows[0].same_day).toBe(true);
    });
  });
});

describe.skipIf(!hasDatabase)("A31b: valid-until at approval", () => {
  let w: World;
  const stored = async (id: string) =>
    (await w.pool.query<{ valid_until: string | null; document_json: string }>(
      "select to_char(v.valid_until, 'YYYY-MM-DD') as valid_until, d.document_json from estimate_version v join estimate_document d on d.version_id = v.id where v.id = $1",
      [id],
    )).rows[0]!;
  const printed = async (id: string) => {
    const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${id}/document.pdf`);
    expect(pdf.status).toBe(200);
    return flat(pdfText(pdf.bytes));
  };
  const draft = async (m: Member = w.ownerA) => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    return (await prepared(w, m, built.projectId, { pricing: CASH })).version.id as string;
  };

  beforeAll(async () => {
    w = await paymentApiWorld("a31b-valid");
  }, 120_000);
  afterAll(async () => w?.close());

  it("an untyped approval stores approval day + 30 (CLK-10) and prints it, as before", async () => {
    const id = await draft();
    const r = await approve(w, w.ownerA, id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const day = await localDay(w, 30);
    expect(r.body.validUntil).toEqual({ known: true, value: day });
    expect((await stored(id)).valid_until).toBe(day);
    expect(await printed(id)).toContain(`Price valid until: ${long(day)}`);
  });

  it("a typed date is stored and printed in the stored document", async () => {
    const id = await draft();
    const day = await localDay(w, 45);
    const r = await approve(w, w.ownerA, id, { validUntil: day });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.validUntil).toEqual({ known: true, value: day });
    const s = await stored(id);
    expect(s.valid_until).toBe(day);
    expect(s.document_json).toContain(`Price valid until: ${long(day)}`);
    const text = await printed(id);
    expect(text).toContain(`Price valid until: ${long(day)}`);
    expect(text).not.toContain(long(await localDay(w, 30)));
  });

  it("takes the approval day itself, and a Project manager's typed date too", async () => {
    const pm = await w.addMember(w.companyA, "project_manager", "pm2-a31b@company-a.test");
    const id = await draft(pm);
    const day = await localDay(w, 0);
    const r = await approve(w, pm, id, { validUntil: day });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await stored(id)).valid_until).toBe(day);
  });

  it("refuses a date before the approval day, or one that is not a date, with 400 and writes nothing", async () => {
    const id = await draft();
    for (const bad of [await localDay(w, -1), "2026-02-30", "next week", 20261231]) {
      const r = await approve(w, w.ownerA, id, { validUntil: bad });
      expect([r.status, r.body.error], JSON.stringify(bad)).toEqual([400, "invalid"]);
    }
    expect((await w.pool.query("select state, valid_until from estimate_version where id = $1", [id])).rows[0]).toEqual({ state: "draft", valid_until: null });
    expect((await w.pool.query("select count(*)::int as n from estimate_document where version_id = $1", [id])).rows[0].n).toBe(0);
  });

  it("W11: an approved version's date never changes; a new date is a new version", async () => {
    const id = await draft();
    const day = await localDay(w, 40);
    expect((await approve(w, w.ownerA, id, { validUntil: day })).status).toBe(200);
    const again = await approve(w, w.ownerA, id, { validUntil: await localDay(w, 50) });
    expect(again.status).toBe(409);
    await expect(asMember(w, w.ownerA, (c) => c.query("update estimate_version set valid_until = valid_until + 10 where id = $1", [id]))).rejects.toThrow();
    await expect(asMember(w, w.ownerA, (c) => c.query("update estimate_version set state = 'approved', valid_until = valid_until + 10 where id = $1", [id]))).rejects.toThrow();
    expect((await stored(id)).valid_until).toBe(day);
  });

  it("the same for a change order's approval: typed date stored and printed, earlier date 400, untyped default kept", async () => {
    const e = await executedAt(w, "10000.00");
    const first = await preparedChange(w, w.ownerA, e.projectId, { total: "11200.00" });
    const before = await approve(w, w.ownerA, first.version.id, { validUntil: await localDay(w, -1) });
    expect([before.status, before.body.error]).toEqual([400, "invalid"]);
    const day = await localDay(w, 20);
    const r = await approve(w, w.ownerA, first.version.id, { validUntil: day });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.validUntil).toEqual({ known: true, value: day });
    expect((await stored(first.version.id)).valid_until).toBe(day);
    expect(await printed(first.version.id)).toContain(long(day));
    // The next change order, untyped, keeps today's default: approval day + the frozen hold days.
    const second = await preparedChange(w, w.ownerA, e.projectId, { total: "11300.00" });
    const plain = await approve(w, w.ownerA, second.version.id);
    expect(plain.status, JSON.stringify(plain.body)).toBe(200);
    expect((await stored(second.version.id)).valid_until).toBe(await localDay(w, 30));
  });

  describe("with price-hold days unset (CLK-10, today's path)", () => {
    let real: World;
    beforeAll(async () => {
      real = await createWorld();
    }, 120_000);
    afterAll(async () => real?.close());

    it("an untyped approval keeps a null valid-until; a typed one is stored with no hold days", async () => {
      const mk = async () => {
        const built = await buildRoof(real, real.ownerA, nextAddress(), oneSection("2500", "6.00"));
        return (await prepared(real, real.ownerA, built.projectId, { pricing: CASH })).version.id as string;
      };
      const plain = await mk();
      const r = await approve(real, real.ownerA, plain);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.validUntil).toEqual({ known: false, reason: "unset (CLK-10)" });
      expect((await real.pool.query("select valid_until, hold_days from estimate_version where id = $1", [plain])).rows[0]).toEqual({ valid_until: null, hold_days: null });
      const typedId = await mk();
      const day = await localDay(real, 14);
      const t = await approve(real, real.ownerA, typedId, { validUntil: day });
      expect(t.status, JSON.stringify(t.body)).toBe(200);
      expect(t.body.validUntil).toEqual({ known: true, value: day });
      expect((await real.pool.query("select to_char(valid_until, 'YYYY-MM-DD') as v, hold_days from estimate_version where id = $1", [typedId])).rows[0]).toEqual({ v: day, hold_days: null });
    });
  });
});

describe.skipIf(!hasDatabase)("A31b: the withdraw route", () => {
  let w: World;
  let pm: Member;
  let other: Member;
  const draftBy = async (m: Member) => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    return (await prepared(w, m, built.projectId, { pricing: CASH })).version.id as string;
  };
  const withdraw = (m: Member, id: string, body: Record<string, unknown> = {}) => w.request(m, "POST", `/api/quote-versions/${id}/withdraw`, body);
  const notices = async (id: string) =>
    (await w.pool.query<{ kind: string }>("select kind from notification where subject_table = 'estimate_version' and subject_id = $1", [id])).rows.map((r) => r.kind);

  beforeAll(async () => {
    w = await paymentApiWorld("a31b-withdraw");
    pm = await w.addMember(w.companyA, "project_manager", "pm-w-a31b@company-a.test");
    other = await w.addMember(w.companyA, "estimator", "other-w-a31b@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  it("Sales withdraw their own draft: returned, withdrawn, closed by them, the default reason, shown in the detail and the list", async () => {
    const id = await draftBy(w.estimatorA);
    expect(await notices(id)).toContain("quote_waiting_approval");
    const r = await withdraw(w.estimatorA, id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.version).toMatchObject({ state: "returned", withdrawn: true, stateReason: "Withdrawn by the preparer", closed: { userId: w.estimatorA.userId } });
    const d = await w.request(w.ownerA, "GET", `/api/quote-versions/${id}`);
    expect(d.body.version).toMatchObject({ state: "returned", withdrawn: true });
    const page = await w.request(w.ownerA, "GET", `/api/projects/${(await w.pool.query("select project_id from estimate_version where id = $1", [id])).rows[0].project_id}/quote`);
    expect(page.body.versions.find((v: { id: string }) => v.id === id)).toMatchObject({ withdrawn: true, state: "returned" });
    // No "returned" notice for a withdrawal; the waiting notice closes as on a return (the notice list reads it open only while its version is a draft).
    expect(await notices(id)).not.toContain("quote_decision");
    expect((await w.pool.query("select 1 from estimate_version where id = $1 and state = 'draft'", [id])).rowCount).toBe(0);
  });

  it("takes a typed reason", async () => {
    const id = await draftBy(w.estimatorA);
    const r = await withdraw(w.estimatorA, id, { reason: "Customer wants a different scope" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.version.stateReason).toBe("Customer wants a different scope");
  });

  it("takes the default reason for a blank or whitespace reason, not a 400", async () => {
    for (const reason of ["", "   "]) {
      const id = await draftBy(w.estimatorA);
      const r = await withdraw(w.estimatorA, id, { reason });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.version.stateReason).toBe("Withdrawn by the preparer");
    }
  });

  it("refuses everyone but the preparer with 403: another Sales, a Project manager, the Owner", async () => {
    const id = await draftBy(w.estimatorA);
    for (const m of [other, pm, w.ownerA]) expect((await withdraw(m, id)).status, m.email).toBe(403);
    expect((await w.pool.query("select state, withdrawn from estimate_version where id = $1", [id])).rows[0]).toEqual({ state: "draft", withdrawn: false });
  });

  it("refuses a version that is not a draft with 409, and a second withdrawal", async () => {
    const approvedId = await draftBy(w.ownerA);
    expect((await approve(w, w.ownerA, approvedId)).status).toBe(200);
    expect((await withdraw(w.ownerA, approvedId)).status).toBe(409);
    const id = await draftBy(w.estimatorA);
    expect((await withdraw(w.estimatorA, id)).status).toBe(200);
    expect((await withdraw(w.estimatorA, id)).status).toBe(409);
  });

  it("refuses a change-order version with 409, even for its preparer", async () => {
    const e = await executedAt(w, "10000.00");
    const change = await preparedChange(w, w.ownerA, e.projectId, { total: "11400.00" });
    const r = await withdraw(w.ownerA, change.version.id);
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect((await w.pool.query("select state, withdrawn from estimate_version where id = $1", [change.version.id])).rows[0]).toEqual({ state: "draft", withdrawn: false });
  });

  it("answers 404 for an unknown version", async () => {
    expect((await withdraw(w.ownerA, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });
});

describe.skipIf(!hasDatabase)("A31b: compare", () => {
  let w: World;
  let gc: Member;
  let other: Member;
  let projectId: string;
  let first: string;
  let second: string;
  const cmp = (m: Member, a: string, b: string) => w.request(m, "GET", `/api/quote-versions/${a}/compare/${b}`);
  const rawBody = async (m: Member, a: string, b: string) => {
    const r = await w.fetchBytes(m, `/api/quote-versions/${a}/compare/${b}`);
    return { status: r.status, text: Buffer.from(r.bytes).toString("utf8") };
  };

  beforeAll(async () => {
    w = await paymentApiWorld("a31b-compare");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-c-a31b@company-a.test");
    other = await w.addMember(w.companyA, "estimator", "other-c-a31b@company-a.test");
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    projectId = built.projectId;
    await w.pool.query("update project set sold_by = $2, accountable_user_id = $3 where id = $1", [projectId, w.estimatorA.userId, w.ownerA.userId]);
    first = (await prepared(w, w.ownerA, projectId, { pricing: CASH })).version.id;
    second = (await prepared(w, w.ownerA, projectId, { pricing: CASH, extras: [{ description: "Gutter guard", amount: "150.00" }] })).version.id;
  }, 120_000);
  afterAll(async () => w?.close());

  it("shows the changed rows from the stored views, amounts as structured fields", async () => {
    const r = await cmp(w.ownerA, first, second);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const rows = r.body.compare.rows as Array<{ key: string; diff: string; amountA?: { known: boolean; cents?: string } | null; amountB?: { known: boolean; cents?: string } | null }>;
    const total = rows.find((x) => x.key === "total")!;
    expect(total.diff).toBe("changed");
    expect(BigInt(total.amountB!.cents!) - BigInt(total.amountA!.cents!)).toBe(15000n);
    expect(rows.find((x) => x.key === "extra:Gutter guard#1")).toMatchObject({ diff: "added", amountA: null });
    expect(rows.find((x) => x.key === "state")!.diff).toBe("same");
    expect(JSON.stringify(rows.map(({ amountA: _a, amountB: _b, ...rest }) => rest))).not.toMatch(/\$|150\.00/);
    // The same version against itself: nothing changed. An unknown id is 404.
    expect((await cmp(w.ownerA, first, first)).body.compare.changedRows).toBe(0);
    expect((await cmp(w.ownerA, first, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("answers 404 for a version of another project, as for a missing id (the id's existence is not revealed)", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const elsewhere = (await prepared(w, w.ownerA, built.projectId, { pricing: CASH })).version.id as string;
    const r = await cmp(w.ownerA, first, elsewhere);
    const missing = await cmp(w.ownerA, first, "00000000-0000-4000-8000-000000000000");
    expect([r.status, r.body.error]).toEqual([404, "not_found"]);
    expect([r.status, r.body]).toEqual([missing.status, missing.body]);
  });

  it("withholds every amount from a General contractor and from Sales on another rep's job, in the raw body; the job's own seller sees them", async () => {
    for (const m of [gc, other]) {
      const raw = await rawBody(m, first, second);
      if (raw.status === 403) continue; // refused outright is withheld too
      expect(raw.status, m.email).toBe(200);
      expect(raw.text, m.email).not.toMatch(/amountA|amountB|cents|"known":true,"cents"|925000|15000/);
      expect(JSON.parse(raw.text).compare.rows.find((x: { key: string }) => x.key === "total").diff).toBe("changed");
    }
    const own = await rawBody(w.estimatorA, first, second);
    expect(own.status).toBe(200);
    expect(own.text).toContain("amountA");
  });

  it("reads a deleted job's versions for the Owner only", async () => {
    await w.pool.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [projectId, w.ownerA.userId]);
    expect((await cmp(w.ownerA, first, second)).status).toBe(200);
    expect((await cmp(w.estimatorA, first, second)).status).toBe(404);
  });
});

describe.skipIf(!hasDatabase)("A31b: signed copy", () => {
  let w: World;
  let bystander: Member;
  let gc: Member;
  const pdf = (tag = "") => Buffer.from(`%PDF-1.4\n% synthetic signed quote ${tag}${randomBytes(6).toString("hex")}\n`, "latin1");
  const attach = (m: Member, versionId: string, bytes: Buffer = pdf(), headers: Record<string, string> = {}) =>
    w.send(m, "POST", `/api/quote-versions/${versionId}/signed-copy`, bytes, {
      "content-type": "application/pdf",
      "x-rooftec-sha256": createHash("sha256").update(bytes).digest("hex"),
      "x-rooftec-idempotency-key": key("sgncopy"),
      "x-rooftec-method": "paper_in_person",
      ...headers,
    });
  let seq = 0;
  /**
   * An approved quote handed over in person. Only an Owner or an Admin hands a delivery off (delivery.send), so the hand-over member who is
   * Sales or a Project manager is a former Admin: made an Admin, hands the quote over, then moved to `role` (the job is theirs by sold_by).
   */
  const sent = async (role: "estimator" | "project_manager" = "estimator") => {
    const p = await approvedProject(w, false);
    await erecordsConsent(w, p.owner, p.projectId);
    const handler = await w.addMember(w.companyA, "owner_admin", `hand-${(seq += 1)}-a31b@company-a.test`);
    const queued = await w.request(handler, "POST", "/api/deliveries", {
      idempotencyKey: key("hand"), purpose: "quote", versionId: p.versionId, mode: "manual", recipients: [{ projectContactId: p.owner.projectContactId, channel: "sms_carson_phone", contactPointId: p.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 10),
    });
    expect(queued.status, JSON.stringify(queued.body)).toBe(201);
    const h = await w.request(handler, "POST", `/api/deliveries/${queued.body.deliveries[0].id}/handoff`, {});
    expect([h.status, h.body.status], JSON.stringify(h.body)).toEqual([200, "handed"]);
    await w.pool.query("update membership set role = $2 where id = $1", [handler.membershipId, role]);
    await w.pool.query("update project set sold_by = $2 where id = $1", [p.projectId, handler.userId]);
    return { ...p, handler: { ...handler, role } as Member };
  };

  beforeAll(async () => {
    w = await paymentApiWorld("a31b-copy");
    bystander = await w.addMember(w.companyA, "estimator", "by-s-a31b@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-s-a31b@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  it("the member who handed the quote over attaches it; the detail shows attached, by and when; the download is byte-identical", async () => {
    const p = await sent();
    const handler = p.handler;
    const bytes = pdf("hand");
    const r = await attach(handler, p.versionId, bytes);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.file).toMatchObject({ versionId: p.versionId, method: "paper_in_person", mediaType: "application/pdf", byteSize: bytes.length });
    const d = await w.request(w.ownerA, "GET", `/api/quote-versions/${p.versionId}`);
    expect(d.body.signedCopy).toMatchObject({ attached: true, id: r.body.file.id, by: { userId: handler.userId } });
    expect(typeof d.body.signedCopy.at).toBe("string");
    for (const m of [handler, w.ownerA]) {
      const got = await w.fetchBytes(m, `/api/quote-versions/${p.versionId}/signed-copy`);
      expect(got.status, m.email).toBe(200);
      expect(Buffer.compare(got.bytes, bytes)).toBe(0);
    }
    // Another member does not read it.
    expect((await w.fetchBytes(bystander, `/api/quote-versions/${p.versionId}/signed-copy`)).status).toBe(403);
    // The same bytes again, a new key: the same file, nothing new.
    const again = await attach(handler, p.versionId, bytes);
    expect([again.status, again.body.file.id]).toEqual([200, r.body.file.id]);
    // The download's hash header is the signed copy's own hash, named for the file, not the quote document.
    const got = await w.fetchBytes(handler, `/api/quote-versions/${p.versionId}/signed-copy`);
    expect(got.headers.get("x-rooftec-file-sha256")).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(got.headers.get("x-rooftec-document-sha256")).toBeNull();
  });

  it("a retry with the same key returns the stored copy even after the version was accepted; a new key on the accepted version stays 409", async () => {
    const p = await sent();
    const bytes = pdf("retry");
    const headers = { "x-rooftec-idempotency-key": key("sgnretry") };
    const first = await attach(p.handler, p.versionId, bytes, headers);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect((await accept(w, w.ownerA, p.versionId)).status).toBe(200);
    const replay = await attach(p.handler, p.versionId, bytes, headers);
    expect([replay.status, replay.body.file.id]).toEqual([200, first.body.file.id]);
    expect((await attach(p.handler, p.versionId, bytes)).status).toBe(409);
    // The same key for different bytes is still a reused key.
    expect((await attach(p.handler, p.versionId, pdf("other"), headers)).status).toBe(409);
  });

  it("the Owner attaches one too, and a version with none says so", async () => {
    const p = await sent("project_manager");
    const handler = p.handler;
    expect((await w.request(w.ownerA, "GET", `/api/quote-versions/${p.versionId}`)).body.signedCopy).toEqual({ attached: false });
    expect((await w.fetchBytes(w.ownerA, `/api/quote-versions/${p.versionId}/signed-copy`)).status).toBe(404);
    const bytes = pdf("owner");
    expect((await attach(w.ownerA, p.versionId, bytes)).status).toBe(201);
    const got = await w.fetchBytes(w.ownerA, `/api/quote-versions/${p.versionId}/signed-copy`);
    expect(Buffer.compare(got.bytes, bytes)).toBe(0);
    // The Owner's copy is not the handler's to read: he did not attach it.
    expect((await w.fetchBytes(handler, `/api/quote-versions/${p.versionId}/signed-copy`)).status).toBe(403);
  });

  it("refuses anyone else with 403 (never a 500): Sales who did not hand it over, even on their own job; a General contractor; a Project manager who did not", async () => {
    const p = await sent();
    await w.pool.query("update project set sold_by = $2 where id = $1", [p.projectId, bystander.userId]);
    const pmNone = await w.addMember(w.companyA, "project_manager", "pm-s-a31b@company-a.test");
    for (const m of [bystander, gc, pmNone, w.crewA]) {
      const r = await attach(m, p.versionId);
      expect(r.status, `${m.email} ${JSON.stringify(r.body)}`).toBe(403);
    }
    // Sales on a job that is not theirs: the job-scope refusal, also 403.
    await w.pool.query("update project set sold_by = $2 where id = $1", [p.projectId, p.handler.userId]);
    expect((await attach(bystander, p.versionId)).status).toBe(403);
    expect((await w.pool.query("select count(*)::int as n from quote_signed_copy where version_id = $1", [p.versionId])).rows[0].n).toBe(0);
  });

  it("refuses a draft, an accepted, a withdrawn and a change-order version with 409, and asks a voided one to acknowledge; a bad method or key is 400", async () => {
    const draft = (await prepared(w, w.ownerA, (await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"))).projectId, { pricing: CASH })).version.id as string;
    expect((await attach(w.ownerA, draft)).status).toBe(409);
    const withdrawn = (await prepared(w, w.estimatorA, (await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"))).projectId, { pricing: CASH })).version.id as string;
    expect((await w.request(w.estimatorA, "POST", `/api/quote-versions/${withdrawn}/withdraw`, {})).status).toBe(200);
    expect((await attach(w.ownerA, withdrawn)).status).toBe(409);
    const voided = (await approvedProject(w, false)).versionId;
    expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${voided}/void`, { revision: (await w.request(w.ownerA, "GET", `/api/quote-versions/${voided}`)).body.version.revision, reason: "Synthetic void" })).status).toBe(200);
    // A voided version has its customer document: the copy now asks for an Acknowledge (2026-12-16) instead of being refused.
    const voidedTry = await attach(w.ownerA, voided);
    expect([voidedTry.status, voidedTry.body.error]).toEqual([409, "acknowledge_required"]);
    const accepted = (await approvedProject(w, false)).versionId;
    expect((await attach(w.ownerA, accepted)).status).toBe(201);
    expect((await accept(w, w.ownerA, accepted)).status).toBe(200);
    expect((await attach(w.ownerA, accepted)).status).toBe(409);
    const e = await executedAt(w, "10000.00");
    const change = await preparedChange(w, w.ownerA, e.projectId, { total: "11500.00" });
    expect((await approve(w, w.ownerA, change.version.id)).status).toBe(200);
    expect((await attach(w.ownerA, change.version.id)).status).toBe(409);
    const ok = (await approvedProject(w, false)).versionId;
    expect((await attach(w.ownerA, ok, pdf(), { "x-rooftec-method": "carrier_pigeon" })).status).toBe(400);
    expect((await attach(w.ownerA, ok, pdf(), { "x-rooftec-idempotency-key": "short" })).status).toBe(400);
  });
});
