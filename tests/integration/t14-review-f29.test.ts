import { manualPaymentFromData } from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readyToExecute, publicLink } from "./agreement-helpers";
import { hasDatabase, signIn, type Member, type World } from "./helpers";
import { counts, executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { recordManualInbound } from "../../server/payment-inbound";
import { resumePayments } from "../../server/payments";

// T14 review F29 (B1.2, B1.3, B1.5, FX02; T13 review F19): the rest of the money routes' permission matrix. A revoked
// Owner/Admin (old cookie and a fresh sign-in), an Owner/Admin demoted to Crew mid-session, a live customer link, a
// cross-origin POST in four shapes, the resumer's audit actor, and a bad-input table. Nothing a refused request sends
// writes a row. Every value is synthetic.

const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };

interface Probe {
  name: string;
  method: string;
  path: string;
  body?: unknown;
}

describe.skipIf(!hasDatabase)("T14 review F29: the permission matrix, the rest", () => {
  let w: World;
  let ea: ExecutedAt;
  let day: string;
  let paymentId: string;
  let invoiceId: string;
  let before: Awaited<ReturnType<typeof counts>>;
  const observed: string[] = [];

  beforeAll(async () => {
    w = await paymentApiWorld("t14rf29", { paymentSeams: { simulatedProvider: true } });
    ea = await executedAt(w, "10000.00");
    const s = await postSchedule(w, ea.agreementId, SPLIT);
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    day = await today(w);
    const p = await pay(w, ea.agreementId, settled("3000.00", "deposit", day));
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    paymentId = p.body.inboundId;
    const inv = await invoice(w, ea.agreementId, "progress");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    invoiceId = inv.body.document.id;
    before = await counts(w, ea.agreementId);
  }, 120_000);
  afterAll(async () => {
    console.log(observed.join("\n"));
    await w?.close();
  });

  const probes = (): Probe[] => [
    { name: "R1 payments ledger", method: "GET", path: `/api/projects/${ea.projectId}/payments` },
    {
      name: "R2 payment schedule",
      method: "POST",
      path: `/api/agreements/${ea.agreementId}/payment-schedules`,
      body: { idempotencyKey: key("p"), deposit: "3000.00", progress: "3000.00", final: "4000.00", dueUpon: { deposit: "a", progress: "b", final: "c" } },
    },
    { name: "R3 manual payment", method: "POST", path: `/api/agreements/${ea.agreementId}/payments`, body: { idempotencyKey: key("p"), ...settled("1.00", "progress", day) } },
    { name: "R4 apply inbound event", method: "POST", path: `/api/inbound-events/${paymentId}/apply`, body: {} },
    {
      name: "R5 simulated provider event",
      method: "POST",
      path: "/api/simulated-provider/events",
      body: { agreementId: ea.agreementId, eventId: "f29-evt-0001", kind: "settled", amount: "1.00", installment: "progress", payerType: "homeowner", occurredOn: day },
    },
    { name: "R6 invoice", method: "POST", path: `/api/agreements/${ea.agreementId}/invoices`, body: { idempotencyKey: key("p"), installment: "final" } },
    { name: "R7 credit memo", method: "POST", path: `/api/payment-documents/${invoiceId}/credit-memos`, body: { idempotencyKey: key("p"), amount: "1.00", reason: "Goodwill" } },
    { name: "R8 payment document PDF", method: "GET", path: `/api/payment-documents/${invoiceId}/pdf` },
    { name: "R9 work day", method: "POST", path: `/api/agreements/${ea.agreementId}/work-days`, body: { idempotencyKey: key("p"), day } },
  ];

  /** One request with explicit headers (a browser on the app's own page unless the caller overrides). */
  async function send(cookie: string | null, method: string, path: string, headers: Record<string, string> = {}, body?: string) {
    const res = await fetch(`${w.baseURL}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: w.baseURL, ...(cookie ? { cookie } : {}), ...headers },
      body: method === "GET" ? undefined : body,
    });
    const text = await res.text();
    let json: any = text;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* keep text */
    }
    return { status: res.status, body: json, text };
  }

  async function sweepCookie(label: string, cookie: string | null, expected: number, headers: Record<string, string> = {}) {
    const seen: string[] = [];
    for (const p of probes()) {
      const r = await send(cookie, p.method, p.path, headers, p.body === undefined ? undefined : JSON.stringify(p.body));
      seen.push(`${p.name}=${r.status}`);
      expect(r.status, `${label} ${p.name} ${p.method} ${p.path} -> ${r.text.slice(0, 300)}`).toBe(expected);
    }
    observed.push(`${label}: ${seen.join(" ")}`);
  }

  /** A second Owner/Admin with a password and a signed-in cookie. */
  async function newOwner(email: string): Promise<{ member: Member; membershipId: string; revision: number }> {
    const made = await w.request(w.ownerA, "POST", "/api/members", { role: "owner_admin", email, name: "Owner Extra" });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const password = `Synthetic-pass-${key("pw").slice(-12)}`;
    const reset = await w.request(null, "POST", "/api/auth/reset-password", { token: made.body.setPasswordToken, newPassword: password });
    expect(reset.status, JSON.stringify(reset.body)).toBe(200);
    const si = await signIn(w, email, password);
    expect(si.status).toBe(200);
    const member: Member = { email, password, userId: made.body.member.user_id, membershipId: made.body.member.id, cookie: si.cookie };
    // The new Owner/Admin is a live one: the ledger answers 200.
    const live = await send(member.cookie, "GET", `/api/projects/${ea.projectId}/payments`);
    expect(live.status, live.text).toBe(200);
    return { member, membershipId: made.body.member.id, revision: made.body.member.revision };
  }

  it("1. a revoked Owner/Admin: the old cookie answers 401 everywhere, and so does a fresh sign-in; nothing is written", async () => {
    const { member, membershipId } = await newOwner("owner-revoked@company-a.test");
    const revoked = await w.request(w.ownerA, "DELETE", `/api/members/${membershipId}`);
    expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
    await sweepCookie("revoked, old cookie", member.cookie, 401);
    const again = await signIn(w, member.email, member.password);
    observed.push(`revoked sign-in again: ${again.status}`);
    await sweepCookie("revoked, signed in again", again.cookie || null, 401);
    expect(await counts(w, ea.agreementId)).toEqual(before);
  });

  it("2. an Owner/Admin demoted to Crew mid-session answers 403 on every money route; nothing is written", async () => {
    const { member, membershipId, revision } = await newOwner("owner-demoted@company-a.test");
    const demoted = await w.request(w.ownerA, "PATCH", `/api/members/${membershipId}`, { role: "crew", revision });
    expect(demoted.status, JSON.stringify(demoted.body)).toBe(200);
    expect(demoted.body.role).toBe("crew");
    await sweepCookie("demoted to crew", member.cookie, 403);
    expect(await counts(w, ea.agreementId)).toEqual(before);
  });

  it("3. a live review_and_sign link token, with no session, answers 401 on every money route; nothing is written", async () => {
    const r = await readyToExecute(w);
    const open = await publicLink(w, r.token, "GET");
    expect([open.status, open.body.purpose], JSON.stringify(open.body)).toEqual([200, "review_and_sign"]);
    await sweepCookie("live link, no session", null, 401, { "x-rooftec-link": r.token });
    // The link still opens afterwards: the sweep did not spend or close it.
    expect((await publicLink(w, r.token, "GET")).status).toBe(200);
    expect(await counts(w, ea.agreementId)).toEqual(before);
  });

  it("4. cross-origin POSTs with the Owner's cookie answer 403 cross_origin on every money POST route; nothing is written", async () => {
    const variants: Array<{ name: string; headers: Record<string, string>; noOrigin?: boolean }> = [
      { name: "evil sibling origin", headers: { origin: "http://evil.127.0.0.1.nip.test" } },
      { name: "sec-fetch-site cross-site", headers: { "sec-fetch-site": "cross-site" }, noOrigin: true },
      { name: "origin null", headers: { origin: "null" } },
      { name: "text/plain form post from another origin", headers: { "content-type": "text/plain", origin: "http://evil.127.0.0.1.nip.test" } },
    ];
    for (const v of variants) {
      const seen: string[] = [];
      for (const p of probes().filter((x) => x.method === "POST")) {
        const headers: Record<string, string> = { ...v.headers };
        const res = await fetch(`${w.baseURL}${p.path}`, {
          method: "POST",
          headers: { "content-type": "application/json", ...(v.noOrigin ? {} : { origin: w.baseURL }), cookie: w.ownerA.cookie, ...headers },
          body: JSON.stringify(p.body),
        });
        const text = await res.text();
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch {
          /* keep null */
        }
        seen.push(`${p.name}=${res.status}`);
        expect([res.status, json?.error], `${v.name} ${p.name} ${p.path} -> ${text.slice(0, 300)}`).toEqual([403, "cross_origin"]);
      }
      observed.push(`cross-origin ${v.name}: ${seen.join(" ")}`);
    }
    // The same text/plain body from the app's own page is no JSON: a client error, never a write. R4 sends no body at all
    // (the id is in the path), so a replay of an applied event answers 200 and writes nothing; the counts check covers it.
    const seen: string[] = [];
    for (const p of probes().filter((x) => x.method === "POST" && !x.name.startsWith("R4"))) {
      const r = await send(w.ownerA.cookie, "POST", p.path, { "content-type": "text/plain" }, JSON.stringify(p.body));
      seen.push(`${p.name}=${r.status}`);
      expect(r.status, `same-origin text/plain ${p.name} -> ${r.text.slice(0, 300)}`).toBeGreaterThanOrEqual(400);
      expect(r.status, `same-origin text/plain ${p.name}`).toBeLessThan(500);
    }
    observed.push(`same-origin text/plain: ${seen.join(" ")}`);
    expect(await counts(w, ea.agreementId)).toEqual(before);
  });

  it("5. the resumer's audit rows name the inbound's received_by as the user, never a link", async () => {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, SPLIT)).status).toBe(201);
    const input = manualPaymentFromData({ kind: "settled", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: await today(w), tender: "Check 1042" });
    const rec = await asMember(w, w.ownerA, (c: pg.PoolClient) =>
      recordManualInbound(c, e.agreementId, key("evt").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!), input),
    );
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 0, receipts: 0, moneyDeliveries: 0 });
    const receivedBy = (await w.pool.query<{ received_by: string }>("select received_by from inbound_event where id = $1", [rec.inboundId])).rows[0]!.received_by;
    expect(receivedBy).toBe(w.ownerA.userId);
    const r = await resumePayments(w.pool, w.requests);
    expect(r.applied).toBeGreaterThanOrEqual(1);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1, moneyDeliveries: 1 });
    const ids = {
      payment_event: [rec.inboundId as string],
      payment_document: (await w.pool.query<{ id: string }>("select id from payment_document where agreement_id = $1", [e.agreementId])).rows.map((x) => x.id),
      delivery: (await w.pool.query<{ id: string }>("select id from delivery where agreement_id = $1 and purpose = 'receipt'", [e.agreementId])).rows.map((x) => x.id),
    };
    for (const [table, list] of Object.entries(ids)) {
      expect(list.length, table).toBeGreaterThanOrEqual(1);
      const { rows } = await w.pool.query<{ action: string; actor_user_id: string | null; actor_link_id: string | null }>(
        "select action, actor_user_id, actor_link_id from audit_event where table_name = $1 and record_id = any($2::text[])",
        [table, list],
      );
      expect(rows.some((x) => x.action === "insert"), `${table} has an insert audit row`).toBe(true);
      for (const row of rows) expect(row, table).toEqual({ action: row.action, actor_user_id: receivedBy, actor_link_id: null });
      observed.push(`resumer audit ${table}: ${rows.length} rows, actor ${rows.map((x) => x.action).join(",")}`);
    }
  });

  describe("6. bad input answers 400, 404, 409 or 413 with a string error, never 500", () => {
    const key6 = () => key("bad");
    const longText = "x".repeat(200_000);
    const withKey = (o: Record<string, unknown>) => ({ idempotencyKey: key6(), ...o });
    const cases = (): Array<{ route: string; path: string; label: string; raw: string }> => {
      const pays = `/api/agreements/${ea.agreementId}/payments`;
      const sched = `/api/agreements/${ea.agreementId}/payment-schedules`;
      const invs = `/api/agreements/${ea.agreementId}/invoices`;
      const memo = `/api/payment-documents/${invoiceId}/credit-memos`;
      const wd = `/api/agreements/${ea.agreementId}/work-days`;
      const j = JSON.stringify;
      const p = (o: Record<string, unknown>) => j(withKey({ ...settled("1.00", "progress", day), ...o }));
      const s = (o: Record<string, unknown>) => j(withKey({ ...SPLIT, dueUpon: { deposit: "a", progress: "b", final: "c" }, ...o }));
      const out: Array<{ route: string; path: string; label: string; raw: string }> = [];
      const add = (route: string, path: string, label: string, raw: string) => out.push({ route, path, label, raw });
      // payments
      add("payments", pays, "float amount (number)", p({ amount: 1.005 }));
      add("payments", pays, "float amount (three places)", p({ amount: "1.005" }));
      add("payments", pays, "11-digit dollars", p({ amount: "12345678901.00" }));
      add("payments", pays, "2027-02-30", p({ occurredOn: "2027-02-30" }));
      add("payments", pays, "unknown key", p({ surprise: 1 }));
      add("payments", pays, "control character in tender", p({ tender: "Check\u0001 1042" }));
      add("payments", pays, "200 kB tender", p({ tender: longText }));
      add("payments", pays, "array body", "[]");
      add("payments", pays, "string body", j("hello"));
      // schedules
      add("schedules", sched, "float amount (number)", s({ deposit: 3000.005 }));
      add("schedules", sched, "float amount (three places)", s({ deposit: "3000.005" }));
      add("schedules", sched, "11-digit dollars", s({ final: "12345678901.00" }));
      add("schedules", sched, "unknown key", s({ surprise: 1 }));
      add("schedules", sched, "control character in dueUpon", s({ dueUpon: { deposit: "a\u0001", progress: "b", final: "c" } }));
      add("schedules", sched, "200 kB dueUpon", s({ dueUpon: { deposit: longText, progress: "b", final: "c" } }));
      add("schedules", sched, "array body", "[]");
      add("schedules", sched, "string body", j("hello"));
      // invoices
      add("invoices", invs, "unknown installment", j(withKey({ installment: "bogus" })));
      add("invoices", invs, "unknown key", j(withKey({ installment: "final", surprise: 1 })));
      add("invoices", invs, "200 kB field", j(withKey({ installment: longText })));
      add("invoices", invs, "array body", "[]");
      add("invoices", invs, "string body", j("hello"));
      // credit memos
      add("credit-memos", memo, "float amount (number)", j(withKey({ amount: 1.005, reason: "Goodwill" })));
      add("credit-memos", memo, "float amount (three places)", j(withKey({ amount: "1.005", reason: "Goodwill" })));
      add("credit-memos", memo, "11-digit dollars", j(withKey({ amount: "12345678901.00", reason: "Goodwill" })));
      add("credit-memos", memo, "unknown key", j(withKey({ amount: "1.00", reason: "Goodwill", surprise: 1 })));
      add("credit-memos", memo, "control character in reason", j(withKey({ amount: "1.00", reason: "Good\u0001will" })));
      add("credit-memos", memo, "200 kB reason", j(withKey({ amount: "1.00", reason: longText })));
      add("credit-memos", memo, "array body", "[]");
      add("credit-memos", memo, "string body", j("hello"));
      // work days
      add("work-days", wd, "2027-02-30", j(withKey({ day: "2027-02-30" })));
      add("work-days", wd, "unknown key", j(withKey({ day, surprise: 1 })));
      add("work-days", wd, "control character in note", j(withKey({ day, note: "Tear\u0001off" })));
      add("work-days", wd, "200 kB note", j(withKey({ day, note: longText })));
      add("work-days", wd, "array body", "[]");
      add("work-days", wd, "string body", j("hello"));
      return out;
    };

    it("every bad body is a client error with a string error; the counts do not move", async () => {
      const seen: string[] = [];
      const failures: string[] = [];
      for (const c of cases()) {
        const r = await send(w.ownerA.cookie, "POST", c.path, {}, c.raw);
        seen.push(`${c.route}/${c.label}=${r.status}`);
        if (![400, 404, 409, 413].includes(r.status) || typeof r.body?.error !== "string") failures.push(`${c.route} ${c.label} -> ${r.status} ${r.text.slice(0, 200)}`);
      }
      observed.push(`bad input: ${seen.join(" ")}`);
      expect(failures).toEqual([]);
      expect(await counts(w, ea.agreementId)).toEqual(before);
    });
  });
});
