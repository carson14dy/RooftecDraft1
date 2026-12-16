import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type Member, newProject, type World, hasDatabase } from "./helpers";
import { executedAt, type ExecutedAt, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";

// A28 S4: a job's history (scoped per role, no stored value), the Owner's export of one job, and the Overview's one read. Every value is synthetic.
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(400)]);
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(300), Buffer.from([0xff, 0xd9])]);
const CONTRACT = /10,?000/;
const BALANCE = ["Paid", "Outstanding", "Not paid", "Unknown"];

describe.skipIf(!hasDatabase)("A28 S4: history, export and overview", () => {
  let w: World;
  let job: ExecutedAt;
  let bare: string;
  let pm: Member;
  let sales: Member;
  let gc: Member;
  let admin: Member;
  let photoBytes: Buffer;
  let photoId: string;

  /** A change made as a member (the audit row names them), without going through a route. */
  const actAs = async (m: Member, sql: string, args: unknown[]) => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('app.user_id', $1, true)", [m.userId]);
      await c.query(sql, args);
      await c.query("commit");
    } finally {
      c.release();
    }
  };
  const get = (m: Member | null, path: string) => w.request(m, "GET", path);
  const exportZip = (m: Member | null, id: string) =>
    fetch(`${w.baseURL}/api/projects/${id}/export`, { method: "POST", headers: { origin: w.baseURL, "content-type": "application/json", ...(m ? { cookie: m.cookie } : {}) }, body: "{}" });

  beforeAll(async () => {
    w = await paymentApiWorld("a28ov");
    admin = await w.addMember(w.companyA, "owner_admin", "admin-a28ov@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a28ov@company-a.test");
    sales = await w.addMember(w.companyA, "estimator", "sales-a28ov@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a28ov@company-a.test");
    job = await executedAt(w, "10000.00");
    bare = (await newProject(w, w.ownerA, "9 Synthetic Bare Way")).projectId;
    await w.pool.query("update project set sold_by = $2 where id = $1", [job.projectId, sales.userId]);
    expect((await postSchedule(w, job.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await pay(w, job.agreementId, settled("3000.00", "deposit", await today(w)))).status).toBe(201);
    // Each person's own act on the job; a text that would run as a spreadsheet formula.
    await actAs(pm, "update project set next_action = $2 where id = $1", [job.projectId, "Call about the porch"]);
    await actAs(sales, "update project set next_action = $2 where id = $1", [job.projectId, "Send the colour card"]);
    await actAs(gc, "update project set next_action = $2 where id = $1", [job.projectId, "Check the ridge"]);
    await w.pool.query("update project set next_action = $2 where id = $1", [job.projectId, '=HYPERLINK("http://example.invalid","x")']);
    // A real photo (bytes in the blob store), a job document and a model file.
    photoBytes = Buffer.concat([jpeg, randomBytes(50)]);
    photoId = randomUUID();
    const key = `companies/${w.companyA}/photos/${sha(photoBytes).slice(0, 2)}/${sha(photoBytes)}`;
    mkdirSync(dirname(join(w.blobDir, key)), { recursive: true });
    writeFileSync(join(w.blobDir, key), photoBytes);
    const ev = await w.pool.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, photoId]);
    await w.pool.query(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
       values ($1, $2, $3, 'before_work', $4, now(), 'image/jpeg', $5, $6, $5, 'synced', $7, $8, $4, now())`,
      [photoId, w.companyA, job.projectId, w.crewA.userId, photoBytes.length, sha(photoBytes), key, ev.rows[0]!.id],
    );
    const doc = await w.send(w.ownerA, "POST", `/api/projects/${job.projectId}/job-documents`, jpeg, { "x-rooftec-kind": "permit", "x-rooftec-idempotency-key": `doc-${randomUUID()}`, "content-type": "image/jpeg" });
    expect(doc.status, JSON.stringify(doc.body)).toBeLessThan(300);
    const model = await w.send(w.ownerA, "POST", `/api/projects/${job.projectId}/model-file`, png, { "content-type": "image/png", "x-rooftec-file-name": "house.png" });
    expect(model.status, JSON.stringify(model.body)).toBe(201);
  });
  afterAll(async () => {
    await w?.close();
  });

  describe("history", () => {
    it("Crew are refused, a stranger is 401 and another company's job is 404", async () => {
      expect((await get(w.crewA, `/api/projects/${job.projectId}/history`)).status).toBe(403);
      expect((await get(null, `/api/projects/${job.projectId}/history`)).status).toBe(401);
      expect((await get(w.ownerB, `/api/projects/${job.projectId}/history`)).status).toBe(404);
    });

    it("the Owner reads every row, newest first, as six plain fields and no stored value or amount", async () => {
      const r = await get(w.ownerA, `/api/projects/${job.projectId}/history`);
      expect(r.status).toBe(200);
      const rows = r.body.history as Array<Record<string, string | null>>;
      expect(rows.length).toBeGreaterThan(5);
      for (const row of rows) expect(Object.keys(row).sort()).toEqual(["action", "at", "kind", "record", "who", "whoId"]);
      const times = rows.map((x) => x.at!);
      expect([...times].sort().reverse()).toEqual(times);
      const kinds = new Set(rows.map((x) => x.kind));
      expect(kinds.has("Money")).toBe(true);
      expect(kinds.has("Customer")).toBe(true);
      const words = new Set(rows.map((x) => x.record));
      for (const word of ["Quote version", "Agreement", "Customer signature", "Payment"]) expect(words.has(word), word).toBe(true);
      expect(rows.some((x) => x.whoId === pm.userId)).toBe(true);
      const text = JSON.stringify(r.body);
      expect(text).not.toContain("$");
      expect(text).not.toMatch(CONTRACT);
      expect(text).not.toContain("HYPERLINK");
      expect(text).not.toContain("blob");
    });

    it("the General contractor reads his own actions only, no Money row", async () => {
      const r = await get(gc, `/api/projects/${job.projectId}/history`);
      expect(r.status).toBe(200);
      const rows = r.body.history as Array<{ whoId: string; kind: string }>;
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((x) => x.whoId === gc.userId)).toBe(true);
      expect(JSON.stringify(r.body)).not.toMatch(CONTRACT);
    });

    it("the Project manager and Sales read their own actions and the customer's, never Money", async () => {
      for (const [who, m] of [["project manager", pm], ["Sales", sales]] as const) {
        const r = await get(m, `/api/projects/${job.projectId}/history`);
        expect(r.status, who).toBe(200);
        const rows = r.body.history as Array<{ whoId: string | null; kind: string; record: string }>;
        const customers = new Set(["Acceptance evidence", "Customer signature", "Signer", "Signed file returned", "Signed change order returned"]);
        expect(rows.some((x) => x.whoId === m.userId), who).toBe(true);
        expect(rows.some((x) => x.record === "Customer signature"), who).toBe(true);
        expect(rows.every((x) => x.whoId === m.userId || customers.has(x.record)), who).toBe(true);
        expect(rows.some((x) => x.kind === "Money"), who).toBe(false);
        expect(JSON.stringify(r.body), who).not.toMatch(CONTRACT);
      }
      // Sales on a job that is not theirs: their own acts only, none of the customer's.
      const other = await get(sales, `/api/projects/${bare}/history`);
      expect(other.status).toBe(200);
      expect((other.body.history as Array<{ whoId: string | null }>).every((x) => x.whoId === sales.userId)).toBe(true);
    });
  });

  describe("export", () => {
    it("is Owner/Admin only: every other role is refused and another company's job is 404", async () => {
      for (const [who, m] of [["project manager", pm], ["Sales", sales], ["General contractor", gc], ["Crew", w.crewA]] as const) {
        expect((await exportZip(m, job.projectId)).status, who).toBe(403);
      }
      expect((await exportZip(null, job.projectId)).status).toBe(401);
      expect((await exportZip(w.ownerB, job.projectId)).status).toBe(404);
    });

    it("an Admin gets a zip with the PDF, one CSV per job table (formulas escaped), history.csv and the photo, document and model bytes", async () => {
      const res = await exportZip(admin, job.projectId);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/zip");
      const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
      const names = Object.keys(files);
      expect(strFromU8(files["job-record.pdf"]!.slice(0, 5))).toBe("%PDF-");
      for (const n of ["history.csv", "manifest.json", "README.txt", "csv/project.csv", "csv/photo.csv", "csv/estimate_version.csv", "csv/agreement.csv", "csv/payment_event.csv", "csv/job_model_file.csv", "csv/agreement_signature.csv"]) expect(names, n).toContain(n);
      // A cell that begins like a formula is kept as text.
      const project = strFromU8(files["csv/project.csv"]!);
      expect(project).toContain(`'=HYPERLINK`);
      expect(project).not.toMatch(/(^|,)=HYPERLINK/m);
      expect(strFromU8(files["history.csv"]!).split("\r\n")[0]).toBe("at,who,whoId,record,action,kind");
      // Bytes by row.
      expect(Buffer.from(files[`photos/before_work/${photoId}.jpg`]!).equals(photoBytes)).toBe(true);
      const model = names.find((n) => n.startsWith("model-files/"))!;
      expect(Buffer.from(files[model]!).equals(png)).toBe(true);
      expect(names.some((n) => n.startsWith("job-documents/"))).toBe(true);
      // Another job's rows are not in it, and the export is in the job's history.
      expect(project.split("\r\n").filter(Boolean)).toHaveLength(2); // header and the one project row
      const h = await get(w.ownerA, `/api/projects/${job.projectId}/history`);
      expect((h.body.history as Array<{ record: string }>).some((x) => x.record === "Export")).toBe(true);
    });
  });

  describe("overview", () => {
    it("Crew are refused and another company's job is 404", async () => {
      expect((await get(w.crewA, `/api/projects/${job.projectId}/overview`)).status).toBe(403);
      expect((await get(w.ownerB, `/api/projects/${job.projectId}/overview`)).status).toBe(404);
    });

    it("the trio's balance is a word for every role, and the keys are the page's", async () => {
      for (const [who, m] of [["Owner", w.ownerA], ["project manager", pm], ["Sales", sales], ["General contractor", gc]] as const) {
        const r = await get(m, `/api/projects/${job.projectId}/overview`);
        expect(r.status, `${who} ${JSON.stringify(r.body)}`).toBe(200);
        expect(Object.keys(r.body).sort()).toEqual(["canAddFile", "canAddSupplierFile", "canAttach", "canListPhotos", "canOpenPhotos", "clocks", "docs", "file", "files", "funding", "lien", "model", "photos", "rail", "railCount", "sample", "sections", "step", "trio"]);
        const trio = Object.fromEntries((r.body.trio as Array<{ k: string; v: string }>).map((t) => [t.k, t.v]));
        expect(trio["Physical work"], who).toBe("Not recorded");
        expect(BALANCE, who).toContain(trio.Balance);
        expect(r.body.canAttach, who).toBe(who === "Owner");
        expect(r.body.model.fileName).toBe("house.png");
        expect(r.body.photos).toHaveLength(1);
        expect(r.body.photos[0]).toMatchObject({ id: photoId, stage: "before_work", state: "uploaded" });
        expect(r.body.clocks.line).toContain("Cancellation windows");
        expect(JSON.stringify(r.body)).not.toContain("blob");
      }
      const g = await get(gc, `/api/projects/${job.projectId}/overview`);
      expect((g.body.trio as Array<{ k: string; v: string }>).find((t) => t.k === "Balance")!.v).toBe("Not paid");
      const o = await get(w.ownerA, `/api/projects/${job.projectId}/overview`);
      expect((o.body.trio as Array<{ k: string; v: string }>).find((t) => t.k === "Balance")!.v).toBe("Outstanding");
    });

    it("the General contractor's job file and answer carry no contract amount; the Owner, the Project manager and Sales on their job read it", async () => {
      const g = await get(gc, `/api/projects/${job.projectId}/overview`);
      expect(JSON.stringify(g.body)).not.toMatch(CONTRACT);
      expect((g.body.file as Array<{ k: string }>).map((r) => r.k)).not.toContain("Contract");
      expect(g.body.docs).toEqual([]);
      expect(g.body.rail.every((r: { id: string }) => ["crew", "crew_documents", "materials", "schedule", "site_weather_safety", "punch"].includes(r.id))).toBe(true);
      for (const m of [w.ownerA, pm, sales]) {
        const r = await get(m, `/api/projects/${job.projectId}/overview`);
        const contract = (r.body.file as Array<{ k: string; v: string }>).find((x) => x.k === "Contract")!;
        expect(contract.v).toMatch(CONTRACT);
      }
      // Collected is the Owner's alone.
      const sFile = (await get(sales, `/api/projects/${job.projectId}/overview`)).body.file as Array<{ k: string }>;
      expect(sFile.map((r) => r.k)).not.toContain("Collected");
      expect(((await get(w.ownerA, `/api/projects/${job.projectId}/overview`)).body.file as Array<{ k: string }>).map((r) => r.k)).toContain("Collected");
    });

    it("a stored quote and contract row carries the documentId that /api/documents/:id opens; a row the viewer would not open carries none", async () => {
      type Doc = { id: string; kind: string; documentId?: string };
      for (const m of [w.ownerA, pm, sales]) {
        const docs = (await get(m, `/api/projects/${job.projectId}/overview`)).body.docs as Doc[];
        for (const kind of ["Quote", "Contract"]) {
          const row = docs.find((d) => d.kind === kind);
          expect(row, kind).toBeDefined();
          expect(row!.documentId, kind).toBeTruthy();
          expect(row!.documentId, kind).not.toBe(row!.id); // the overview row's id is the version's or the agreement's, not the stored document's
          const opened = await get(m, `/api/documents/${row!.documentId}`);
          expect(opened.status, kind).toBe(200);
          expect((opened.body.document as { id: string }).id).toBe(row!.documentId);
        }
        for (const d of docs) {
          if (d.documentId === undefined) expect((await get(m, `/api/documents/${d.id}`)).status, d.kind).not.toBe(200);
          else expect((await get(m, `/api/documents/${d.documentId}`)).status, d.kind).toBe(200);
        }
      }
      // The Project manager is held back from the certificate and warranty by the list, so those rows carry none.
      const pmDocs = (await get(pm, `/api/projects/${job.projectId}/overview`)).body.docs as Doc[];
      for (const d of pmDocs.filter((x) => x.kind === "Warranty" || x.kind === "Completion certificate")) expect(d.documentId).toBeUndefined();
    });

    it("Sales on another seller's job get no contract amount, no quote or contract document and no amount anywhere in the answer", async () => {
      const other = await w.addMember(w.companyA, "estimator", "sales2-a28ov@company-a.test");
      const r = await get(other, `/api/projects/${job.projectId}/overview`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(JSON.stringify(r.body)).not.toMatch(CONTRACT);
      const file = Object.fromEntries((r.body.file as Array<{ k: string; v: string }>).map((x) => [x.k, x.v]));
      expect(file.Contract).toMatch(/^executed /);
      expect(r.body.docs).toEqual([]);
      expect((r.body.file as Array<{ k: string }>).map((x) => x.k)).not.toContain("Collected");
      // Their own job reads it (above); this one does not.
      expect((await get(sales, `/api/projects/${job.projectId}/overview`)).body.file.find((x: { k: string }) => x.k === "Contract").v).toMatch(CONTRACT);
    });

    it("canOpenPhotos and canAddFile say what the routes then answer, per role (the page offers nothing the server refuses)", async () => {
      const other = await w.addMember(w.companyA, "estimator", "sales3-a28ov@company-a.test");
      const doc = (m: Member, kind: string) => w.send(m, "POST", `/api/projects/${job.projectId}/job-documents`, jpeg, { "x-rooftec-kind": kind, "x-rooftec-idempotency-key": `doc-${randomUUID()}`, "content-type": "image/jpeg", "x-rooftec-file-name": "flag-check.jpg" });
      for (const [who, m] of [["Owner", w.ownerA], ["Admin", admin], ["project manager", pm], ["Sales (sold it)", sales], ["Sales (another's)", other], ["General contractor (not assigned)", gc]] as const) {
        const body = (await get(m, `/api/projects/${job.projectId}/overview`)).body;
        const opens = await w.fetchBytes(m, `/api/photos/${photoId}/original`);
        expect(body.canOpenPhotos, `${who} photo ${opens.status}`).toBe(opens.status === 200);
        const added = await doc(m, "other");
        expect(body.canAddFile, `${who} file ${added.status}`).toBe(added.status < 300);
        const sup = await doc(m, "supplier_file");
        expect(body.canAddSupplierFile, `${who} supplier ${sup.status}`).toBe(sup.status < 300);
      }
      // The rule the page depends on: Sales and the Project manager hold no photo.read.
      for (const m of [pm, sales]) expect((await get(m, `/api/projects/${job.projectId}/overview`)).body.canOpenPhotos).toBe(false);
      expect((await get(w.ownerA, `/api/projects/${job.projectId}/overview`)).body).toMatchObject({ canOpenPhotos: true, canAddFile: true, canAddSupplierFile: true });
      expect((await get(pm, `/api/projects/${job.projectId}/overview`)).body).toMatchObject({ canAddFile: true, canAddSupplierFile: false });
      expect((await get(sales, `/api/projects/${job.projectId}/overview`)).body).toMatchObject({ canAddFile: true, canAddSupplierFile: false });
      expect((await get(other, `/api/projects/${job.projectId}/overview`)).body).toMatchObject({ canAddFile: false });
    });

    it("a file keeps the name its uploader typed, and the overview lists it", async () => {
      const named = (await newProject(w, w.ownerA, "8 Synthetic Named File Way")).projectId;
      const r = await w.send(w.ownerA, "POST", `/api/projects/${named}/job-documents`, jpeg, { "x-rooftec-kind": "permit", "x-rooftec-idempotency-key": `doc-${randomUUID()}`, "content-type": "image/jpeg", "x-rooftec-file-name": encodeURIComponent("City permit 2026.jpg") });
      expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
      const files = (await get(w.ownerA, `/api/projects/${named}/overview`)).body.files as Array<{ kind: string; fileName: string | null }>;
      expect(files).toMatchObject([{ kind: "permit", fileName: "City permit 2026.jpg" }]);
    });

    it("after a cancelled agreement the job says so, and Collected still reads the ledger", async () => {
      const gone = await executedAt(w, "6000.00");
      expect((await postSchedule(w, gone.agreementId, { deposit: "2000.00", progress: "2000.00", final: "2000.00" })).status).toBe(201);
      expect((await pay(w, gone.agreementId, settled("2000.00", "deposit", await today(w)))).status).toBe(201);
      const c = await w.request(w.ownerA, "POST", `/api/agreements/${gone.agreementId}/cancellation`, {
        customerSentAt: new Date(Date.now() - 3600_000).toISOString(), receivedAt: new Date(Date.now() - 1800_000).toISOString(), method: "mail", note: "Synthetic cancellation", revision: gone.revision,
      });
      expect(c.status, JSON.stringify(c.body)).toBe(200);
      const r = await get(w.ownerA, `/api/projects/${gone.projectId}/overview`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.clocks.line).toBe("Agreement cancelled, so no clock is running.");
      expect(r.body.lien).toMatchObject({ known: false, label: expect.stringContaining("cancelled") });
      const file = Object.fromEntries((r.body.file as Array<{ k: string; v: string }>).map((x) => [x.k, x.v]));
      expect(file.Contract).toBe("Agreement cancelled");
      expect(file.Collected).toMatch(/2,?000\.00/);
      expect((r.body.trio as Array<{ k: string; v: string }>).find((t) => t.k === "Balance")!.v).toBe("Unknown");
      const p = await get(pm, `/api/projects/${gone.projectId}/overview`);
      expect(p.body.clocks.line).toBe("Agreement cancelled, so no clock is running.");
      expect(JSON.stringify(p.body)).not.toMatch(/6,?000/);
    });

    it("a job with no data shows unknowns, never zeros", async () => {
      const r = await get(w.ownerA, `/api/projects/${bare}/overview`);
      expect(r.status).toBe(200);
      const trio = Object.fromEntries((r.body.trio as Array<{ k: string; v: string }>).map((t) => [t.k, t.v]));
      expect(trio).toEqual({ "Physical work": "Not recorded", Paperwork: "Not recorded", Balance: "Unknown" });
      expect(r.body.clocks.line).toBe("No agreement yet, so no clock is running.");
      expect(r.body.lien).toMatchObject({ known: false, deadline: null });
      expect(r.body).toMatchObject({ photos: [], sections: [], files: [], docs: [], model: null, funding: null });
      const file = Object.fromEntries((r.body.file as Array<{ k: string; v: string }>).map((x) => [x.k, x.v]));
      expect(file.Contract).toBe("none yet");
      expect(file.Measured).toBe("nothing measured");
      expect(file.Collected).toBe("no payment schedule yet");
      expect(file["Accepted version"] ?? file.Quote).toMatch(/no accepted version/);
      expect(r.body.rail.every((x: { block: boolean }) => typeof x.block === "boolean")).toBe(true);
    });
  });
});
