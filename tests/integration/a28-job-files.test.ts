import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage } from "./agreement-helpers";
import { hasDatabase, type Member, newProject, type World } from "./helpers";
import { paymentApiWorld } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";

// A28 S3: "Add file" on a job (plan W34; permissions.md:53, migration 102). Who may file a project file, per role and kind, in the route and
// directly in SQL (the guard); the file name round-trips; a file is never overwritten. Every value is synthetic.

describe.skipIf(!hasDatabase)("A28 S3: who adds a file to a job", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let gcOther: Member;
  let seller: Member;
  let stranger: Member;
  let mine: string; // sold by `seller`, GC `gc` assigned, Crew assigned
  let theirs: string; // sold by `stranger`, no GC, no Crew

  const bytes = (tag: string) => Buffer.from(`%PDF-1.4\n% synthetic ${tag} ${randomUUID()}\n%%EOF\n`, "latin1");
  const add = (m: Member, pid: string, kind: string, extra: Record<string, string> = {}, body: Buffer = bytes(kind)) =>
    w.send(m, "POST", `/api/projects/${pid}/job-documents`, body, { "content-type": "application/pdf", "x-rooftec-idempotency-key": `a28s3-${randomUUID()}`, "x-rooftec-kind": kind, ...extra });
  const sql = `insert into job_document (company_id, project_id, kind, blob_key, sha256, media_type, byte_size, idempotency_key, request_sha256)
               values ($1, $2, $3, $4, $5, 'application/pdf', 1000, $6, $5)`;
  const hash = "a".repeat(64);
  const direct = (m: Member, pid: string, kind: string) =>
    asMember(w, m, (c) => attemptWithMessage(c, sql, [w.companyA, pid, kind, `blob/${randomUUID()}`, hash, `a28s3-${randomUUID()}`]));

  beforeAll(async () => {
    w = await paymentApiWorld("a28s3");
    pm = await w.addMember(w.companyA, "project_manager", "pm-s3@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-s3@company-a.test");
    gcOther = await w.addMember(w.companyA, "general_contractor", "gc2-s3@company-a.test");
    seller = w.estimatorA;
    stranger = await w.addMember(w.companyA, "estimator", "sales2-s3@company-a.test");
    mine = (await newProject(w, w.ownerA, "1 Add File Ln")).projectId; // sold by the world's Sales member
    theirs = (await newProject(w, w.ownerA, "2 Add File Ln")).projectId;
    await w.pool.query("update project set sold_by = $2 where id = $1", [theirs, stranger.userId]);
    const a = await w.request(w.ownerA, "POST", `/api/projects/${mine}/gc-assignment`, { membershipId: gc.membershipId });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    await w.pool.query("insert into crew_assignment (company_id, project_id, user_id, assigned_by) values ($1, $2, $3, $4)", [w.companyA, mine, w.crewA.userId, w.ownerA.userId]);
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  describe("the route", () => {
    it("Owner files every kind; the Project manager every kind but a supplier file", async () => {
      for (const k of ["permit", "insurance_paper", "supplier_file", "other"]) expect((await add(w.ownerA, mine, k)).status, k).toBe(201);
      for (const k of ["permit", "insurance_paper", "other"]) expect((await add(pm, theirs, k)).status, k).toBe(201);
      expect((await add(pm, mine, "supplier_file")).status).toBe(403);
    });

    it("Sales file on the job they sold, never a supplier file, nothing on another's job", async () => {
      for (const k of ["permit", "insurance_paper", "other"]) expect((await add(seller, mine, k)).status, k).toBe(201);
      expect((await add(seller, mine, "supplier_file")).status).toBe(403);
      const r = await add(seller, theirs, "other");
      expect([r.status, r.body.error]).toEqual([403, "not_your_job"]);
      expect((await add(stranger, theirs, "other")).status).toBe(201);
      expect((await add(stranger, mine, "other")).status).toBe(403);
    });

    it("the General contractor files on the job assigned to him, not on another job nor as a supplier file", async () => {
      for (const k of ["permit", "insurance_paper", "other"]) expect((await add(gc, mine, k)).status, k).toBe(201);
      expect((await add(gc, mine, "supplier_file")).status).toBe(403);
      expect((await add(gc, theirs, "other")).status).toBe(403); // not assigned to him
      expect((await add(gcOther, mine, "other")).status).toBe(403); // assigned to another
    });

    it("Crew keep their rule: the four field kinds on an assigned job only", async () => {
      expect((await add(w.crewA, mine, "delivery_photo")).status).toBe(201);
      for (const k of ["permit", "other", "insurance_paper", "supplier_file"]) expect((await add(w.crewA, mine, k)).status, k).toBe(403);
      expect((await add(w.crewA, theirs, "delivery_photo")).status).toBe(403);
    });

    it("a job that is not there is 404, and a bad kind is 400", async () => {
      expect((await add(w.ownerA, randomUUID(), "other")).status).toBe(404);
      expect((await add(w.ownerA, mine, "w9")).status).toBe(400);
    });
  });

  describe("the guard in the database (migration 102)", () => {
    it("lets the Owner, the Project manager, Sales on their job and the assigned General contractor in, and refuses the rest with 42501", async () => {
      expect(await direct(w.ownerA, mine, "supplier_file")).toBe("no error");
      expect(await direct(pm, theirs, "other")).toBe("no error");
      expect(await direct(seller, mine, "insurance_paper")).toBe("no error");
      expect(await direct(gc, mine, "permit")).toBe("no error");
      expect(await direct(w.crewA, mine, "field_form")).toBe("no error");
      for (const [who, m, pid, kind] of [
        ["pm supplier", pm, mine, "supplier_file"],
        ["sales supplier", seller, mine, "supplier_file"],
        ["sales other job", seller, theirs, "other"],
        ["gc supplier", gc, mine, "supplier_file"],
        ["gc unassigned job", gc, theirs, "other"],
        ["gc assigned to another", gcOther, mine, "other"],
        ["crew permit", w.crewA, mine, "permit"],
        ["crew unassigned job", w.crewA, theirs, "field_form"],
      ] as const) {
        expect(await direct(m, pid, kind), who).toMatch(/^42501: /);
      }
    });

    it("refuses a deleted job to the Project manager and keeps it open to the Owner", async () => {
      const gone = (await newProject(w, w.ownerA, "3 Add File Ln")).projectId;
      await w.pool.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [gone, w.ownerA.userId]);
      expect(await direct(pm, gone, "other")).toMatch(/^42501: /);
      expect(await direct(w.ownerA, gone, "other")).toBe("no error");
    });
  });

  // Who files, per kind and role. Only the four W34 kinds take the wider filers; an older kind keeps its pre-A28 filers (Owner/Admin; Crew the
  // four field kinds on an assigned job). Route status and the direct SQL guard must agree on every row.
  describe("every kind by role: the route and the guard agree", () => {
    type Row = [string, () => Member, () => string, boolean]; // who, member, job, may file
    const roles: Row[] = [
      ["owner", () => w.ownerA, () => mine, true],
      ["pm", () => pm, () => mine, true],
      ["sales own", () => seller, () => mine, true],
      ["sales other", () => seller, () => theirs, false],
      ["gc assigned", () => gc, () => mine, true],
      ["gc unassigned", () => gc, () => theirs, false],
      ["crew assigned", () => w.crewA, () => mine, false],
    ];
    const older: [string, boolean][] = [["receipt", false], ["delivery_photo", true], ["inspection_document", false]]; // [kind, crew may file]
    const w34 = ["permit", "insurance_paper", "other", "supplier_file"];

    it("an older kind: Owner/Admin always, assigned Crew the field kinds, nobody else", async () => {
      for (const [kind, crewMay] of older) {
        for (const [who, m, pid, may] of roles) {
          const expected = who === "owner" || (who === "crew assigned" && crewMay);
          void may;
          expect((await add(m(), pid(), kind)).status, `route ${who} ${kind}`).toBe(expected ? 201 : 403);
          const got = await direct(m(), pid(), kind);
          if (expected) expect(got, `sql ${who} ${kind}`).toBe("no error");
          else expect(got, `sql ${who} ${kind}`).toMatch(/^42501: /);
        }
      }
    });

    it("a W34 kind: the wider filers, a supplier file only the Owner/Admin, Crew none", async () => {
      for (const kind of w34) {
        for (const [who, m, pid, may] of roles) {
          const expected = who === "owner" || (may && kind !== "supplier_file");
          expect((await add(m(), pid(), kind)).status, `route ${who} ${kind}`).toBe(expected ? 201 : 403);
          const got = await direct(m(), pid(), kind);
          if (expected) expect(got, `sql ${who} ${kind}`).toBe("no error");
          else expect(got, `sql ${who} ${kind}`).toMatch(/^42501: /);
        }
      }
    });
  });

  describe("the file name and never overwriting", () => {
    it("round-trips the name through the list and the row, and refuses a path or a long name", async () => {
      const r = await add(pm, mine, "insurance_paper", { "x-rooftec-file-name": encodeURIComponent("  Roof cert – 2026 (final).pdf ") });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.document.fileName).toBe("Roof cert – 2026 (final).pdf");
      const list = await w.request(w.ownerA, "GET", `/api/projects/${mine}/job-documents`);
      expect(list.body.documents.find((d: { id: string }) => d.id === r.body.document.id).fileName).toBe("Roof cert – 2026 (final).pdf");
      expect((await add(w.ownerA, mine, "other")).body.document.fileName).toBeNull();
      for (const bad of ["..%2F..%2Fetc%2Fpasswd", "a%5Cb.pdf", "a%00b.pdf", encodeURIComponent("x".repeat(201)), "%E0%A4%A"]) {
        expect((await add(w.ownerA, mine, "other", { "x-rooftec-file-name": bad })).status, bad).toBe(400);
      }
      await expect(w.pool.query("update job_document set file_name = 'x' where id = $1", [r.body.document.id])).rejects.toThrow();
      const stored = (await w.pool.query("select file_name from job_document where id = $1", [r.body.document.id])).rows[0];
      expect(stored.file_name).toBe("Roof cert – 2026 (final).pdf");
      await expect(
        asMember(w, w.ownerA, (c) =>
          c.query(`insert into job_document (company_id, project_id, kind, blob_key, sha256, media_type, byte_size, file_name, idempotency_key, request_sha256)
                   values ($1, $2, 'other', 'b/x', $3, 'application/pdf', 1000, 'a/b', $4, $3)`, [w.companyA, mine, hash, `k-${randomUUID()}`]),
        ),
      ).rejects.toThrow(/file_name/);
    });

    it("never overwrites: the same bytes again are a new row and the first row and its blob stay as they were", async () => {
      const body = bytes("same");
      const a = await add(w.ownerA, mine, "other", { "x-rooftec-file-name": "first.pdf" }, body);
      const b = await add(w.ownerA, mine, "other", { "x-rooftec-file-name": "second.pdf" }, body);
      expect([a.status, b.status]).toEqual([201, 201]);
      expect(b.body.document.id).not.toBe(a.body.document.id);
      expect(b.body.document.sha256).toBe(a.body.document.sha256);
      const rows = (await w.pool.query("select id, file_name, blob_key from job_document where id = any($1) order by file_name", [[a.body.document.id, b.body.document.id]])).rows;
      expect(rows.map((r) => r.file_name)).toEqual(["first.pdf", "second.pdf"]);
      expect(rows[0].blob_key).toBe(rows[1].blob_key);
      const got = await w.fetchBytes(w.ownerA, `/api/job-documents/${a.body.document.id}`);
      expect(got.bytes.equals(body)).toBe(true);
      // A replay with one key and one name is the same row; the same key with another name is refused.
      const key = `a28s3-${randomUUID()}`;
      const hs = { "content-type": "application/pdf", "x-rooftec-idempotency-key": key, "x-rooftec-kind": "other", "x-rooftec-file-name": "one.pdf" };
      const first = await w.send(w.ownerA, "POST", `/api/projects/${mine}/job-documents`, body, hs);
      const again = await w.send(w.ownerA, "POST", `/api/projects/${mine}/job-documents`, body, hs);
      expect([first.status, again.status, again.body.document.id]).toEqual([201, 200, first.body.document.id]);
      expect((await w.send(w.ownerA, "POST", `/api/projects/${mine}/job-documents`, body, { ...hs, "x-rooftec-file-name": "two.pdf" })).status).toBe(409);
    });
  });
});
