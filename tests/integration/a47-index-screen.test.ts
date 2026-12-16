import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { seedContact } from "./agreement-helpers";
import { type Member, hasDatabase, newProject, type World } from "./helpers";
import { executedAt, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { key } from "./quote-helpers";
import { formatJobNumber } from "@rooftec/domain";

// A47 screen, ticket S: the Customers and Warranties tabs, closeout documents in Documents, rows that open for the person they are listed to,
// the General contractor's rules, and W5 (a customer merge that would leave two open jobs of one kind on one property is refused).
// Every value is synthetic.

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const AMOUNT_KINDS = ["Quote", "Change order", "Agreement", "Agreement execution record", "Invoice", "Receipt", "Credit memo"];

type Row = Record<string, unknown> & { id: string; href: string | null; canOpen: boolean };
interface Tab { tab: string; columns: { key: string; label: string }[]; rows: Row[]; count: number; canOpenPhotos?: boolean }

describe.skipIf(!hasDatabase)("A47 screen S: the new tabs, rows that open, the General contractor, W5", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let gabe: Member;
  let eli: Member;
  let job: Awaited<ReturnType<typeof executedAt>>;
  let eliJob: { projectId: string; propertyId: string };
  let ownerName: string;
  const FORMULA = '=SUM(1,2) "x"';

  const get = (m: Member | null, path: string) => w.request(m, "GET", path);
  const tab = async (m: Member, name: string): Promise<Tab> => {
    const r = await get(m, `/api/index/${name}`);
    expect(r.status, `${m.email} ${name}: ${JSON.stringify(r.body)}`).toBe(200);
    return r.body as Tab;
  };
  const sources = ["owner", "pm", "gabe", "eli", "gc"] as const;

  async function photo(projectId: string, stage: string, synced: boolean): Promise<string> {
    const id = randomUUID();
    const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(60), Buffer.from([0xff, 0xd9])]);
    const blobKey = `companies/${w.companyA}/photos/${sha(bytes).slice(0, 2)}/${sha(bytes)}`;
    if (synced) {
      mkdirSync(dirname(join(w.blobDir, blobKey)), { recursive: true });
      writeFileSync(join(w.blobDir, blobKey), bytes);
    }
    const ev = await w.pool.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, id]);
    if (synced) {
      await w.pool.query(
        `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
         values ($1, $2, $3, $4, $5, now(), 'image/jpeg', $6, $7, $6, 'synced', $8, $9, $5, now())`,
        [id, w.companyA, projectId, stage, w.crewA.userId, bytes.length, sha(bytes), blobKey, ev.rows[0]!.id],
      );
    } else {
      await w.pool.query("insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256) values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6)", [id, w.companyA, projectId, stage, w.crewA.userId, sha(id)]);
    }
    return id;
  }

  beforeAll(async () => {
    w = await paymentApiWorld("a47screen");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli@company-a.test");
    const day = await today(w);
    job = await executedAt(w, "10000.00");
    await w.pool.query("update project set sold_by = $2 where id = $1", [job.projectId, gabe.userId]);
    ownerName = (await w.pool.query<{ name: string }>("select c.name from contact c join project_contact pc on pc.contact_id = c.id where pc.project_id = $1", [job.projectId])).rows[0]!.name;
    expect((await postSchedule(w, job.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await pay(w, job.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7), Buffer.from([0xff, 0xd9])]);
    for (const kind of ["inspection_document", "other"]) {
      const up = await w.send(w.ownerA, "POST", `/api/projects/${job.projectId}/job-documents`, jpeg, { "x-rooftec-kind": kind, "x-rooftec-idempotency-key": key("jdoc"), "content-type": "image/jpeg" });
      expect(up.status, JSON.stringify(up.body)).toBe(201);
    }
    for (const stage of ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"]) await photo(job.projectId, stage, true);
    await photo(job.projectId, "before_work", false); // not uploaded yet: nobody can open it
    expect((await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/completion`, { idempotencyKey: key("phys"), kind: "physical", completedOn: day })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/closeout-documents`, { idempotencyKey: key("cdoc"), kind: "completion_certificate" })).status).toBe(201);
    const co = await w.request(w.ownerA, "GET", "/api/company");
    expect((await w.request(w.ownerA, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: 7 })).status).toBe(200);
    const rec = await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/warranty-records`, {
      idempotencyKey: key("war"), product: "=2+2 Synthetic Shingle", color: "Charcoal", startsOn: day, manufacturerRegistrationNumber: "SYN-REG-1",
    });
    expect(rec.status, JSON.stringify(rec.body)).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/closeout-documents`, { idempotencyKey: key("cdoc"), kind: "warranty" })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/gc-assignment`, { membershipId: gc.membershipId })).status).toBe(201);
    // Eli's job (not Gabe's), with a customer whose name would run as a formula; another company's job and customer.
    eliJob = await newProject(w, w.ownerA, "2 Synthetic Eli Way");
    await w.pool.query("update project set sold_by = $2 where id = $1", [eliJob.projectId, eli.userId]);
    await seedContact(w, w.companyA, eliJob.projectId, FORMULA);
    const b = await newProject(w, w.ownerB, "9 Other Company Way");
    await seedContact(w, w.companyB, b.projectId, "Other Company Customer");
  }, 600_000);
  afterAll(async () => w?.close());

  const who = (name: (typeof sources)[number]): Member => ({ owner: w.ownerA, pm, gabe, eli, gc })[name];

  it("Customers: A45's scope per role (Owner, Project manager, General contractor all; Sales their own jobs'), no amount, Crew refused, another company never", async () => {
    const names = async (m: Member) => (await tab(m, "customers")).rows.map((r) => r.name);
    for (const m of [w.ownerA, pm]) expect(await names(m), m.email).toEqual(expect.arrayContaining([ownerName, FORMULA]));
    // The General contractor: only customers on a job assigned to him (D112.2); Eli's job is not his.
    expect(await names(gc)).toEqual([ownerName]);
    expect(await names(gabe)).toEqual([ownerName]);
    expect(await names(eli)).toEqual([FORMULA]);
    const t = await tab(w.ownerA, "customers");
    expect(t.columns.map((c) => c.label)).toEqual(["Customer", "Jobs", "Number of jobs", "Customer id"]);
    expect(t.count).toBe(t.rows.length);
    expect(JSON.stringify((await tab(gc, "customers")).rows)).not.toMatch(/cents|amount|10000|contract/i);
    expect((await get(w.crewA, "/api/index/customers")).status).toBe(403);
    expect((await get(null, "/api/index/customers")).status).toBe(401);
    expect(await names(w.ownerB)).toEqual(["Other Company Customer"]);
    for (const m of [w.ownerA, pm, gabe, eli, gc]) expect(await names(m)).not.toContain("Other Company Customer");
  });

  it("Warranties: the head record per job; each role the access table lets read the closeout page opens it; Sales only their own jobs", async () => {
    const o = (await tab(w.ownerA, "warranties")).rows;
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ product: "=2+2 Synthetic Shingle", color: "Charcoal", laborYears: 7, registrationNumber: "SYN-REG-1", canOpen: true, href: `/api/projects/${job.projectId}/closeout` });
    // closeout.read is in the access table for the Project manager, Sales and the General contractor too (the closeout page), so each opens its row.
    for (const m of [pm, gabe, gc]) expect((await tab(m, "warranties")).rows[0], m.email).toMatchObject({ canOpen: true, href: `/api/projects/${job.projectId}/closeout` });
    expect((await tab(eli, "warranties")).rows).toHaveLength(0);
    expect((await get(w.crewA, "/api/index/warranties")).status).toBe(403);
    expect((await tab(w.ownerB, "warranties")).rows).toHaveLength(0);
  });

  it("Documents: the certificate, warranty and notice follow A32's heldBack; the General contractor gets no customer-amount paper", async () => {
    const rowsOf = async (m: Member) => (await tab(m, "documents")).rows;
    const kinds = async (m: Member) => (await rowsOf(m)).map((r) => r.kind as string);
    const owner = await kinds(w.ownerA);
    expect(owner).toEqual(expect.arrayContaining(["Completion certificate", "Warranty", "Notice of cancellation", "Quote", "Agreement", "Receipt", "Inspection report"]));
    // Sales and the Project manager: held back, however closeout.read reads.
    for (const m of [pm, gabe, eli]) {
      const k = await kinds(m);
      for (const held of ["Completion certificate", "Warranty", "Notice of cancellation"]) expect(k, `${m.email} ${held}`).not.toContain(held);
    }
    // The General contractor: certificate and warranty listed, openable, and the href opens.
    const g = await rowsOf(gc);
    for (const kind of ["Completion certificate", "Warranty"]) {
      const row = g.find((r) => r.kind === kind);
      expect(row, kind).toBeDefined();
      expect(row).toMatchObject({ canOpen: true });
      expect((await w.fetchBytes(gc, row!.href!)).status, kind).toBe(200);
    }
    const gk = g.map((r) => r.kind as string);
    for (const bad of AMOUNT_KINDS) expect(gk, bad).not.toContain(bad);
    expect(gk).toContain("Inspection report");
    expect(await kinds(eli)).toEqual([]);
    expect(await kinds(w.ownerB)).toEqual([]);
  });

  it("General contractor's Customers: only customers on his assigned jobs, only those job numbers, each row opens on /api/customers/:id", async () => {
    const jobNumbers = async (projectId: string) => formatJobNumber((await w.pool.query<{ job_number: number }>("select job_number from project where id = $1", [projectId])).rows[0]!.job_number);
    const mine = await jobNumbers(job.projectId);
    const t = await tab(gc, "customers");
    expect(t.rows.map((r) => r.name)).toEqual([ownerName]);
    expect(t.rows[0]).toMatchObject({ jobs: mine, jobCount: 1 });
    expect(JSON.stringify(t.rows)).not.toContain(await jobNumbers(eliJob.projectId));
    for (const r of t.rows) {
      expect(r.canOpen).toBe(true);
      expect((await get(gc, r.href as string)).status, String(r.href)).toBe(200);
    }
    // The Owner still sees the others.
    expect((await tab(w.ownerA, "customers")).rows.map((r) => r.name)).toContain(FORMULA);
  });

  it("each role opens every row a tab lists as openable, and what it cannot open is flat (no href) and refused by the route", async () => {
    for (const name of sources) {
      const m = who(name);
      for (const t of ["customers", "documents", "photos", "warranties"]) {
        const body = await tab(m, t);
        for (const r of body.rows) {
          if (r.canOpen) {
            expect(r.href, `${name} ${t}`).toMatch(/^\/api\//);
            const opened = await w.fetchBytes(m, r.href!);
            expect(opened.status, `${name} ${t} ${r.href}`).toBe(200);
          } else {
            expect(r.href, `${name} ${t}`).toBeNull();
          }
        }
      }
      // Photos: the flat tile is refused by the original route, and the tab says so once for the page.
      const photos = await tab(m, "photos");
      expect(photos.canOpenPhotos, name).toBe(name === "owner" || name === "gc");
      for (const r of photos.rows.filter((x) => !x.canOpen)) {
        const refused = await w.fetchBytes(m, `/api/photos/${r.id}/original`);
        expect(refused.status, `${name} ${r.id}`).not.toBe(200);
      }
    }
    // The Owner opens 4 uploaded photos and sees the one not uploaded flat; Project manager and Sales open none.
    const ph = (await tab(w.ownerA, "photos")).rows;
    expect(ph.filter((r) => r.canOpen)).toHaveLength(4);
    expect(ph.filter((r) => !r.canOpen)).toHaveLength(1);
    expect((await tab(pm, "photos")).rows.every((r) => !r.canOpen)).toBe(true);
    // Every document the Owner opens, the certificate and the warranty among them.
    const docs = (await tab(w.ownerA, "documents")).rows;
    expect(docs.filter((r) => /certificate|Warranty/.test(String(r.kind))).every((r) => r.canOpen)).toBe(true);
    // The Project manager's Receipt (a supplier receipt job file) is listed flat, as before; the route refuses it.
    const pmDocs = (await tab(pm, "documents")).rows;
    expect(pmDocs.filter((r) => !r.canOpen).length).toBeGreaterThan(0);
  });

  it("General contractor: reads every tab but Deleted, no customer-amount paper, no export, merge, delete or restore", async () => {
    for (const t of ["jobs", "customers", "properties", "documents", "photos", "warranties", "archive"]) expect((await get(gc, `/api/index/${t}`)).status, t).toBe(200);
    expect((await get(gc, "/api/index/deleted")).status).toBe(403);
    for (const t of ["jobs", "customers", "documents", "warranties", "deleted"]) expect((await get(gc, `/api/index/${t}.csv`)).status, t).toBe(403);
    const some = (await tab(w.ownerA, "customers")).rows[0]!.id;
    expect((await w.request(gc, "POST", `/api/customers/${some}/merge`, { idempotencyKey: key("m"), into: randomUUID(), revision: 1 })).status).toBe(403);
    expect((await w.request(gc, "POST", `/api/customers/${some}/merge/undo`, { revision: 1 })).status).toBe(403);
    expect((await w.request(gc, "POST", `/api/index/jobs/${job.projectId}/delete`, { idempotencyKey: key("d") })).status).toBe(403);
    expect((await w.request(gc, "POST", `/api/index/jobs/${job.projectId}/restore`, { idempotencyKey: key("r") })).status).toBe(403);
    // Not one amount paper opens for him on its own route, either.
    const quote = (await tab(w.ownerA, "documents")).rows.find((r) => r.kind === "Quote")!;
    expect((await w.fetchBytes(gc, quote.href!)).status).toBe(403);
    const jobs = await tab(gc, "jobs");
    expect(jobs.rows.every((r) => r.contract === null)).toBe(true);
  });

  it("job rows on Jobs, Archive and Deleted carry the project id the page's open, delete and restore use; the CSV keeps its columns", async () => {
    const jobs = (await tab(w.ownerA, "jobs")).rows;
    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs.every((r) => typeof r.projectId === "string")).toBe(true);
    for (const t of ["archive", "deleted"]) for (const r of (await tab(w.ownerA, t)).rows) expect(typeof r.projectId, t).toBe("string");
    const csv = (await w.fetchBytes(w.ownerA, "/api/index/jobs.csv")).bytes.toString("utf8");
    expect(csv).not.toContain(String(jobs[0]!.projectId));
  });

  it("each role opens the job overview of every project id its Jobs and Archive rows carry (brief item 4)", async () => {
    for (const m of [w.ownerA, pm, gabe, eli, gc]) {
      for (const t of ["jobs", "archive"]) {
        for (const r of (await tab(m, t)).rows) {
          expect((await get(m, `/api/projects/${String(r.projectId)}/overview`)).status, `${m.email} ${t} ${String(r.jobNumber)}`).toBe(200);
        }
      }
    }
  });

  it("CSV on the new tabs: Owner only, formulas escaped, quoting kept, another company's rows absent", async () => {
    for (const t of ["customers", "warranties", "documents"]) for (const m of [pm, gabe, eli, gc, w.crewA]) expect((await get(m, `/api/index/${t}.csv`)).status, `${m.email} ${t}`).toBe(403);
    const c = await w.fetchBytes(w.ownerA, "/api/index/customers.csv");
    expect(c.status).toBe(200);
    expect(c.headers.get("content-disposition")).toContain("index-customers.csv");
    const ctext = c.bytes.toString("utf8");
    expect(ctext.split("\r\n")[0]).toBe("Customer,Jobs,Number of jobs,Customer id");
    expect(ctext).toContain(`"'=SUM(1,2) ""x"""`);
    expect(ctext).not.toContain("Other Company Customer");
    const wt = (await w.fetchBytes(w.ownerA, "/api/index/warranties.csv")).bytes.toString("utf8");
    expect(wt.split("\r\n")[0]).toBe("P-number,Address,Product,Color,Starts,Labor warranty years,Registration number,Recorded,Record id");
    expect(wt).toContain("'=2+2 Synthetic Shingle");
    const d = (await w.fetchBytes(w.ownerA, "/api/index/documents.csv")).bytes.toString("utf8");
    expect(d).toContain("Completion certificate");
    expect(d.split("\r\n")[0]).toBe("Kind,P-number,Version,Date,Fingerprint,Document id");
  });

  describe("D112.2: the General contractor's customer panel lists only the jobs assigned to him, as his Index row does", () => {
    const assign = (projectId: string, m: Member | null) => w.request(w.ownerA, "POST", `/api/projects/${projectId}/gc-assignment`, { membershipId: m ? m.membershipId : null });
    const numberOf = async (projectId: string) => formatJobNumber((await w.pool.query<{ job_number: number }>("select job_number from project where id = $1", [projectId])).rows[0]!.job_number);
    const link = (projectId: string, contactId: string) =>
      w.pool.query("insert into project_contact (company_id, project_id, contact_id, role, is_primary) values ($1, $2, $3, 'owner', false)", [w.companyA, projectId, contactId]);
    const panelJobs = async (m: Member, id: string): Promise<string[]> => {
      const r = await get(m, `/api/customers/${id}`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return (r.body.jobs as { jobNumber: string }[]).map((j) => j.jobNumber);
    };
    const rowFor = async (m: Member, name: string) => (await tab(m, "customers")).rows.filter((r) => r.name === name);

    it("a customer with an assigned and an unassigned job: the row and the panel list only the assigned one; the Owner's panel lists both; GET /customers is unchanged", async () => {
      const g = await w.addMember(w.companyA, "general_contractor", "gc-d112@company-a.test");
      const mine = await newProject(w, w.ownerA, "31 Synthetic Panel Way");
      const other = await newProject(w, w.ownerA, "32 Synthetic Panel Way");
      const ct = await seedContact(w, w.companyA, mine.projectId, "Panel Split Customer");
      await link(other.projectId, ct.contactId);
      expect((await assign(mine.projectId, g)).status).toBe(201);
      const [a, b] = [await numberOf(mine.projectId), await numberOf(other.projectId)];

      const rows = await rowFor(g, "Panel Split Customer");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ jobs: a, jobCount: 1 });
      expect(await panelJobs(g, rows[0]!.id)).toEqual([a]);
      const raw = JSON.stringify((await get(g, `/api/customers/${ct.contactId}`)).body);
      expect(raw).not.toContain(b);
      expect(raw).not.toContain("32 Synthetic Panel Way");
      // Other roles keep every job; A45's list is not changed for him (open item for Carson).
      expect((await panelJobs(w.ownerA, ct.contactId)).sort()).toEqual([a, b].sort());
      expect((await panelJobs(pm, ct.contactId)).sort()).toEqual([a, b].sort());
      const list = await get(g, "/api/customers");
      expect((list.body.customers as { name: string; jobs: unknown[] }[]).find((x) => x.name === "Panel Split Customer")!.jobs).toHaveLength(2);
    });

    it("an ended assignment: the job leaves the row and the panel, and a customer whose only job it was leaves the Customers tab", async () => {
      const g = await w.addMember(w.companyA, "general_contractor", "gc-ended@company-a.test");
      const one = await newProject(w, w.ownerA, "33 Synthetic Ended Way");
      const two = await newProject(w, w.ownerA, "34 Synthetic Ended Way");
      const both = await seedContact(w, w.companyA, one.projectId, "Ended Both Customer");
      await link(two.projectId, both.contactId);
      const solo = await seedContact(w, w.companyA, two.projectId, "Ended Solo Customer");
      expect((await assign(one.projectId, g)).status).toBe(201);
      expect((await assign(two.projectId, g)).status).toBe(201);
      const [n1, n2] = [await numberOf(one.projectId), await numberOf(two.projectId)];
      expect((await panelJobs(g, both.contactId)).sort()).toEqual([n1, n2].sort());
      expect(await rowFor(g, "Ended Solo Customer")).toHaveLength(1);

      expect((await assign(two.projectId, null)).status).toBe(200);
      const both2 = await rowFor(g, "Ended Both Customer");
      expect(both2[0]).toMatchObject({ jobs: n1, jobCount: 1 });
      expect(await panelJobs(g, both.contactId)).toEqual([n1]);
      expect(await rowFor(g, "Ended Solo Customer")).toHaveLength(0);
      expect(await panelJobs(g, solo.contactId)).toEqual([]);
    });

    it("a merged-away contact whose job is assigned to him lists under the survivor and opens, showing only the assigned job", async () => {
      const g = await w.addMember(w.companyA, "general_contractor", "gc-merged@company-a.test");
      const first = await newProject(w, w.ownerA, "35 Synthetic Merge Way");
      const second = await newProject(w, w.ownerA, "36 Synthetic Merge Way");
      const survivor = await seedContact(w, w.companyA, first.projectId, "Merge Survivor Customer");
      const away = await seedContact(w, w.companyA, second.projectId, "Merge Away Customer");
      const rev = (await w.pool.query<{ revision: number }>("select revision from contact where id = $1", [away.contactId])).rows[0]!.revision;
      const merged = await w.request(w.ownerA, "POST", `/api/customers/${away.contactId}/merge`, { idempotencyKey: key("merge"), into: survivor.contactId, revision: rev });
      expect(merged.status, JSON.stringify(merged.body)).toBe(200);
      expect((await assign(second.projectId, g)).status).toBe(201);
      const [n1, n2] = [await numberOf(first.projectId), await numberOf(second.projectId)];

      expect(await rowFor(g, "Merge Away Customer")).toHaveLength(0);
      const rows = await rowFor(g, "Merge Survivor Customer");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: survivor.contactId, jobs: n2, jobCount: 1, canOpen: true, href: `/api/customers/${survivor.contactId}` });
      expect(await panelJobs(g, survivor.contactId)).toEqual([n2]);
      expect(await panelJobs(g, away.contactId)).toEqual([n2]);
      expect(JSON.stringify((await get(g, rows[0]!.href as string)).body)).not.toContain(n1);
      expect((await panelJobs(w.ownerA, survivor.contactId)).sort()).toEqual([n1, n2].sort());
    });
  });

  describe("W5: a merge that leaves two open jobs of one kind on one property", () => {
    const merge = (m: Member, b: string, into: string) =>
      w.pool.query<{ revision: number }>("select revision from contact where id = $1", [b]).then((r) => w.request(m, "POST", `/api/customers/${b}/merge`, { idempotencyKey: key("merge"), into, revision: r.rows[0]!.revision }));

    it("is refused with 409 and a plain reason; the same merge without the clash works, folds into the survivor and undoes exactly", async () => {
      // One property, two open replacement jobs (the second an explicit repeat job, the DUP-1 carve-out), each with its own customer.
      const first = await newProject(w, w.ownerA, "70 Synthetic Clash Way");
      const second = await w.request(w.ownerA, "POST", "/api/projects", {
        idempotencyKey: `project-${randomUUID()}`, workType: "replacement", leadSource: "phone_call", nextAction: "Measure", nextActionDue: "2026-11-12",
        property: { id: first.propertyId }, repeatOf: first.projectId,
      });
      expect(second.status, JSON.stringify(second.body)).toBe(201);
      const x = await seedContact(w, w.companyA, first.projectId, "Clash One");
      const y = await seedContact(w, w.companyA, second.body.project.id, "Clash Two");
      const refused = await merge(w.ownerA, y.contactId, x.contactId);
      expect(refused.status, JSON.stringify(refused.body)).toBe(409);
      expect(refused.body.error).toBe("acknowledge_required");
      expect(refused.body.warnings[0]).toMatchObject({ key: "customer.open_job_conflict", acknowledged: null });
      expect(refused.body.warnings[0].text).toMatch(/two open jobs of one kind/);
      expect((await w.pool.query("select merged_into from contact where id = $1", [y.contactId])).rows[0].merged_into).toBeNull();
      expect((await w.pool.query("select 1 from warning_ack where subject_id = $1", [y.contactId])).rowCount).toBe(0);
      // Acknowledge: the merge goes through, both jobs stay open, and the press is recorded.
      const yRev = (await w.pool.query("select revision from contact where id = $1", [y.contactId])).rows[0].revision;
      const through = await w.request(w.ownerA, "POST", `/api/customers/${y.contactId}/merge`, {
        idempotencyKey: key("merge"), into: x.contactId, revision: yRev, acknowledge: [refused.body.warnings[0].fingerprint],
      });
      expect(through.status, JSON.stringify(through.body)).toBe(200);
      expect((await w.pool.query("select merged_into from contact where id = $1", [y.contactId])).rows[0].merged_into).toBe(x.contactId);
      expect((await w.pool.query("select status from project where id = any($1::uuid[])", [[first.projectId, second.body.project.id]])).rows.map((r) => r.status)).toEqual(["open", "open"]);
      const ack = await w.pool.query("select warning_key, acknowledged_by from warning_ack where subject_id = $1", [y.contactId]);
      expect(ack.rows).toEqual([{ warning_key: "customer.open_job_conflict", acknowledged_by: w.ownerA.userId }]);
      expect((await w.request(w.ownerA, "POST", `/api/customers/${y.contactId}/merge/undo`, { revision: through.body.revision })).status).toBe(200);

      // A job of another kind on that property is not a clash: a repair for the same property is a different kind.
      const repair = await w.request(w.ownerA, "POST", "/api/projects", {
        idempotencyKey: `project-${randomUUID()}`, workType: "repair", leadSource: "phone_call", nextAction: "Look", nextActionDue: "2026-11-12", property: { id: first.propertyId },
      });
      expect(repair.status, JSON.stringify(repair.body)).toBe(201);
      const z = await seedContact(w, w.companyA, repair.body.project.id, "Clash Three");
      const ok = await merge(w.ownerA, z.contactId, x.contactId);
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      const folded = (await tab(w.ownerA, "customers")).rows.filter((r) => r.name === "Clash One" || r.name === "Clash Three");
      expect(folded).toHaveLength(1);
      expect(folded[0]).toMatchObject({ name: "Clash One", jobCount: 2 });
      // Undo restores exactly: two customers again.
      const rev = (await w.pool.query("select revision from contact where id = $1", [z.contactId])).rows[0].revision;
      expect((await w.request(w.ownerA, "POST", `/api/customers/${z.contactId}/merge/undo`, { revision: rev })).status).toBe(200);
      expect((await tab(w.ownerA, "customers")).rows.filter((r) => r.name === "Clash One" || r.name === "Clash Three")).toHaveLength(2);
      // A retired clash is no clash: once the repeat job is retired, the merge goes through.
      const rv = (await w.pool.query("select revision from project where id = $1", [second.body.project.id])).rows[0].revision;
      expect((await w.request(w.ownerA, "POST", `/api/projects/${second.body.project.id}/retire`, { reason: "no_response", revision: rv })).status).toBe(200);
      expect((await merge(w.ownerA, y.contactId, x.contactId)).status).toBe(200);
    });
  });
});
