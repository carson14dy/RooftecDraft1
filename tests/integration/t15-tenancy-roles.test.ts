import { randomBytes, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, backdateExecution, sha256 } from "./agreement-helpers";
import { hasDatabase, keysOf, type Member, type World } from "./helpers";
import { executedAt, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { CASH, headOf, key } from "./quote-helpers";
import { signedChange } from "./t15-api-helpers";

// A9, A10, A11 and A12a (plan section 10, t15-tenancy-roles; B1 tenancy and role lines): one data-driven table of every change-order,
// crew-record, job-document, work-order, schedule, permit, site-review, material-day, lien-days, material, supplier, cost-entry,
// pick-list, readiness, project-summary, closeout, warranty-record and labor-warranty-years route, built in one shared world with
// company A's ids. For each route: signed out is 401; Crew, an Estimator (without
// grants, with the readiness grant, with the internal-cost grant) get the status the route's module defines; company B's
// Owner/Admin on company A's ids is 404 (never 403, never data); the Owner/Admin's own request succeeds with the body
// the table builds (so every refusal above is a refusal of a valid request). A refused request writes no row. No body
// that Crew or an Estimator reaches carries a dollar sign or a money key, except where the route's own contract allows
// it for that role. Every value is synthetic.

const pdf = (label: string) => Buffer.from(`%PDF-1.4\n% synthetic ${label} ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");
const jpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(600)]);

const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"] as const;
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
  let memberCM = "";
  let memberCM2 = "";
  let W: ExecutedAt; // assigned to Crew: work orders, schedule entries, job documents, the permit
  let R: ExecutedAt; // ready, unsigned: readiness rows
  let M: ExecutedAt; // materials, with a shorted line
  let supplierId = "";
  let orderM = "";
  let lineM = "";
  let C: ExecutedAt; // closeout
  let U: ExecutedAt; // not assigned to Crew
  let woU = "";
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
  const headWarranty = async (projectId: string) =>
    (await w.pool.query<{ id: string }>("select x.id from warranty_record x where x.project_id = $1 and not exists (select 1 from warranty_record n where n.supersedes_id = x.id)", [projectId])).rows[0]?.id ?? null;
  const headDoc = async (projectId: string, kind: string) =>
    (await w.pool.query<{ id: string }>("select x.id from closeout_document x where x.project_id = $1 and x.kind = $2 and not exists (select 1 from closeout_document n where n.supersedes_id = x.id)", [projectId, kind])).rows[0]?.id ?? null;
  const headChange = async (projectId: string) => {
    if (changeFocus !== null) return changeFocus;
    const r = await w.request(w.ownerA, "GET", `/api/projects/${projectId}/change-orders`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.changes.at(-1).versionId as string;
  };
  async function addPhoto(projectId: string, stage: string): Promise<void> {
    const id = randomUUID();
    const ev = await w.pool.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, id]);
    await w.pool.query(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
       values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
      [id, w.companyA, projectId, stage, w.crewA.userId, sha256(id), `blob/${id}`, ev.rows[0]!.id],
    );
  }
  async function crewMember(userId: string | null, name: string): Promise<string> {
    const r = await post(w.ownerA, "/api/crew-members", { idempotencyKey: key("crew"), displayName: name, trades: ["shingle"], ...(userId ? { userId } : {}), form1099: false });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const id = r.body.crewMember.id as string;
    const ins = await w.send(w.ownerA, "POST", `/api/crew-members/${id}/documents`, pdf("insurance"), {
      "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "insurance_certificate", "x-rooftec-expires-on": "2099-12-31",
    });
    expect(ins.status, JSON.stringify(ins.body)).toBe(201);
    return id;
  }
  async function issueWorkOrder(e: ExecutedAt, head: string | null = null): Promise<string> {
    const r = await post(w.ownerA, `/api/projects/${e.projectId}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: head, notes: ["Tarp the porch before tear-off."] });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.workOrder.id as string;
  }
  const headWo = async (projectId: string) => (await one<{ id: string }>("select id from work_order_version where project_id = $1 order by number desc limit 1", [projectId])).id;
  const headEntry = async (projectId: string, kind = "install") =>
    (await w.pool.query<{ id: string }>("select e.id from schedule_entry e where e.project_id = $1 and e.kind = $2 and not exists (select 1 from schedule_entry n where n.supersedes_id = e.id)", [projectId, kind])).rows[0]?.id ?? null;
  const revisionOf = async (table: string, id: string) => Number((await one<{ r: string }>(`select revision::text as r from ${table} where id = $1`, [id])).r);

  async function release(e: ExecutedAt) {
    await backdateExecution(w, e.agreementId, 30);
    const page = await agreementOf(w, e.projectId);
    const rel = await post(w.ownerA, `/api/agreements/${e.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended" } });
    expect(rel.status, JSON.stringify(rel.body)).toBe(200);
  }
  /** The FX11 base world through the routes: ready and unsigned. */
  async function readyWorld(): Promise<ExecutedAt> {
    const e = await scheduled();
    const pid = e.projectId;
    expect((await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)))).status).toBe(201);
    await release(e);
    expect((await post(w.ownerA, `/api/projects/${pid}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" })).status).toBe(201);
    expect((await post(w.ownerA, `/api/projects/${pid}/crew`, { userId: w.crewA.userId })).status).toBe(201);
    const entry = await post(w.ownerA, `/api/projects/${pid}/schedule-entries`, {
      idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: null, startsOn: "2027-03-01", endsOn: "2027-03-02", status: "confirmed", confirmationNote: "Customer confirmed by phone", crewMemberId: memberCM,
    });
    expect(entry.status, JSON.stringify(entry.body)).toBe(201);
    expect((await post(w.ownerA, `/api/projects/${pid}/site-reviews`, { idempotencyKey: key("review"), scheduleEntryId: entry.body.entry.id, weatherOk: true, siteOk: true })).status).toBe(201);
    const wo = await issueWorkOrder(e);
    const acc = await post(w.crewA, `/api/work-orders/${wo}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Crew One" });
    expect(acc.status, JSON.stringify(acc.body)).toBe(201);
    const mats = await w.request(w.ownerA, "GET", `/api/projects/${pid}/materials`);
    const lines = (mats.body.orders.flatMap((o: { lines: { id: string; ordered: string | null }[] }) => o.lines) as { id: string; ordered: string | null }[]).filter((l) => l.ordered !== null);
    for (const l of lines) {
      for (const kind of ["purchase", "delivered"]) {
        const r = await post(w.ownerA, `/api/material-order-lines/${l.id}/events`, { idempotencyKey: key("ev"), kind, units: l.ordered, occurredOn: await today(w) });
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      }
    }
    return e;
  }

  beforeAll(async () => {
    w = await paymentApiWorld("a9roles");
    X = await scheduled();
    Y = await scheduled();
    memberCM = await crewMember(w.crewA.userId, "Synthetic Crew One");
    memberCM2 = await crewMember(null, "Synthetic Crew Two");
    W = await executedAt(w, "10000.00");
    expect((await post(w.ownerA, `/api/projects/${W.projectId}/crew`, { userId: w.crewA.userId })).status).toBe(201);
    await issueWorkOrder(W);
    U = await executedAt(w, "10000.00");
    woU = await issueWorkOrder(U);
    R = await readyWorld();
    M = await executedAt(w, "10000.00");
    await release(M);
    const mats = await w.request(w.ownerA, "GET", `/api/projects/${M.projectId}/materials`);
    orderM = mats.body.orders[0].id;
    lineM = (mats.body.orders[0].lines as { id: string; ordered: string | null }[]).find((l) => l.ordered !== null && BigInt(l.ordered) >= 6n)!.id;
    expect((await post(w.ownerA, `/api/material-order-lines/${lineM}/events`, { idempotencyKey: key("ev"), kind: "shorted", units: 4, occurredOn: await today(w) })).status).toBe(201);
    const sup = await post(w.ownerA, "/api/suppliers", { idempotencyKey: key("sup"), name: "Synthetic Lumber", kind: "local" });
    expect(sup.status, JSON.stringify(sup.body)).toBe(201);
    supplierId = sup.body.supplier.id;
    C = await scheduled();
    for (const s of STAGES) await addPhoto(C.projectId, s);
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
    // ---- crew records
    { name: "crew members read", method: "GET", owner: 200, crew: 403, est: 403, other: 200, leaks: () => [memberCM, memberCM2], build: async () => ({ path: "/api/crew-members" }) },
    { name: "crew member create", method: "POST", owner: 201, crew: 403, est: 403, other: null, build: async () => ({ path: "/api/crew-members", body: { idempotencyKey: idem(), displayName: "Synthetic Crew Five", trades: [], form1099: null } }) },
    {
      name: "crew member update", method: "PATCH", owner: 200, crew: 403, est: 403, other: 404,
      build: async () => ({ path: `/api/crew-members/${memberCM2}`, body: { revision: await revisionOf("crew_member", memberCM2), payTo: "Synthetic Crew Two LLC" } }),
    },
    {
      name: "crew member document", method: "POST", owner: 201, crew: 403, est: 403, other: 404,
      build: async () => ({ path: `/api/crew-members/${memberCM2}/documents`, bytes: pdf("sub"), headers: { "content-type": "application/pdf", "x-rooftec-idempotency-key": idem(), "x-rooftec-kind": "subcontract" } }),
    },
    { name: "crew member 1099 view", method: "GET", owner: 200, crew: 403, est: 403, other: 404, build: async () => ({ path: `/api/crew-members/${memberCM2}/1099` }) },
    // ---- job documents (a delivery photo keeps its pre-A28 filers; a permit file takes the A28 S3 filers, migration 102: Sales file on the job they sold, the world's project W)
    {
      name: "job document upload (delivery photo)", method: "POST", owner: 201, crew: 201, est: 403, other: 404,
      build: async () => ({ path: PROJECT(W, "job-documents"), bytes: jpeg(), headers: { "content-type": "image/jpeg", "x-rooftec-idempotency-key": idem(), "x-rooftec-kind": "delivery_photo" } }),
    },
    {
      name: "job document upload (permit file)", method: "POST", owner: 201, crew: 403, est: 201, other: 404,
      build: async () => ({ path: PROJECT(W, "job-documents"), bytes: pdf("permit"), headers: { "content-type": "application/pdf", "x-rooftec-idempotency-key": idem(), "x-rooftec-kind": "permit" } }),
    },
    // A28: an older operational kind (a delivery photo) keeps its pre-A28 rule: Owner/Admin open it, Sales and Crew do not (the W34 kinds are in a28-retire-files.test.ts).
    {
      name: "job document download", method: "GET", fetch: true, owner: 200, crew: 403, est: 403, other: 404,
      build: async () => ({ path: `/api/job-documents/${(await one<{ id: string }>("select id from job_document where project_id = $1 and kind = 'delivery_photo' order by created_at desc limit 1", [W.projectId])).id}` }),
    },
    // ---- work orders
    {
      name: "work order issue", method: "POST", owner: 201, crew: 403, est: 403, other: 404,
      build: async () => ({ path: PROJECT(W, "work-orders"), body: { idempotencyKey: idem(), expectedHeadWorkOrderId: await headWo(W.projectId), notes: ["Tarp the porch before tear-off."] } }),
    },
    { name: "crew work order view", method: "GET", owner: 200, crew: 200, est: 403, other: 404, build: async () => ({ path: `/api/crew/jobs/${W.projectId}/work-order` }) },
    {
      name: "work order decision", method: "POST", owner: 201, crew: 201, est: 403, other: 404,
      build: async (who) => ({ path: `/api/work-orders/${await headWo(W.projectId)}/decisions`, body: { idempotencyKey: idem(), decision: "accepted", typedName: "Synthetic Crew One", ...(who === "owner" || who === "other" ? { crewMemberId: memberCM2 } : {}) } }),
    },
    // ---- production records
    {
      name: "schedule entry", method: "POST", owner: 201, crew: 403, est: 403, other: 404,
      build: async () => ({ path: PROJECT(W, "schedule-entries"), body: { idempotencyKey: idem(), kind: "install", expectedHeadEntryId: await headEntry(W.projectId), startsOn: "2027-03-01", endsOn: "2027-03-02", status: "tentative", crewMemberId: memberCM, ...(await headEntry(W.projectId) ? { rescheduleReason: "customer" } : {}) } }),
    },
    // The permit record (1.4g): the Project manager and Sales (an Estimator here, with or without any grant) read it and are refused every write.
    { name: "permit write", method: "POST", owner: 201, crew: 403, est: 403, other: 404, build: async () => ({ path: PROJECT(W, "permits"), body: { idempotencyKey: idem(), expectedCurrentPermitId: null, permitRequired: "yes", status: "drafted", authority: "City of Sioux Falls", fee: "125.00" } }) },
    { name: "permit read", method: "GET", owner: 200, crew: 403, est: 200, other: 404, moneyOk: ["estimator_cost"], build: async () => ({ path: PROJECT(W, "permit") }) },
    {
      name: "site review", method: "POST", owner: 201, crew: 403, est: 403, estReadiness: 201, other: 404,
      build: async () => ({ path: PROJECT(W, "site-reviews"), body: { idempotencyKey: idem(), scheduleEntryId: await headEntry(W.projectId), weatherOk: true, siteOk: true } }),
    },
    // ---- materials (A11)
    // A14: Sales read Materials as the design table says ("Status and quantities, no prices"); the prices stay behind the cost grant.
    { name: "materials read", method: "GET", owner: 200, crew: 403, est: 200, estCost: 200, other: 404, moneyOk: ["estimator_cost"], build: async () => ({ path: PROJECT(M, "materials") }) },
    {
      name: "material order from a change", method: "POST", owner: 409, crew: 403, est: 403, other: 404,
      build: async () => ({ path: PROJECT(X, "material-orders"), body: { idempotencyKey: idem(), changeVersionId: await headChange(X.projectId), fulfilment: "undecided" } }),
    },
    {
      name: "material event", method: "POST", owner: 201, crew: 403, est: 403, other: 404,
      build: async () => ({ path: `/api/material-order-lines/${lineM}/events`, body: { idempotencyKey: idem(), kind: "supplier_ack", units: 1, occurredOn: await today(w) } }),
    },
    {
      name: "material reorder", method: "POST", owner: 201, crew: 403, est: 403, other: 404,
      build: async () => ({ path: `/api/material-order-lines/${lineM}/reorder`, body: { idempotencyKey: idem(), units: 1 } }),
    },
    {
      name: "supplier cost", method: "POST", owner: 201, crew: 403, est: 403, other: 404,
      build: async () => ({ path: `/api/material-orders/${orderM}/supplier-costs`, body: { idempotencyKey: idem(), kind: "supplier_invoice", amount: "10.00", occurredOn: await today(w) } }),
    },
    { name: "suppliers read", method: "GET", owner: 200, crew: 403, est: 403, estCost: 200, other: 200, leaks: () => [supplierId], moneyOk: ["estimator_cost"], build: async () => ({ path: "/api/suppliers" }) },
    { name: "supplier create", method: "POST", owner: 201, crew: 403, est: 403, other: null, build: async () => ({ path: "/api/suppliers", body: { idempotencyKey: idem(), name: "Synthetic Yard", kind: "other" } }) },
    {
      name: "supplier update", method: "PATCH", owner: 200, crew: 403, est: 403, other: 404,
      build: async () => ({ path: `/api/suppliers/${supplierId}`, body: { revision: await revisionOf("supplier", supplierId), name: "Synthetic Lumber Co" } }),
    },
    {
      name: "cost entry", method: "POST", owner: 201, crew: 403, est: 403, other: 404,
      build: async () => ({ path: PROJECT(M, "cost-entries"), body: { idempotencyKey: idem(), lineKey: "materials", state: "estimated", amount: "50.00" } }),
    },
    { name: "pick list PDF", method: "GET", fetch: true, owner: 200, crew: 403, est: 200, estCost: 200, other: 404, moneyOk: ["estimator_cost"], build: async () => ({ path: `/api/material-orders/${orderM}/pick-list.pdf` }) },
    { name: "pick list CSV", method: "GET", fetch: true, owner: 200, crew: 403, est: 200, estCost: 200, other: 404, moneyOk: ["estimator_cost"], build: async () => ({ path: `/api/material-orders/${orderM}/pick-list.csv` }) },
    // ---- readiness (A11): the Project manager is the Estimator role with the readiness grant until A14
    { name: "readiness read", method: "GET", owner: 200, crew: 403, est: 403, estReadiness: 200, other: 404, build: async () => ({ path: PROJECT(R, "readiness") }) },
    {
      name: "readiness sign-off", method: "POST", owner: 201, crew: 403, est: 403, estReadiness: 201, other: 404,
      build: async () => {
        const g = await w.request(w.ownerA, "GET", PROJECT(R, "readiness"));
        return { path: PROJECT(R, "readiness-signoffs"), body: { idempotencyKey: idem(), expectedFactsSha256: g.body.factsSha256 } };
      },
    },
    // ---- lien dates (1.4f)
    {
      name: "material day", method: "POST", owner: 201, crew: 403, est: 403, other: 404,
      build: async () => ({ path: `/api/agreements/${W.agreementId}/material-days`, body: { idempotencyKey: idem(), day: await today(w), kind: "delivery" } }),
    },
    { name: "lien days read", method: "GET", owner: 200, crew: 403, est: 403, other: 200, build: async () => ({ path: "/api/company/lien-days" }) },
    { name: "lien days accept", method: "POST", owner: 201, crew: 403, est: 403, other: null, build: async () => ({ path: "/api/company/lien-days", body: { days: 120 } }) },
    { name: "project summary", method: "GET", owner: 200, crew: 403, est: 403, estReadiness: 200, estCost: 403, other: 404, build: async () => ({ path: PROJECT(W, "summary") }) },
    // ---- closeout
    // A14: Sales read the closeout page as the design table says ("Read; follow-up call and review request draft"), with no money.
    { name: "closeout read", method: "GET", owner: 200, crew: 403, est: 200, other: 404, moneyOk: ["estimator", "estimator_cost"], /* the "paid" flag is the balance word; a14-roles.test.ts proves no amount */ build: async () => ({ path: PROJECT(C, "closeout") }) },
    { name: "punch item", method: "POST", owner: 201, crew: 403, est: 403, other: 404, build: async () => ({ path: PROJECT(C, "punch-items"), body: { idempotencyKey: idem(), text: "Synthetic: re-seal the vent boot", status: "done" } }) },
    { name: "closeout check", method: "POST", owner: 201, crew: 403, est: 403, other: 404, build: async () => ({ path: PROJECT(C, "closeout-checks"), body: { idempotencyKey: idem(), lineKey: "cleanup", done: true } }) },
    { name: "completion record", method: "POST", owner: 201, crew: 403, est: 403, other: 404, build: async () => ({ path: PROJECT(C, "completion"), body: { idempotencyKey: idem(), kind: "physical", completedOn: await today(w) } }) },
    { name: "callback", method: "POST", owner: 201, crew: 403, est: 403, other: 404, build: async () => ({ path: PROJECT(C, "callbacks"), body: { idempotencyKey: idem(), nextAction: "Synthetic: look at the porch flashing" } }) },
    {
      name: "warranty record", method: "POST", owner: 201, crew: 403, est: 403, other: 404,
      build: async () => ({ path: PROJECT(C, "warranty-records"), body: { idempotencyKey: idem(), supersedesId: await headWarranty(C.projectId), product: "Synthetic Shingle", color: "Charcoal", startsOn: await today(w) } }),
    },
    {
      name: "closeout document", method: "POST", owner: 201, crew: 403, est: 403, other: 404,
      build: async () => ({ path: PROJECT(C, "closeout-documents"), body: { idempotencyKey: idem(), kind: "completion_certificate", supersedesId: await headDoc(C.projectId, "completion_certificate") } }),
    },
    {
      name: "closeout document PDF", method: "GET", fetch: true, owner: 200, crew: 403, est: 200, other: 404,
      build: async () => ({ path: `/api/closeout-documents/${await headDoc(C.projectId, "completion_certificate")}/document.pdf` }),
    },
    // ---- company
    { name: "labor warranty read", method: "GET", owner: 200, crew: 403, est: 403, other: 200, build: async () => ({ path: "/api/company/labor-warranty" }) },
    {
      name: "company labor warranty years", method: "PATCH", owner: 200, crew: 403, est: 403, other: null,
      build: async () => {
        const co = await w.request(w.ownerA, "GET", "/api/company");
        return { path: "/api/company", body: { name: co.body.name, revision: co.body.revision, laborWarrantyYears: 2 } };
      },
    },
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
    "crew_member", "crew_document", "job_document", "schedule_entry", "permit", "site_review", "work_order_version", "work_order_acceptance", "material_day",
    "material_order", "material_order_line", "material_event", "supplier", "supplier_cost_event", "cost_entry", "readiness_signoff", "punch_item",
    "closeout_check", "completion_record", "warranty_record", "closeout_document",
  ];
  const snapshot = async () =>
    (await w.pool.query<{ s: string }>(`select concat_ws(',', ${COUNT_TABLES.map((t) => `(select count(*) from ${t})`).join(", ")}, (select coalesce(sum(labor_warranty_years), 0) from company)) as s`)).rows[0]!.s;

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

    it("the Estimator with the readiness grant reaches only the site review; with the internal-cost grant only the fee on the permit read; neither writes the permit", async () => {
      for (const [grants, pick] of [
        [{ readinessGrant: true, internalCostGrant: false }, (row: Row) => row.estReadiness ?? row.est],
        [{ readinessGrant: false, internalCostGrant: true }, (row: Row) => row.estCost ?? row.est],
      ] as const) {
        await setGrants(grants);
        for (const row of table()) {
          const exp = pick(row);
          const req = await row.build("estimator");
          const before = await snapshot();
          const r = await go(w.estimatorA, row, req);
          const msg = label(`estimator + ${JSON.stringify(grants)}`, row, req, r.status, `${r.text} (expected ${show(exp)})`);
          expect(isOk(r.status, exp), msg).toBe(true);
          if (r.status >= 400) expect(await snapshot(), `${msg}: a refused request wrote a row`).toBe(before);
          moneyFree("estimator + grant", row, req, r, grants.internalCostGrant ? "estimator_cost" : "estimator");
        }
      }
      await setGrants({ readinessGrant: false, internalCostGrant: false });
    });

    it("the permit's fee shows to the Owner, and to Sales only with the internal-cost grant; the readiness grant adds nothing to it (the Project manager is a role since A14)", async () => {
      const read = async () => (await w.request(w.estimatorA, "GET", PROJECT(W, "permit"))).body.permit;
      const owner = (await w.request(w.ownerA, "GET", PROJECT(W, "permit"))).body.permit;
      expect(owner.fee).toEqual({ known: true, value: "125.00" });
      expect(owner.cardFee).toEqual({ known: false, reason: "not entered" });
      await setGrants({ readinessGrant: false, internalCostGrant: false });
      expect(Object.keys(await read())).not.toContain("fee");
      await setGrants({ readinessGrant: false, internalCostGrant: true });
      expect((await read()).fee).toEqual({ known: true, value: "125.00" });
      await setGrants({ readinessGrant: true, internalCostGrant: false });
      expect(Object.keys(await read())).not.toContain("fee");
      await setGrants({ readinessGrant: true, internalCostGrant: true });
      expect((await read()).fee).toEqual({ known: true, value: "125.00" });
      await setGrants({ readinessGrant: false, internalCostGrant: false });
    });

    it("B's own company is untouched by A's table, and A's labor warranty years are what A set", async () => {
      // the table's PATCH row typed 2 for company A; the labor-warranty read row reads B's own (unset) company
      expect((await one<{ y: number }>("select labor_warranty_years as y from company where id = $1", [w.companyA])).y).toBe(2);
      expect((await one<{ y: number | null }>("select labor_warranty_years as y from company where id = $1", [w.companyB])).y).toBeNull();
      for (const t of ["project", "estimate_version", "change_order", "change_order_return_file", "crew_member", "permit", "schedule_entry", "work_order_version", "job_document", "material_day", "supplier", "material_order", "readiness_signoff", "punch_item", "closeout_check", "completion_record", "warranty_record", "closeout_document"]) {
        expect(await count(`select count(*) as n from ${t} where company_id = $1`, [w.companyB]), `${t} rows of company B`).toBe(0);
      }
    });
  });

  describe("Crew's reach: its own assigned work only", () => {
    it("an unassigned job: the work order view is 404, a delivery photo is 403, a decision is 403", async () => {
      const view = await w.request(w.crewA, "GET", `/api/crew/jobs/${U.projectId}/work-order`);
      expect(view.status, JSON.stringify(view.body)).toBe(404);
      const doc = await w.send(w.crewA, "POST", `/api/projects/${U.projectId}/job-documents`, jpeg(), { "content-type": "image/jpeg", "x-rooftec-idempotency-key": idem(), "x-rooftec-kind": "delivery_photo" });
      expect(doc.status, JSON.stringify(doc.body)).toBe(403);
      const before = await snapshot();
      const dec = await post(w.crewA, `/api/work-orders/${woU}/decisions`, { idempotencyKey: idem(), decision: "accepted", typedName: "Synthetic Crew One" });
      expect(dec.status, JSON.stringify(dec.body)).toBe(403);
      expect(await snapshot()).toBe(before);
      expect(await count("select count(*) as n from work_order_acceptance where work_order_version_id = $1", [woU])).toBe(0);
    });

    it("the four field kinds on the assigned job are filed; every other kind is 403; each answer is money-free", async () => {
      for (const kind of ["delivery_photo", "return_photo", "shift_code_photo", "field_form"]) {
        const r = await w.send(w.crewA, "POST", PROJECT(W, "job-documents"), jpeg(), { "content-type": "image/jpeg", "x-rooftec-idempotency-key": idem(), "x-rooftec-kind": kind });
        expect(r.status, `${kind} ${JSON.stringify(r.body)}`).toBe(201);
        expect(JSON.stringify(r.body)).not.toContain("$");
        expect([...keysOf(r.body)].filter((k) => MONEY_KEY.test(k))).toEqual([]);
      }
      for (const kind of ["receipt", "w9", "warranty_registration", "inspection_document", "permit", "other"]) {
        const r = await w.send(w.crewA, "POST", PROJECT(W, "job-documents"), pdf(kind), { "content-type": "application/pdf", "x-rooftec-idempotency-key": idem(), "x-rooftec-kind": kind });
        expect(r.status, `${kind} ${JSON.stringify(r.body)}`).toBe(403);
      }
    });

    it("the crew work order view carries no money key and no dollar sign", async () => {
      const r = await w.request(w.crewA, "GET", `/api/crew/jobs/${W.projectId}/work-order`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(JSON.stringify(r.body)).not.toContain("$");
      expect([...keysOf(r.body)].filter((k) => MONEY_KEY.test(k))).toEqual([]);
    });
  });
});
