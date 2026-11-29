import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sha256 } from "./agreement-helpers";
import { hasDatabase, keysOf, type Member, type World } from "./helpers";
import { executedAt, paymentApiWorld, postSchedule, type ExecutedAt } from "./payment-api-helpers";
import { CASH, headOf, key } from "./quote-helpers";
import { signedChange } from "./t15-api-helpers";

// A9 (plan section 10, t15-tenancy-roles; B1 tenancy and role lines): one data-driven table of every change-order route, built
// in one shared world with company A's ids. The routes of A10 and A11 add their rows when those tasks land. For each route: signed out is 401; Crew, an Estimator (without
// grants, with the readiness grant, with the internal-cost grant) get the status the route's module defines; company B's
// Owner/Admin on company A's ids is 404 (never 403, never data); the Owner/Admin's own request succeeds with the body
// the table builds (so every refusal above is a refusal of a valid request). A refused request writes no row. No body
// that Crew or an Estimator reaches carries a dollar sign or a money key, except where the route's own contract allows
// it for that role. Every value is synthetic.

const MONEY_KEY = /(cents|price|cost|total|rate|margin|amount|balance|paid|due)/i;

type Exp = number | readonly number[];
type Role = "estimator" | "estimator_cost";
type Who = "owner" | "other" | "crew" | "estimator" | "none";
interface Req {
  path: string;
  body?: unknown;
  bytes?: Buffer;
  headers?: Record<string, string>;
}
interface Row {
  name: string;
  method: "GET" | "POST" | "PATCH";
  /** The request, with the ids current now, for who sends it (an Owner/Admin's decision names a crew member on its behalf). */
  build: (who: Who) => Promise<Req>;
  /** Raw bytes come back (a download): the body is not JSON. */
  fetch?: boolean;
  /** The Owner/Admin's own request; null when the table leaves it out (the route has no id and would only add rows). */
  owner: Exp | null;
  crew: Exp;
  est: Exp;
  estReadiness?: Exp;
  estCost?: Exp;
  /** Company B's Owner/Admin; null for routes with no company A id in them (they act on B's own company). */
  other: Exp | null;
  /** A's ids that company B's answer must not contain (list routes with no id of their own). */
  leaks?: () => string[];
  /** Runs after the Owner/Admin's successful request (the table keeps ids the later rows act on). */
  after?: (body: any) => void;
  /** Roles whose success body may carry money by the route's own contract. */
  moneyOk?: Role[];
}

const isOk = (status: number, exp: Exp) => (typeof exp === "number" ? status === exp : exp.includes(status));
const show = (exp: Exp) => (typeof exp === "number" ? String(exp) : exp.join("|"));

describe.skipIf(!hasDatabase)("T15 tenancy and roles: every new route", () => {
  let w: World;
  const one = async <T = Record<string, string>>(sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows[0] as T;
  const count = async (sql: string, params: unknown[] = []) => Number((await one<{ n: string }>(sql, params)).n);

  // company A's ids
  let X: ExecutedAt; // the change-order chain
  let Y: ExecutedAt; // a typed-total change prepare
  /** The change version the change rows act on: the one the Owner/Admin prepared, then approved, filed and accepted. */
  let changeFocus: string | null = null;

  const post = (m: Member | null, path: string, body: unknown) => w.request(m, "POST", path, body);
  async function scheduled(total = "10000.00"): Promise<ExecutedAt> {
    const e = await executedAt(w, total);
    const s = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return e;
  }
  // ---- heads, read when a request is built ----
  const headChange = async (projectId: string) => {
    if (changeFocus !== null) return changeFocus;
    const r = await w.request(w.ownerA, "GET", `/api/projects/${projectId}/change-orders`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.changes.at(-1).versionId as string;
  };
  const revisionOf = async (table: string, id: string) => Number((await one<{ r: string }>(`select revision::text as r from ${table} where id = $1`, [id])).r);

  beforeAll(async () => {
    w = await paymentApiWorld("a9roles");
    X = await scheduled();
    Y = await scheduled();
  }, 300_000);
  afterAll(async () => w?.close());

  // ---------------------------------------------------------------- the table
  const PROJECT = (e: ExecutedAt, tail: string) => `/api/projects/${e.projectId}/${tail}`;
  const idem = () => key("rt");
  const table = (): Row[] => [
    // ---- change orders
    {
      name: "change prepare, typed total", method: "POST", owner: 201, crew: 403, est: 403, other: 404,
      build: async () => ({ path: PROJECT(Y, "quote-versions"), body: { idempotencyKey: idem(), pricing: { mode: "final-entered", total: "11200.00" }, changeOrder: { kind: "price", reason: "Synthetic: added work after signing.", midInstall: false }, expectedHeadVersionId: await headOf(w, w.ownerA, Y.projectId) } }),
    },
    {
      name: "change prepare, re-frozen direct rate", method: "POST", owner: 201, after: (b) => { changeFocus = b.version.id; }, crew: 403, est: 201, other: 404, moneyOk: ["estimator", "estimator_cost"],
      build: async () => ({ path: PROJECT(X, "quote-versions"), body: { idempotencyKey: idem(), pricing: CASH, changeOrder: { kind: "scope", reason: "Synthetic: re-frozen at the direct rate.", midInstall: false }, expectedHeadVersionId: await headOf(w, w.ownerA, X.projectId) } }),
    },
    {
      name: "change approve", method: "POST", owner: 200, crew: 403, est: 403, other: 404,
      build: async () => {
        const id = await headChange(X.projectId);
        const v = await w.request(w.ownerA, "GET", `/api/quote-versions/${id}`);
        return { path: `/api/quote-versions/${id}/approve`, body: { revision: v.body.version.revision, snapshotSha256: v.body.hashes.snapshotSha256 } };
      },
    },
    {
      name: "change return file upload", method: "POST", owner: 201, crew: 403, est: 403, other: 404,
      build: async () => {
        const bytes = signedChange();
        return { path: `/api/quote-versions/${await headChange(X.projectId)}/change-return-files`, bytes, headers: { "content-type": "application/pdf", "x-rooftec-sha256": sha256Of(bytes), "x-rooftec-idempotency-key": idem(), "x-rooftec-method": "pdf_returned" } };
      },
    },
    {
      name: "change return file download", method: "GET", fetch: true, owner: 200, crew: 403, est: 403, other: 404,
      build: async () => {
        const id = await headChange(X.projectId);
        const f = await one<{ id: string }>("select id from change_order_return_file where version_id = $1 limit 1", [id]);
        return { path: `/api/quote-versions/${id}/change-return-files/${f.id}` };
      },
    },
    {
      name: "change accept", method: "POST", owner: 200, crew: 403, est: 403, other: 404,
      build: async (who) => {
        const id = await headChange(X.projectId);
        const f = await one<{ id: string }>("select id from change_order_return_file where version_id = $1 limit 1", [id]);
        // Company B cannot see the version, so the route cannot tell it is a change: B's body also carries the ordinary
        // quote's accept fields, so that the 404 (not a body check) is what answers.
        const plain = who === "other" ? { documentSha256: "0".repeat(64), method: "signed_paper" } : {};
        return { path: `/api/quote-versions/${id}/accept`, body: { revision: await revisionOf("estimate_version", id), idempotencyKey: idem(), returnFileId: f.id, note: "Synthetic: the customer signed the printed change order.", ...plain } };
      },
    },
    { name: "change orders read", method: "GET", owner: 200, crew: 403, est: 403, other: 404, build: async () => ({ path: PROJECT(X, "change-orders") }) },
  ];
  const sha256Of = (b: Buffer) => sha256(b.toString("latin1"));

  // ---------------------------------------------------------------- the runner
  async function go(m: Member | null, row: Row, req: Req): Promise<{ status: number; body: any; text: string }> {
    if (row.fetch) {
      const r = await w.fetchBytes(m, req.path);
      return { status: r.status, body: {}, text: r.bytes.toString("latin1") };
    }
    const r = req.bytes ? await w.send(m, row.method, req.path, req.bytes, req.headers ?? {}) : await w.request(m, row.method, req.path, req.body);
    return { status: r.status, body: r.body, text: JSON.stringify(r.body ?? null) };
  }
  const label = (who: string, row: Row, req: Req, status: number, text: string) => `${who}: ${row.name} ${row.method} ${req.path} -> ${status} ${text.slice(0, 300)}`;

  const COUNT_TABLES = [
    "project", "estimate_version", "change_order", "change_order_return_file", "payment_schedule", "evidence", "delivery",
  ];
  const snapshot = async () =>
    (await w.pool.query<{ s: string }>(`select concat_ws(',', ${COUNT_TABLES.map((t) => `(select count(*) from ${t})`).join(", ")}) as s`)).rows[0]!.s;

  const moneyFree = (who: string, row: Row, req: Req, r: { status: number; body: any; text: string }, role: Role | null) => {
    if (r.status < 200 || r.status >= 300 || row.fetch) return;
    if (role !== null && row.moneyOk?.includes(role)) return;
    expect(r.text, label(who, row, req, r.status, "carries a dollar sign")).not.toContain("$");
    expect([...keysOf(r.body)].filter((k) => MONEY_KEY.test(k)), label(who, row, req, r.status, "carries a money key")).toEqual([]);
  };

  async function setGrants(grants: { readinessGrant: boolean; internalCostGrant: boolean }) {
    const members = await w.request(w.ownerA, "GET", "/api/members");
    const row = members.body.find((m: { user_id: string }) => m.user_id === w.estimatorA.userId);
    const patched = await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: "estimator", revision: row.revision, historyConfirmGrant: false, ...grants });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    const me = await w.request(w.estimatorA, "GET", "/api/me");
    expect(me.body).toMatchObject(grants);
  }

  // The table runs in this order so each row's ids exist: Owner/Admin first (it builds the state), then every refusal.
  describe("the table", () => {
    it("the Owner/Admin's own request succeeds on every row (so the refusals below refuse valid requests)", async () => {
      for (const row of table()) {
        if (row.owner === null) continue;
        const req = await row.build("owner");
        const r = await go(w.ownerA, row, req);
        expect(isOk(r.status, row.owner), label("owner", row, req, r.status, `${r.text} (expected ${show(row.owner)})`)).toBe(true);
        row.after?.(r.body);
      }
    });

    it("signed out is 401, Crew and an Estimator get the table's status, company B's Owner/Admin gets 404; refusals write nothing", async () => {
      for (const row of table()) {
        const attempts: { who: string; member: Member | null; exp: Exp; role: Role | null }[] = [
          { who: "no session", member: null, exp: 401, role: null },
          { who: "crew", member: w.crewA, exp: row.crew, role: null },
          { who: "estimator", member: w.estimatorA, exp: row.est, role: "estimator" },
          ...(row.other === null ? [] : [{ who: "company B owner", member: w.ownerB, exp: row.other, role: null }]),
        ];
        for (const a of attempts) {
          const req = await row.build(a.who === "company B owner" ? "other" : a.who === "crew" ? "crew" : a.who === "estimator" ? "estimator" : "none");
          const before = await snapshot();
          const r = await go(a.member, row, req);
          const msg = label(a.who, row, req, r.status, `${r.text} (expected ${show(a.exp)})`);
          expect(isOk(r.status, a.exp), msg).toBe(true);
          if (r.status >= 400) expect(await snapshot(), `${msg}: a refused request wrote a row`).toBe(before);
          if (a.who === "company B owner" && row.leaks) for (const id of row.leaks()) expect(r.text, msg).not.toContain(id);
          if (a.who === "company B owner" && r.status === 404) expect(r.text, msg).not.toMatch(/forbidden/i);
          moneyFree(a.who, row, req, r, a.role);
        }
      }
    });

    it("an Estimator's readiness grant and internal-cost grant add no change-order action: the table's Estimator column holds", async () => {
      for (const grants of [{ readinessGrant: true, internalCostGrant: false }, { readinessGrant: false, internalCostGrant: true }]) {
        await setGrants(grants);
        for (const row of table()) {
          const req = await row.build("estimator");
          const before = await snapshot();
          const r = await go(w.estimatorA, row, req);
          const msg = label(`estimator + ${JSON.stringify(grants)}`, row, req, r.status, `${r.text} (expected ${show(row.est)})`);
          expect(isOk(r.status, row.est), msg).toBe(true);
          if (r.status >= 400) expect(await snapshot(), `${msg}: a refused request wrote a row`).toBe(before);
          moneyFree("estimator + grant", row, req, r, "estimator");
        }
      }
      await setGrants({ readinessGrant: false, internalCostGrant: false });
    });

    it("B's own company is untouched by A's table", async () => {
      for (const t of ["project", "estimate_version", "change_order", "change_order_return_file"]) {
        expect(await count(`select count(*) as n from ${t} where company_id = $1`, [w.companyB]), `${t} rows of company B`).toBe(0);
      }
    });
  });
});
