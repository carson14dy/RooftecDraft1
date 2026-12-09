import { createHash, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";
import { executedAt, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";

// A47 T2: the Index lists and "this list as CSV", by role. Every value is synthetic.

describe.skipIf(!hasDatabase)("A47: the Index lists and the CSV", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let sales: Member;
  const get = (m: Member | null, path: string) => w.request(m, "GET", path);
  const tab = async (m: Member, name: string, query = "") => {
    const r = await get(m, `/api/index/${name}${query}`);
    expect(r.status, `${m.email} ${name}: ${JSON.stringify(r.body)}`).toBe(200);
    return r.body as { tab: string; columns: { key: string; label: string }[]; rows: Record<string, unknown>[]; count: number; amountsWithheld?: boolean };
  };
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const retire = async (projectId: string) => {
    const revision = (await w.pool.query("select revision from project where id = $1", [projectId])).rows[0].revision;
    const r = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/retire`, { reason: "no_response", revision });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };
  const number = async (projectId: string): Promise<string> => `P-${(await w.pool.query("select job_number from project where id = $1", [projectId])).rows[0].job_number}`;
  const doc = async (projectId: string, kind: string) => {
    const bytes = Buffer.from(`%PDF-1.4\n% synthetic ${kind} ${randomUUID()}\n%%EOF\n`, "latin1");
    const r = await w.send(w.ownerA, "POST", `/api/projects/${projectId}/job-documents`, bytes, { "content-type": "application/pdf", "x-rooftec-idempotency-key": `a47-${randomUUID()}`, "x-rooftec-kind": kind });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };

  let open: string, other: string, archived: string, deleted: string, formula: string;

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    sales = w.estimatorA;
    open = (await newProject(w, w.ownerA, "480 List Ln")).projectId; // sold by Sales
    other = (await newProject(w, w.ownerA, "481 Other Ln")).projectId;
    await w.pool.query("update project set sold_by = null where id = $1", [other]); // not Sales' job
    archived = (await newProject(w, w.ownerA, "482 Archive Ln")).projectId;
    await retire(archived);
    deleted = (await newProject(w, w.ownerA, "483 Deleted Ln")).projectId;
    await retire(deleted);
    const d = await w.request(w.ownerA, "POST", `/api/index/jobs/${deleted}/delete`, { idempotencyKey: `a47-${randomUUID()}`, note: "dup" });
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    formula = (await newProject(w, w.ownerA, '=SUM(1,2) "x"')).projectId;
    // A customer on the open job, a photo, and two documents: an inspection report (no amount) and a receipt (a customer amount).
    const ct = await w.pool.query("insert into contact (company_id, name) values ($1, 'Sample Customer') returning id", [w.companyA]);
    await w.pool.query("insert into project_contact (company_id, project_id, contact_id, role, is_primary) values ($1, $2, $3, 'owner', true)", [w.companyA, open, ct.rows[0].id]);
    await doc(open, "inspection_document");
    await doc(open, "receipt");
    await doc(deleted, "inspection_document");
    for (const p of [open, deleted]) {
      await w.pool.query(
        "insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256) values ($1, $2, $3, 'before_work', $4, now(), 'image/jpeg', 10, $5)",
        [randomUUID(), w.companyA, p, w.ownerA.userId, sha(p)],
      );
    }
  }, 120_000);
  afterAll(async () => w?.close());

  it("Jobs: open jobs only, the columns of the design, unknown stays null, the balance a word", async () => {
    const t = await tab(w.ownerA, "jobs");
    expect(t.columns.map((c) => c.label)).toEqual(["P-number", "Address", "Customer", "Step", "Accountable", "Last worked", "Source", "Contract", "Balance"]);
    const byNo = new Map(t.rows.map((r) => [r.jobNumber, r]));
    expect(byNo.get(await number(open))).toMatchObject({ address: "480 List Ln", customer: "Sample Customer", contract: null, balance: "Unknown", source: "phone_call" });
    expect(byNo.has(await number(other))).toBe(true);
    expect(byNo.has(await number(archived))).toBe(false); // retired jobs live in the Archive
    expect(byNo.has(await number(deleted))).toBe(false);
  });

  it("role matrix: Owner, Project manager and Sales read; Sales only own jobs; the General contractor no amount and no customer; Crew and signed out refused", async () => {
    const no = { open: await number(open), other: await number(other) };
    const nums = async (m: Member) => (await tab(m, "jobs")).rows.map((r) => r.jobNumber);
    expect(await nums(pm)).toEqual(expect.arrayContaining([no.open, no.other]));
    const s = await nums(sales);
    expect(s).toContain(no.open);
    expect(s).not.toContain(no.other);
    const g = await tab(gc, "jobs");
    expect(g.rows.map((r) => r.jobNumber)).toEqual(expect.arrayContaining([no.open, no.other]));
    expect(g.rows.every((r) => r.contract === null && r.customer === null)).toBe(true);
    expect(g.amountsWithheld).toBe(true);
    expect((await get(w.crewA, "/api/index/jobs")).status).toBe(403);
    expect((await get(null, "/api/index/jobs")).status).toBe(401);
    expect((await get(w.ownerB, "/api/index/nonsense")).status).toBe(404);
    // Another company sees none of company A's jobs.
    expect((await tab(w.ownerB, "jobs")).rows.map((r) => r.jobNumber)).not.toContain(no.open);
  });

  it("Archive is retired and not deleted; Properties and Photos leave a deleted job out and follow Sales' scope", async () => {
    const a = await tab(w.ownerA, "archive");
    expect(a.rows.map((r) => r.address)).toContain("482 Archive Ln");
    expect(a.rows.map((r) => r.address)).not.toContain("483 Deleted Ln");
    expect(a.rows.find((r) => r.address === "482 Archive Ln")).toMatchObject({ reason: "no_response" });
    expect((await tab(gc, "archive")).rows.length).toBe(a.rows.length);

    const p = (await tab(w.ownerA, "properties")).rows.map((r) => r.address);
    expect(p).toEqual(expect.arrayContaining(["480 List Ln", "481 Other Ln", "482 Archive Ln"]));
    expect(p).not.toContain("483 Deleted Ln");
    const ps = (await tab(sales, "properties")).rows.map((r) => r.address);
    expect(ps).toContain("480 List Ln");
    expect(ps).not.toContain("481 Other Ln");

    const ph = await tab(w.ownerA, "photos");
    expect(ph.rows.map((r) => r.address)).toEqual(["480 List Ln"]);
    expect(ph.rows[0]).toMatchObject({ stage: "before_work", state: "Not backed up yet" });
    expect((await tab(gc, "photos")).count).toBe(1);
  });

  it("Documents: the General contractor only without a customer amount; Sales no receipt; a deleted job's document is not listed", async () => {
    const kinds = async (m: Member) => (await tab(m, "documents")).rows.map((r) => `${r.kind}`).sort();
    expect(await kinds(w.ownerA)).toEqual(["Inspection report", "Receipt"]);
    expect(await kinds(pm)).toEqual(["Inspection report", "Receipt"]);
    expect(await kinds(sales)).toEqual(["Inspection report"]);
    expect(await kinds(gc)).toEqual(["Inspection report"]);
    expect((await tab(gc, "documents")).rows[0]!.fingerprint).toBeNull();
    expect((await tab(w.ownerA, "documents")).rows[0]!.fingerprint).toMatch(/^[0-9a-f]{4}…[0-9a-f]{4}$/);
  });

  it("Deleted: Owner/Admin only; inside the window by default, past it with older=true, with Record, What it was, Deleted by, When, Restorable until", async () => {
    for (const m of [pm, sales, gc, w.crewA]) expect((await get(m, "/api/index/deleted")).status, m.email).toBe(403);
    expect((await get(null, "/api/index/deleted")).status).toBe(401);
    const t = await tab(w.ownerA, "deleted");
    expect(t.columns.map((c) => c.label)).toEqual(["Record", "What it was", "Deleted by", "When", "Restorable until"]);
    expect(t.rows).toHaveLength(1);
    const r = t.rows[0]!;
    expect(r).toMatchObject({ jobNumber: await number(deleted), what: "483 Deleted Ln" });
    expect(r.deletedBy).not.toBeNull();
    expect((Date.parse(r.restorableUntil as string) - Date.parse(r.deletedAt as string)) / 86_400_000).toBeCloseTo(90, 5);
    expect((await tab(w.ownerA, "deleted", "?older=true")).rows).toHaveLength(0);
    // Past the window the job moves to the older filter, still listed (restorable), never erased.
    await w.pool.query("update project set deleted_at = now() - interval '200 days' where id = $1", [deleted]);
    expect((await tab(w.ownerA, "deleted")).rows).toHaveLength(0);
    const old = await tab(w.ownerA, "deleted", "?older=true");
    expect(old.rows.map((x) => x.jobNumber)).toEqual([await number(deleted)]);
  });

  it("CSV: Owner/Admin only, formulas escaped, RFC 4180 quoting, a deleted job left out", async () => {
    for (const m of [pm, sales, gc, w.crewA]) expect((await get(m, "/api/index/jobs.csv")).status, m.email).toBe(403);
    expect((await get(null, "/api/index/jobs.csv")).status).toBe(401);
    expect((await get(w.ownerA, "/api/index/nonsense.csv")).status).toBe(404);
    const r = await w.fetchBytes(w.ownerA, "/api/index/jobs.csv");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/^text\/csv/);
    expect(r.headers.get("content-disposition")).toContain("index-jobs.csv");
    const text = r.bytes.toString("utf8");
    const lines = text.split("\r\n");
    expect(lines[0]).toBe("P-number,Address,Customer,Step,Accountable,Last worked,Source,Contract,Balance");
    // The address =SUM(1,2) "x": escaped first, then quoted with its quote doubled.
    expect(text).toContain(`"'=SUM(1,2) ""x"""`);
    expect(text).not.toContain("483 Deleted Ln");
    expect(text.endsWith("\r\n")).toBe(true);
    expect(lines.find((l) => l.includes("480 List Ln"))).toContain("Sample Customer");
    // The Deleted tab as CSV is Owner/Admin too.
    expect((await w.fetchBytes(w.ownerA, "/api/index/deleted.csv?older=true")).bytes.toString("utf8").split("\r\n")[0]).toBe("Record,What it was,Deleted by,When,Restorable until");
    expect(formula).toBeTruthy();
  });
});

describe.skipIf(!hasDatabase)("A47: the Jobs tab's Contract and Balance follow the amount rule", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let gabe: Member;
  let eli: Member;
  let jobNo: string;

  beforeAll(async () => {
    w = await paymentApiWorld("a47");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli@company-a.test");
    const job = await executedAt(w, "10000.00");
    await w.pool.query("update project set sold_by = $2 where id = $1", [job.projectId, gabe.userId]);
    expect((await postSchedule(w, job.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await pay(w, job.agreementId, settled("3000.00", "deposit", await today(w)))).status).toBe(201);
    jobNo = `P-${(await w.pool.query("select job_number from project where id = $1", [job.projectId])).rows[0].job_number}`;
  }, 240_000);
  afterAll(async () => w?.close());

  const row = async (m: Member) => {
    const r = await w.request(m, "GET", "/api/index/jobs");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return { body: r.body, row: r.body.rows.find((x: { jobNumber: string }) => x.jobNumber === jobNo) };
  };

  it("the Owner, the Project manager and the seller read the contract; another seller does not see the job; the General contractor reads no amount", async () => {
    for (const m of [w.ownerA, pm, gabe]) expect((await row(m)).row, m.email).toMatchObject({ contract: "10000.00", balance: "Outstanding" });
    expect((await row(eli)).row).toBeUndefined();
    const g = await row(gc);
    expect(g.row).toMatchObject({ contract: null, balance: "Not paid" });
    expect(g.body.amountsWithheld).toBe(true);
    const csv = (await w.fetchBytes(w.ownerA, "/api/index/jobs.csv")).bytes.toString("utf8");
    expect(csv).toContain("10000.00,Outstanding");
  });
});
