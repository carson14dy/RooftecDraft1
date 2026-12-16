import { ftcWindow, type IsoDay, sdWindowEndMs } from "@rooftec/domain";
import { RULES_PACK } from "@rooftec/domain/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { computeAgreementClocks, knownSd } from "../../server/clocks";
import { withTenant } from "../../server/db";
import { agreementOf } from "./agreement-helpers";
import { buildRoof, hasDatabase, keysOf, type Member, type World } from "./helpers";
import { type ExecutedAt, executedAt, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { approved, CASH, fixture, headOf, key, oneSection, prepared } from "./quote-helpers";
import { preparedChange } from "./t15-api-helpers";

// A26: the Dashboard's Approvals and Paperwork dates cards on real data. Routes are /api/home/*. Synthetic data only.

interface S31 { vectors: Array<{ id: string; executedAt: string; expect: { sd: { endsAt: string }; ftc: { lastDay: string; endsAt: string }; hold: { known: boolean; reason: string } } }> }
const V1 = fixture<S31>("s31-holiday-clocks.json").vectors.find((v) => v.id === "S31-V1")!;
const MONEY_KEY = /amount|cents|total|price|refund|paid|payment|deposit|rate|credit|margin/i;

type Row = { kind: string; jobId: string; jobNumber: string; label: string; dueAt: string | null; dueDay: string | null; unknownReason?: string; provisional?: true; href: string };

describe.skipIf(!hasDatabase)("A26: Approvals and Paperwork dates", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let admin: Member;
  let s31: ExecutedAt;
  /** An agreement executed tomorrow at 10:00 Central (its clocks stored for that instant), so its SD and FTC are running whatever day the suite runs. */
  let rel: { e: ExecutedAt; instant: string; day: string };
  const paper = async (m: Member | null) => w.request(m, "GET", "/api/home/paperwork");
  const rowsOf = async (m: Member): Promise<Row[]> => {
    const r = await paper(m);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.rows;
  };
  const approvals = async (m: Member) => {
    const r = await w.request(m, "GET", "/api/home/approvals");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as { approvals?: Array<{ id: string; jobId: string; isChangeOrder: boolean }>; changeOrders?: Array<{ id: string; jobId: string }>; drafts?: Array<{ id: string; status: string; returnNote: string | null }> };
  };
  const feed = async (m: Member, from: string, to: string) => {
    const r = await w.request(m, "GET", `/api/tools/calendar?from=${from}&to=${to}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body as { chips: Array<{ kind: string; day: string; projectId: string }>; undated: Array<{ kind: string; unknownReason: string; projectId: string }> };
  };
  /** Runs `sql` as the database's owner with the guards off: these states do not follow from the API (the clock is stored at a fixed instant, a refund day is backdated). */
  const asOwner = async (fn: (c: import("pg").PoolClient) => Promise<void>) => {
    const client = await w.pool.connect();
    try {
      await client.query("begin");
      await client.query("set local session_replication_role = replica");
      await fn(client);
      await client.query("commit");
    } finally {
      await client.query("rollback").catch(() => undefined);
      client.release();
    }
  };
  /** The agreement's three clocks as the domain stores them for an execution at `instant`. */
  const storeClocksAt = async (e: ExecutedAt, instant: string) => {
    const clocks = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) => computeAgreementClocks(c, { executedAt: instant, timeZone: "America/Chicago", pack: RULES_PACK }));
    await asOwner(async (c) => {
      for (const r of clocks.rows) {
        await c.query(
          "update deadline_clock set starts_at = $2, start_local_day = $3, due_at = $4, due_local_day = $5, unknown_reason = $6, rule = $7::jsonb where agreement_id = $1 and kind = $8",
          [e.agreementId, r.startsAt, r.startLocalDay, r.dueAt, r.dueLocalDay, r.unknownReason, JSON.stringify(r.rule), r.kind],
        );
      }
    });
  };
  const jobNo = async (id: string) => `P-${(await w.pool.query("select job_number from project where id = $1", [id])).rows[0].job_number}`;
  const roof = async (addr: string, soldBy: Member | null = null) => {
    const built = await buildRoof(w, w.ownerA, addr, oneSection("2200", "6.00"), w.ownerA);
    if (soldBy) await w.pool.query("update project set sold_by = $2 where id = $1", [built.projectId, soldBy.userId]);
    return built.projectId;
  };

  beforeAll(async () => {
    w = await paymentApiWorld("a26");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
    s31 = await executedAt(w, "10000.00");
    await storeClocksAt(s31, V1.executedAt);
    const t = (await w.pool.query<{ instant: string; day: string }>(
      `select to_char(((((now() at time zone 'America/Chicago')::date + 1) + time '10:00') at time zone 'America/Chicago') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as instant,
              to_char((now() at time zone 'America/Chicago')::date + 1, 'YYYY-MM-DD') as day`,
    )).rows[0]!;
    rel = { e: await executedAt(w, "10500.00"), instant: t.instant, day: t.day };
    await storeClocksAt(rel.e, rel.instant);
  }, 600_000);
  afterAll(async () => w?.close());

  describe("Paperwork dates", () => {
    it("S31-V1: the domain functions equal the signed fixture, and the job's own clocks, the Calendar's chips and the card's unknown hold give those dates", async () => {
      const n = await jobNo(s31.projectId);
      const sdMs = sdWindowEndMs(BigInt(Date.parse(V1.executedAt)), RULES_PACK);
      const ftc = ftcWindow("2027-05-28", RULES_PACK);
      expect(ftc.known).toBe(true);
      if (!ftc.known) return;
      // The domain functions agree with the signed fixture's literals.
      expect(new Date(Number(sdMs)).toISOString()).toBe(new Date(V1.expect.sd.endsAt).toISOString());
      expect(ftc.value.lastDay).toBe(V1.expect.ftc.lastDay);

      // The stored clocks, computed for the fixture's instant.
      const stored = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) => computeAgreementClocks(c, { executedAt: V1.executedAt, timeZone: "America/Chicago", pack: RULES_PACK }));
      expect(Date.parse(knownSd(stored).dueAt)).toBe(Date.parse(V1.expect.sd.endsAt));
      expect(knownSd(stored).local.day).toBe("2027-05-31");
      expect(stored.ftc.known && Date.parse(stored.ftc.value.dueAt)).toBe(Date.parse(V1.expect.ftc.endsAt));

      // The job's own clocks: the agreement's route.
      const own = (await agreementOf(w, s31.projectId)).agreement.clocks;
      expect(own.sd.dueLocalDay).toBe("2027-05-31");
      expect(own.ftc.dueLocalDay).toBe(ftc.value.lastDay);
      expect(own.hold.ends).toEqual({ known: false, reason: V1.expect.hold.reason });

      // The Calendar's chips, on the clock's own stored days.
      const f = await feed(w.ownerA, "2027-05-28", "2027-06-10");
      const chip = (kind: string) => f.chips.find((c) => c.projectId === s31.projectId && c.kind === kind);
      expect(chip("sd_signing")!.day).toBe("2027-05-31");
      expect(chip("ftc")!.day).toBe(ftc.value.lastDay);
      expect(f.undated.find((u) => u.projectId === s31.projectId && u.kind === "hold")!.unknownReason).toBe(V1.expect.hold.reason);

      // The card, for every role that reads jobs: the hold's unknown date is listed with its reason, never left out, and has no instant or day.
      // (Whether S31's SD and FTC are still running depends on today, so those two rows are checked on the relative job below.)
      for (const m of [w.ownerA, admin, pm, w.estimatorA, gc]) {
        const hold = (await rowsOf(m)).find((r) => r.jobId === s31.projectId && r.kind === "hold");
        expect(hold, m.email).toMatchObject({ jobNumber: n, dueAt: null, dueDay: null, unknownReason: V1.expect.hold.reason, href: `/projects/${s31.projectId}/agreement` });
      }
      expect((await paper(w.crewA)).status).toBe(403);
      expect((await paper(null)).status).toBe(401);
    });

    it("an agreement executed tomorrow: the card, the Calendar's chips, the job's own clocks and the domain functions give the same SD and FTC dates, whatever day the suite runs", async () => {
      const n = await jobNo(rel.e.projectId);
      const sdMs = sdWindowEndMs(BigInt(Date.parse(rel.instant)), RULES_PACK);
      const ftc = ftcWindow(rel.day as IsoDay, RULES_PACK);
      expect(ftc.known, `the rules pack no longer covers ${rel.day}: extend the holiday table (CLK-5)`).toBe(true);
      if (!ftc.known) return;
      const sdDay = (await w.pool.query<{ d: string }>("select to_char($1::timestamptz at time zone 'America/Chicago', 'YYYY-MM-DD') as d", [new Date(Number(sdMs)).toISOString()])).rows[0]!.d;

      const own = (await agreementOf(w, rel.e.projectId)).agreement.clocks;
      expect(own.sd.dueLocalDay).toBe(sdDay);
      expect(own.ftc.dueLocalDay).toBe(ftc.value.lastDay);

      const f = await feed(w.ownerA, rel.day, ftc.value.lastDay > sdDay ? ftc.value.lastDay : sdDay);
      const chip = (kind: string) => f.chips.find((c) => c.projectId === rel.e.projectId && c.kind === kind);
      expect(chip("sd_signing")!.day).toBe(sdDay);
      expect(chip("ftc")!.day).toBe(ftc.value.lastDay);

      for (const m of [w.ownerA, admin, pm, w.estimatorA, gc]) {
        const mine = (await rowsOf(m)).filter((r) => r.jobId === rel.e.projectId);
        const by = (kind: string) => mine.find((r) => r.kind === kind);
        expect(by("sd_signing"), m.email).toMatchObject({ jobNumber: n, dueDay: sdDay, label: "SD signing window ends", href: `/projects/${rel.e.projectId}/agreement` });
        expect(Date.parse(by("sd_signing")!.dueAt!)).toBe(Number(sdMs));
        expect(by("ftc"), m.email).toMatchObject({ jobNumber: n, dueDay: ftc.value.lastDay, label: "FTC cancellation window ends" });
        expect(by("sd_signing")!.dueDay).toBe(chip("sd_signing")!.day);
        expect(by("ftc")!.dueDay).toBe(chip("ftc")!.day);
        expect(by("hold"), m.email).toBeDefined();
      }
    });

    it("lists soonest first (a day, then the unknowns), holds no amount, and never shows another company's jobs", async () => {
      const r = await paper(w.ownerA);
      const rows: Row[] = r.body.rows;
      const days = rows.filter((x) => x.dueDay !== null).map((x) => x.dueDay!);
      expect(days).toEqual([...days].sort());
      const firstUnknown = rows.findIndex((x) => x.dueDay === null);
      expect(rows.slice(firstUnknown).every((x) => x.dueDay === null && typeof x.unknownReason === "string")).toBe(true);
      for (const k of keysOf(r.body)) expect(k, k).not.toMatch(MONEY_KEY);
      const other = await rowsOf(w.ownerB);
      expect(other).toEqual([]);
      expect(rows.every((x) => !other.some((o) => o.jobId === x.jobId))).toBe(true);
    });

    it("the lien deadline is provisional: unknown with its reason until the days are accepted, then the day lienView gives", async () => {
      const lienRow = async () => (await rowsOf(w.ownerA)).find((x) => x.kind === "lien" && x.jobId === s31.projectId)!;
      const before = await lienRow();
      expect(before).toMatchObject({ provisional: true, dueDay: null, label: "Lien deadline (provisional)", href: `/projects/${s31.projectId}/payments` });
      expect(typeof before.unknownReason).toBe("string");
      expect((await w.request(w.ownerA, "POST", "/api/company/lien-days", { days: 120 })).status).toBe(201);
      const day = await today(w);
      expect((await w.request(w.ownerA, "POST", `/api/agreements/${s31.agreementId}/work-days`, { idempotencyKey: key("wd"), day })).status).toBe(201);
      const own = (await w.request(w.ownerA, "GET", `/api/projects/${s31.projectId}/payments`)).body.lien.lienDeadline;
      expect(own.known).toBe(true);
      const after = await lienRow();
      expect(after).toMatchObject({ provisional: true, dueDay: own.value });
      expect(after.unknownReason).toBeUndefined();
    });

    it("a quote's valid-until is listed from approval; an unset one is a row with its reason, and an expired one is gone", async () => {
      const known = await roof("1 Valid Way");
      const unset = await roof("2 Valid Way");
      const gone = await roof("3 Valid Way");
      const ids: string[] = [];
      for (const p of [known, unset, gone]) {
        const v = await prepared(w, w.ownerA, p, { pricing: { mode: "final-entered", total: "9000.00" } });
        ids.push(v.version.id);
      }
      const ok = await approved(w, w.ownerA, ids[0]!);
      await approved(w, w.ownerA, ids[1]!);
      await approved(w, w.ownerA, ids[2]!);
      expect(ok.validUntil.known).toBe(true);
      await asOwner(async (c) => {
        await c.query("update estimate_version set hold_days = null, valid_until = null where id = $1", [ids[1]]);
        await c.query("update estimate_version set valid_until = '2020-01-01' where id = $1", [ids[2]]);
      });
      for (const m of [w.ownerA, pm, w.estimatorA, gc]) {
        const rows = (await rowsOf(m)).filter((x) => x.kind === "valid_until");
        expect(rows.find((x) => x.jobId === known), m.email).toMatchObject({ dueDay: ok.validUntil.value, dueAt: null, href: `/projects/${known}/quote`, label: "Quote valid until" });
        expect(rows.find((x) => x.jobId === unset), m.email).toMatchObject({ dueDay: null, unknownReason: "unset (CLK-10)" });
        expect(rows.find((x) => x.jobId === gone), m.email).toBeUndefined();
      }
    });

    it("a past-due refund stays listed until it is paid; with nothing collected there is nothing to list", async () => {
      const e = await executedAt(w, "10000.00");
      expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
      const first = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      const empty = await executedAt(w, "11000.00");
      for (const x of [e, empty]) {
        const page = await agreementOf(w, x.projectId);
        const cancelled = await w.request(w.ownerA, "POST", `/api/agreements/${x.agreementId}/cancellation`, {
          customerSentAt: new Date(Date.now() - 3600_000).toISOString(), receivedAt: new Date(Date.now() - 1800_000).toISOString(), method: "mail", note: "Synthetic", revision: page.agreement.revision,
        });
        expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
      }
      const refundRow = async (id: string) => (await rowsOf(w.ownerA)).filter((x) => x.jobId === id && x.kind === "refund");
      const stored = (await w.pool.query<{ day: string }>("select to_char(refund_due_by, 'YYYY-MM-DD') as day from agreement where id = $1", [e.agreementId])).rows[0]!.day;
      expect(await refundRow(e.projectId)).toMatchObject([{ dueDay: stored, label: "Refund due", href: `/projects/${e.projectId}/payments` }]);
      expect(await refundRow(empty.projectId)).toEqual([]);
      // The same day on the Calendar's chip.
      const chips = (await feed(w.ownerA, stored, stored)).chips;
      expect(chips.find((c) => c.projectId === e.projectId && c.kind === "refund")).toMatchObject({ day: stored });
      // Its SD, FTC and hold are over with the cancellation.
      expect((await rowsOf(w.ownerA)).filter((x) => x.jobId === e.projectId).map((x) => x.kind).sort()).toEqual(["refund"]);

      // Past due: still listed.
      await asOwner(async (c) => {
        await c.query("update agreement set refund_due_by = '2026-01-05' where id = $1", [e.agreementId]);
        await c.query("update deadline_clock set due_local_day = '2026-01-05' where agreement_id = $1 and kind = 'refund'", [e.agreementId]);
      });
      expect(await refundRow(e.projectId)).toMatchObject([{ dueDay: "2026-01-05" }]);
      // Paid in full: gone.
      const refunded = await pay(w, e.agreementId, { kind: "refund", amount: "3000.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: await today(w) });
      expect(refunded.status, JSON.stringify(refunded.body)).toBe(201);
      expect(await refundRow(e.projectId)).toEqual([]);
    });

    it("in a company outside Central time the days are the clocks' own (the agreement's zone), as the Calendar's chip has them", async () => {
      const e = await executedAt(w, "12000.00");
      // 05:30Z in July is 00:30 on 2035-07-01 in Chicago and 23:30 on 2035-06-30 in Denver.
      const instant = "2035-07-01T05:30:00Z";
      await asOwner(async (c) => {
        await c.query("update deadline_clock set due_at = $2, unknown_reason = null where agreement_id = $1 and kind = 'hold'", [e.agreementId, instant]);
      });
      await w.pool.query("update company set time_zone = 'America/Denver' where id = $1", [w.companyA]);
      try {
        const hold = (await rowsOf(w.ownerA)).find((x) => x.jobId === e.projectId && x.kind === "hold")!;
        expect(hold.dueDay).toBe("2035-07-01");
        expect(hold.unknownReason).toBeUndefined();
        expect(Date.parse(hold.dueAt!)).toBe(Date.parse(instant));
        const f = await feed(w.ownerA, "2035-06-30", "2035-07-01");
        expect(f.chips.find((c) => c.projectId === e.projectId && c.kind === "hold")!.day).toBe(hold.dueDay);
        // An SD row is unchanged by the company's zone: it is the agreement's own day.
        const own = (await agreementOf(w, rel.e.projectId)).agreement.clocks.sd.dueLocalDay;
        expect((await rowsOf(w.ownerA)).find((x) => x.jobId === rel.e.projectId && x.kind === "sd_signing")!.dueDay).toBe(own);
      } finally {
        await w.pool.query("update company set time_zone = 'America/Chicago' where id = $1", [w.companyA]);
      }
    });

    it("an FTC day is running while it is today or later in the company's zone, not in the agreement's or the process's", async () => {
      const e = await executedAt(w, "12500.00");
      const dayIn = async (zone: string, plus = 0) => (await w.pool.query<{ d: string }>("select to_char((now() at time zone $1)::date + $2::int, 'YYYY-MM-DD') as d", [zone, plus])).rows[0]!.d;
      const setFtcDay = (day: string) => asOwner(async (c) => { await c.query("update deadline_clock set due_local_day = $2 where agreement_id = $1 and kind = 'ftc'", [e.agreementId, day]); });
      const setZone = (zone: string) => w.pool.query("update company set time_zone = $2 where id = $1", [w.companyA, zone]);
      const ftc = async () => (await rowsOf(w.ownerA)).find((x) => x.jobId === e.projectId && x.kind === "ftc");
      try {
        // Denver: its own today is listed and its yesterday is gone.
        await setZone("America/Denver");
        await setFtcDay(await dayIn("America/Denver"));
        expect(await ftc(), "Denver today").toMatchObject({ dueDay: await dayIn("America/Denver") });
        await setFtcDay(await dayIn("America/Denver", -1));
        expect(await ftc(), "Denver yesterday").toBeUndefined();
        // Pago Pago (UTC-11) and Kiritimati (UTC+14) are 25 hours apart, so their calendar days always differ (the one-hour Central/Mountain gap
        // would show it only once a day): one stored day, today in the first and past in the second.
        for (let attempt = 0; ; attempt++) {
          const day = await dayIn("Pacific/Pago_Pago");
          await setFtcDay(day);
          await setZone("Pacific/Pago_Pago");
          const behind = await ftc();
          await setZone("Pacific/Kiritimati");
          const ahead = await ftc();
          if ((await dayIn("Pacific/Pago_Pago")) !== day && attempt < 3) continue; // a midnight passed during the reads: again
          expect(behind, "today in Pago Pago").toMatchObject({ dueDay: day, kind: "ftc" });
          expect(ahead, "past in Kiritimati").toBeUndefined();
          // The Calendar's chip does not depend on the company's zone: the clock's own day.
          expect((await feed(w.ownerA, day, day)).chips.find((c) => c.projectId === e.projectId && c.kind === "ftc")!.day).toBe(day);
          break;
        }
      } finally {
        await setZone("America/Chicago");
      }
    });

    it("a company whose time zone is not valid is refused with 409 and a message (the feed always answered so), not a database error: the Calendar's feed and the paperwork card", async () => {
      await w.pool.query("update company set time_zone = 'Mars/Olympus' where id = $1", [w.companyA]);
      try {
        for (const url of ["/api/tools/calendar?from=2027-05-28&to=2027-06-10", "/api/tools/calendar", "/api/home/paperwork"]) {
          const r = await w.request(w.ownerA, "GET", url);
          expect(r.status, `${url}: ${JSON.stringify(r.body)}`).toBe(409);
          expect(r.body, url).toMatchObject({ error: "time_zone_invalid", message: expect.stringMatching(/time zone/i) });
        }
      } finally {
        await w.pool.query("update company set time_zone = 'America/Chicago' where id = $1", [w.companyA]);
      }
    });
  });

  describe("Approvals", () => {
    let salesJob: string;
    let ownerJob: string;
    let twoJob: string;
    let changeJob: ExecutedAt;
    let salesVersion: string;
    let ownerVersion: string;
    let changeVersion: string;

    beforeAll(async () => {
      salesJob = await roof("1 Approve Ave", w.estimatorA);
      ownerJob = await roof("2 Approve Ave");
      twoJob = await roof("3 Approve Ave");
      salesVersion = (await prepared(w, w.estimatorA, salesJob, { pricing: CASH })).version.id;
      ownerVersion = (await prepared(w, w.ownerA, ownerJob, { pricing: { mode: "final-entered", total: "9100.00" } })).version.id;
      await prepared(w, w.ownerA, twoJob, { pricing: { mode: "final-entered", total: "9200.00" } });
      await prepared(w, w.ownerA, twoJob, { pricing: { mode: "final-entered", total: "9300.00" }, expectedHeadVersionId: await headOf(w, w.ownerA, twoJob) });
      changeJob = await executedAt(w, "13000.00");
      changeVersion = (await preparedChange(w, w.ownerA, changeJob.projectId, { total: "13500.00" })).version.id;
    }, 300_000);

    it("shows each person only the groups they may act on: absent, not empty", async () => {
      const owner = await approvals(w.ownerA);
      expect(owner.approvals!.map((x) => x.id)).toEqual(expect.arrayContaining([salesVersion, ownerVersion]));
      expect(owner.approvals!.every((x) => !x.isChangeOrder)).toBe(true);
      expect(owner.changeOrders!.map((x) => x.id)).toContain(changeVersion);
      expect(owner.drafts!.map((x) => x.id)).toContain(ownerVersion);
      expect(owner.drafts!.map((x) => x.id)).not.toContain(salesVersion);

      const adminBody = await approvals(admin);
      expect(adminBody.changeOrders!.map((x) => x.id)).toContain(changeVersion);
      expect(adminBody.approvals!.map((x) => x.id)).toContain(ownerVersion);
      expect(adminBody.drafts).toEqual([]);

      // The Project manager approves a quote, never a change order, and prepares quotes by default: his own drafts (none yet).
      const manager = await approvals(pm);
      expect(manager.approvals!.map((x) => x.id)).toContain(salesVersion);
      expect("changeOrders" in manager).toBe(false);
      expect(manager.drafts).toEqual([]);

      // Sales prepare: their drafts only.
      const sales = await approvals(w.estimatorA);
      expect(Object.keys(sales)).toEqual(["drafts"]);
      expect(sales.drafts!.map((x) => x.id)).toEqual([salesVersion]);

      // The General contractor has none of the three; Crew is refused.
      expect(await approvals(gc)).toEqual({});
      expect((await w.request(w.crewA, "GET", "/api/home/approvals")).status).toBe(403);
      expect((await w.request(null, "GET", "/api/home/approvals")).status).toBe(401);
      for (const k of keysOf(owner)) expect(k, k).not.toMatch(MONEY_KEY);
    });

    it("the groups follow the acting permissions, which a stored grant cannot widen: Sales and the General contractor are refused the approve and quote areas and keep their groups", async () => {
      // estimate.approve and changeorder.approve are fixed locks, and the quote area is a fixed cell for each role (the access matrix): the Owner's grant is
      // refused with "locked" and the groups stay as the role's defaults say. No flexible permission reaches these two routes (an open item for Carson).
      const jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
      const grant = (m: Member, area: string, level: string) => w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: m.membershipId, area, level });
      expect((await grant(jaran, "quote", "full")).status).toBe(403);
      expect((await grant(w.estimatorA, "approve", "full")).status).toBe(403);
      expect(await approvals(jaran)).toEqual({});
      expect(Object.keys(await approvals(w.estimatorA))).toEqual(["drafts"]);
      // Read on the quote area is accepted for the General contractor and opens no group either: reading a quote is not preparing or approving one.
      expect((await grant(jaran, "quote", "read")).status).toBe(201);
      expect(await approvals(jaran)).toEqual({});
    });

    it("the approvals and change orders together are the jobs behind the Pipeline's wait chip", async () => {
      const owner = await approvals(w.ownerA);
      const jobs = new Set([...owner.approvals!, ...owner.changeOrders!].map((x) => x.jobId));
      expect(jobs.has(twoJob)).toBe(true);
      expect(jobs.has(changeJob.projectId)).toBe(true);
      // A job with two drafts counts once in the chip and has two rows here.
      expect(owner.approvals!.filter((x) => x.jobId === twoJob).length).toBe(2);
      const wait = (await w.request(w.ownerA, "GET", "/api/pipeline?chip=wait")).body;
      expect(wait.chips.wait).toBe(jobs.size);
      expect(wait.rows.map((r: { id: string }) => r.id).sort()).toEqual([...jobs].sort());
    });

    it("a returned version leaves the approvals and lands in its preparer's drafts, with the reason", async () => {
      const v = (await w.request(w.ownerA, "GET", `/api/quote-versions/${salesVersion}`)).body.version;
      const r = await w.request(w.ownerA, "POST", `/api/quote-versions/${salesVersion}/return`, { reason: "Synthetic: check the ridge count.", revision: v.revision });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const sales = await approvals(w.estimatorA);
      expect(sales.drafts).toMatchObject([{ id: salesVersion, status: "returned", returnNote: "Synthetic: check the ridge count." }]);
      expect((await approvals(w.ownerA)).approvals!.map((x) => x.id)).not.toContain(salesVersion);
      expect((await approvals(pm)).approvals!.map((x) => x.id)).not.toContain(salesVersion);
      // Still the wait chip's own count.
      const owner = await approvals(w.ownerA);
      const jobs = new Set([...owner.approvals!, ...owner.changeOrders!].map((x) => x.jobId));
      expect((await w.request(w.ownerA, "GET", "/api/pipeline?chip=wait")).body.chips.wait).toBe(jobs.size);
    });

    it("another company never appears, either way", async () => {
      const other = await approvals(w.ownerB);
      expect(other).toMatchObject({ approvals: [], changeOrders: [], drafts: [] });
      const mine = await approvals(w.ownerA);
      expect(mine.approvals!.length).toBeGreaterThan(0);
    });
  });
});
