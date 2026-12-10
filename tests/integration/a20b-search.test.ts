import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A20b: the shell's search. Every hit opens for the viewer, nothing the viewer may open is missing, Crew finds nothing, another company's
// records never show, and no answer holds a key A15's sweep forbids. Every value is synthetic.

// Copied from a15-sweeps.test.ts (the sweep's patterns; they are not exported there).
const CUSTOMER_AMOUNT = /^(contract(Total|Price|Amount|Cents)?|quoteTotal|estimateTotal|total(Cents)?|grandTotal|subtotal\w*|sellingPrice\w*|customer(Price|Rate|Amount|Total)\w*|finalPrice\w*|changeOrder(Total|Amount)\w*|oldTotal|newTotal|delta\w*|deposit\w*|installment\w*|schedule(Total|Amount)\w*|payment(Amount|Total)\w*|paid\w*|isPaid|collected\w*|received\w*|outstanding\w*|receivable\w*|invoice(d|Amount|Total)\w*|receiptAmount|credited|refund\w*|margin\w*|overhead\w*|revenue\w*|profit\w*|discount\w*|tax\w*|rate(Card|Cents)?|change|baseCashPerSquare|baseInsurancePerSquare|pitchAddOnPerSquare|perSquare|base|directRate|amount|price|cents|value|unitPrice\w*|lineTotal\w*)$/i;
const OWNER_NAME = /^(ownerName\w*|ownersOnRecord|owner_name|ownerOccupied)$/i;
const MAILING = /^(mailing\w*)$/i;
const CONTRACTOR_NAME = /^(contractorName\w*|contractor_name)$/i;
const ANY_MONEY_KEY = /(cents|amount|price|total|cost|rate|margin|overhead|fee|dollar|payment|deposit|installment|balance|commission|invoice|receipt|revenue|profit)/i;
const FORBIDDEN = [CUSTOMER_AMOUNT, OWNER_NAME, MAILING, CONTRACTOR_NAME, ANY_MONEY_KEY];
const DOLLARS = /\$\s?\d/;

function keysIn(value: unknown, out: string[] = [], path = ""): string[] {
  if (Array.isArray(value)) value.forEach((v, i) => keysIn(v, out, `${path}[${i}]`));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN.some((p) => p.test(k))) out.push(`${path}.${k}`);
      keysIn(v, out, `${path}.${k}`);
    }
  } else if (typeof value === "string" && DOLLARS.test(value)) out.push(`${path}: ${value}`);
  return out;
}

type Group = { key: string; rows: Array<{ id: string; title: string; subtitle: string; href: string }> };
const ORDER = ["jobs", "customers", "addresses", "messages", "notes", "documents"];

describe.skipIf(!hasDatabase)("A20b: search", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let jobId = "";
  let propertyId = "";
  let number = "";
  let otherJobId = "";
  let otherNumber = "";
  const bodies: unknown[] = [];

  const make = async (owner: Member, addressLine: string, name: string) => {
    const r = await w.request(owner, "POST", "/api/projects", {
      idempotencyKey: `project-${randomBytes(8).toString("hex")}`,
      workType: "replacement",
      leadSource: "phone_call",
      nextAction: "Measure the roof",
      nextActionDue: "2026-11-12",
      property: { addressLine, city: "Sioux Falls" },
      contact: { name, phone: "605-555-0147", consentCall: true },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return { id: r.body.project.id as string, property: r.body.project.property_id as string, number: r.body.project.jobNumber ?? `P-${r.body.project.job_number}` };
  };
  const search = async (m: Member, q: string, ins?: string) => {
    const r = await w.request(m, "GET", `/api/search?q=${encodeURIComponent(q)}${ins ? `&in=${ins}` : ""}`);
    if (r.status === 200) bodies.push(r.body);
    return r;
  };
  const groups = (r: { body: any }) => r.body.groups as Group[];
  const rowsOf = (r: { body: any }, key: string) => groups(r).find((g) => g.key === key)!.rows;

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-search@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-search@company-a.test");
    const a = await make(w.ownerA, "4417 Quillon Avenue", "Zelda Lindqvist");
    jobId = a.id;
    propertyId = a.property;
    number = a.number;
    // another rep's job: sold by the Owner, not by the Sales member
    await w.pool.query("update project set sold_by = $2 where id = $1", [jobId, w.ownerA.userId]);
    const o = await make(w.ownerA, "9 Zephyr Court", "Plain Customer");
    otherJobId = o.id;
    otherNumber = o.number;
    await make(w.ownerB, "4417 Quillon Avenue", "Zelda Lindqvist");
  }, 120_000);
  afterAll(async () => w?.close());

  it("answers all six groups in the fixed order, and honours in=", async () => {
    const r = await search(w.ownerA, "Quillon");
    expect(r.status).toBe(200);
    expect(groups(r).map((g) => g.key)).toEqual(ORDER);
    const some = await search(w.ownerA, "Quillon", "documents,jobs");
    expect(groups(some).map((g) => g.key)).toEqual(["jobs", "documents"]);
  });

  for (const role of ["owner", "pm", "sales", "gc"] as const) {
    it(`${role}: a job number, an address and a customer name each find the job, and every href opens`, async () => {
      const m = { owner: w.ownerA, pm: () => pm, sales: w.estimatorA, gc: () => gc }[role];
      const who: Member = typeof m === "function" ? m() : m;
      const digits = number.replace(/\D/g, "");
      for (const q of [number, number.toLowerCase().replace("-", ""), digits]) {
        const jobs = rowsOf(await search(who, q), "jobs");
        expect(jobs.map((j) => j.href), q).toContain(`/projects/${jobId}`);
        expect(jobs.find((j) => j.href === `/projects/${jobId}`)).toMatchObject({ title: number });
      }
      const byAddress = await search(who, "quillon ave");
      expect(rowsOf(byAddress, "jobs").map((j) => j.href)).toContain(`/projects/${jobId}`);
      expect(rowsOf(byAddress, "addresses").map((j) => j.href)).toContain(`/projects/${jobId}`);
      const byName = await search(who, "lindq");
      const cust = rowsOf(byName, "customers");
      if (role === "sales") {
        // A45: Sales see only customers of jobs they sold or are accountable for (server/customers.ts JOB_SCOPE), the same as the
        // customer panel; this job is not theirs, so the customer is not listed (its panel would refuse them).
        expect(cust).toHaveLength(0);
      } else {
        expect(cust).toHaveLength(1);
        expect(cust[0]).toMatchObject({ title: "Zelda Lindqvist", href: expect.stringMatching(/^\/team\/customers\?customer=[0-9a-f-]{36}$/) });
        expect(cust[0]!.subtitle).toContain(number);
        // The row opens the customer panel for this viewer.
        const id = /customer=([0-9a-f-]{36})$/.exec(cust[0]!.href)![1];
        expect((await w.request(who, "GET", `/api/customers/${id}`)).status, cust[0]!.href).toBe(200);
      }
      for (const r of [byAddress, byName, await search(who, number)]) {
        for (const g of groups(r)) {
          for (const row of g.rows) {
            const id = /^\/projects\/([0-9a-f-]{36})$/.exec(row.href)?.[1];
            if (id) expect((await w.request(who, "GET", `/api/projects/${id}`)).status, row.href).toBe(200);
          }
        }
      }
    });

    it(`${role}: no job the viewer may open is missing`, async () => {
      const who: Member = ({ owner: w.ownerA, pm, sales: w.estimatorA, gc })[role];
      for (const [id, num] of [[jobId, number], [otherJobId, otherNumber]] as const) {
        const opens = (await w.request(who, "GET", `/api/projects/${id}`)).status === 200;
        const found = rowsOf(await search(who, num), "jobs").some((j) => j.href === `/projects/${id}`);
        expect(found, `${role} ${num}`).toBe(opens);
      }
    });
  }

  it("Crew is refused, as on the job routes", async () => {
    expect((await w.request(w.crewA, "GET", "/api/projects/" + jobId)).status).toBe(403);
    expect((await search(w.crewA, number)).status).toBe(403);
  });

  it("another company's records never show", async () => {
    const r = await search(w.ownerB, "Quillon");
    const hrefs = groups(r).flatMap((g) => g.rows.map((x) => x.href));
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs).not.toContain(`/projects/${jobId}`);
    for (const row of rowsOf(await search(w.ownerA, "Quillon"), "jobs")) expect(row.href).toBe(`/projects/${jobId}`);
    expect(rowsOf(await search(w.ownerB, "Plain"), "customers")).toEqual([]);
    expect(rowsOf(await search(w.ownerB, "Zephyr"), "addresses")).toEqual([]);
  });

  it("documents (A32) match by kind title or job number and show each role only what its list shows; an address matches none", async () => {
    const up = await w.send(w.ownerA, "POST", `/api/projects/${jobId}/job-documents`, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 5), Buffer.from([0xff, 0xd9])]), {
      "x-rooftec-kind": "inspection_document",
      "x-rooftec-idempotency-key": `doc-${randomBytes(8).toString("hex")}`,
      "content-type": "image/jpeg",
    });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const want = `/projects/${jobId}/documents`;
    expect(rowsOf(await search(w.ownerA, number), "documents").map((r) => r.href)).toContain(want);
    expect(rowsOf(await search(w.ownerA, "inspection document"), "documents").map((r) => r.href)).toContain(want);
    expect(rowsOf(await search(gc, number), "documents").map((r) => r.href)).toContain(want); // job files: photo.read, which the General contractor holds
    for (const who of [pm, w.estimatorA]) expect(rowsOf(await search(who, number), "documents"), who.email).toEqual([]); // no photo.read, no other stored paper
    expect(rowsOf(await search(w.ownerB, number), "documents")).toEqual([]);
    expect(rowsOf(await search(w.ownerA, "Quillon"), "documents")).toEqual([]);
  });

  it("messages and notes are empty; a short or unknown query answers empty groups, not samples", async () => {
    const r = await search(w.ownerA, "Quillon");
    for (const k of ["messages", "notes", "documents"]) expect(rowsOf(r, k)).toEqual([]);
    for (const q of ["", " ", "z", "no-such-thing-xyz"]) {
      const e = await search(w.ownerA, q);
      expect(e.status).toBe(200);
      expect(groups(e).every((g) => g.rows.length === 0), q).toBe(true);
    }
  });

  it("caps each group at 8 rows", async () => {
    for (let i = 0; i < 9; i++) await make(w.ownerA, `${700 + i} Capwood Lane`, `Cap Person ${i}`);
    const r = await search(w.ownerA, "Capwood");
    expect(rowsOf(r, "jobs")).toHaveLength(8);
    expect(rowsOf(await search(w.ownerA, "Cap Person"), "customers")).toHaveLength(8);
  });

  it("a control character in q is stripped, not a 500; an unknown in= key is ignored", async () => {
    for (const q of ["\u0000ab", "Quil\u0000lon", "\u0000\u0001"]) {
      const r = await w.request(w.ownerA, "GET", `/api/search?q=${encodeURIComponent(q)}`);
      expect(r.status, JSON.stringify(q)).toBe(200);
    }
    expect(rowsOf(await search(w.ownerA, "Quil\u0000lon"), "jobs").map((j) => j.href)).toContain(`/projects/${jobId}`);
    const bogus = await search(w.ownerA, "Quillon", "bogus");
    expect(groups(bogus).map((g) => g.key)).toEqual(ORDER);
    expect(groups(await search(w.ownerA, "Quillon", "bogus,notes")).map((g) => g.key)).toEqual(["notes"]);
  });

  it("the addresses group fills its 8 rows from places the viewer may reach, not from ones it then drops", async () => {
    // Eight places with no open job sort first. The Owner takes the General contractor's map access away (a stored role rule), so he holds no
    // property.read and only places with an open job are his.
    expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "general_contractor", area: "maps", level: "none" })).status).toBe(201);
    for (let i = 0; i < 8; i++) {
      const m = await make(w.ownerA, `${i + 1} Aaa Reachcap Road`, `Retired Person ${i}`);
      await w.pool.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now() where id = $1", [m.id]);
    }
    for (let i = 0; i < 8; i++) await make(w.ownerA, `${i + 1} Zzz Reachcap Road`, `Open Person ${i}`);
    const forGc = rowsOf(await search(gc, "Reachcap"), "addresses");
    expect(forGc).toHaveLength(8);
    for (const row of forGc) expect(row.href).toMatch(/^\/projects\//);
    const forOwner = rowsOf(await search(w.ownerA, "Reachcap"), "addresses");
    expect(forOwner).toHaveLength(8);
  });

  it("holds no phone, email, amount or restricted name, and reads no City store", async () => {
    const hit = [await search(w.estimatorA, "Quillon"), await search(gc, "lindq"), await search(w.estimatorA, number), await search(gc, number)];
    for (const r of hit) expect(r.status).toBe(200);
    expect(keysIn(bodies)).toEqual([]);
    const text = JSON.stringify(bodies);
    expect(text).not.toContain("605-555");
    expect(text).not.toMatch(/@/);
    for (const g of bodies as Array<{ groups: Group[] }>) for (const x of g.groups) for (const row of x.rows) expect(Object.keys(row).sort()).toEqual(["href", "id", "subtitle", "title"]);
    const src = (await import("node:fs")).readFileSync("server/search.ts", "utf8");
    expect(src).not.toMatch(/(from|join)\s+(permit|parcel|city_\w+|\w*_store)\b|permit_|parcel_/i);
  });
});
