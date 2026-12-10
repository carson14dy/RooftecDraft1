import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { seedContact } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";
import { key } from "./quote-helpers";

// A45 T1: the search's customers group: scoped by role, one row per customer (the survivor of a merged group), linking to the customers screen.
describe.skipIf(!hasDatabase)("A45: search customers group", () => {
  let w: World;
  let eli: Member;
  let mine: { projectId: string; contactId: string };
  let elis: { projectId: string; contactId: string };
  beforeAll(async () => {
    w = await createWorld({});
    eli = await w.addMember(w.companyA, "estimator", "eli-search@company-a.test");
    const a = await newProject(w, w.ownerA, "1 Searchable Way"); // sold by w.estimatorA
    const b = await newProject(w, w.ownerA, "2 Searchable Way");
    await w.pool.query("update project set sold_by = $2 where id = $1", [b.projectId, eli.userId]);
    mine = { projectId: a.projectId, contactId: (await seedContact(w, w.companyA, a.projectId, "Quenby Searchone")).contactId };
    elis = { projectId: b.projectId, contactId: (await seedContact(w, w.companyA, b.projectId, "Quenby Searchtwo")).contactId };
  }, 120_000);
  afterAll(async () => w?.close());

  const rows = async (m: Member, q: string) => {
    const r = await w.request(m, "GET", `/api/search?q=${encodeURIComponent(q)}&in=customers`);
    expect(r.status).toBe(200);
    return r.body.groups[0].rows as Array<{ id: string; title: string; subtitle: string; href: string }>;
  };

  it("the Owner finds a customer once; href opens the customers screen on that contact", async () => {
    const r = await rows(w.ownerA, "Quenby Searchone");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: mine.contactId, title: "Quenby Searchone", href: `/team/customers?customer=${mine.contactId}` });
    expect(r[0]!.subtitle).toContain("1 Searchable Way");
    expect((await rows(w.ownerA, "Quenby Search")).map((x) => x.id).sort()).toEqual([mine.contactId, elis.contactId].sort());
  });

  it("Sales find only customers on their own jobs", async () => {
    expect((await rows(w.estimatorA, "Quenby Search")).map((x) => x.id)).toEqual([mine.contactId]);
    expect((await rows(eli, "Quenby Search")).map((x) => x.id)).toEqual([elis.contactId]);
    expect(await rows(w.estimatorA, "Quenby Searchtwo")).toEqual([]);
  });

  it("Crew is refused, as the customer routes refuse it", async () => {
    expect((await w.request(w.crewA, "GET", "/api/search?q=Quenby&in=customers")).status).toBe(403);
    expect((await w.request(w.crewA, "GET", "/api/customers")).status).toBe(403);
  });

  it("another company's owner finds nothing", async () => {
    expect(await rows(w.ownerB, "Quenby")).toEqual([]);
  });

  it("a merged customer appears once, under the survivor, and the merged-away member never as its own row", async () => {
    const a = await newProject(w, w.ownerA, "3 Searchable Way");
    const b = await newProject(w, w.ownerA, "4 Searchable Way");
    const ca = (await seedContact(w, w.companyA, a.projectId, "Mergeq Survivor")).contactId;
    const cb = (await seedContact(w, w.companyA, b.projectId, "Mergeq Absorbed")).contactId;
    const revision = (await w.pool.query("select revision from contact where id = $1", [cb])).rows[0].revision;
    const m = await w.request(w.ownerA, "POST", `/api/customers/${cb}/merge`, { into: ca, revision, idempotencyKey: key("search-merge") });
    expect(m.status, JSON.stringify(m.body)).toBe(200);
    const r = await rows(w.ownerA, "Mergeq");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: ca, title: "Mergeq Survivor", href: `/team/customers?customer=${ca}` });
    // Matching the absorbed member's name still finds the customer, under the survivor.
    expect((await rows(w.ownerA, "Mergeq Absorbed")).map((x) => x.id)).toEqual([ca]);
  });

  it("escapes LIKE characters", async () => {
    expect(await rows(w.ownerA, "%%")).toEqual([]);
  });
});
