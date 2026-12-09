import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { executedAt, paymentApiWorld } from "./payment-api-helpers";
import { buildRoof, hasDatabase, type Member, type World } from "./helpers";
import { approve, CASH, oneSection, prepare, prepared } from "./quote-helpers";
import { prepareChange } from "./t15-api-helpers";

// A20a: the bell. Notices are written in the transaction of their event, go only to members the access check lets receive them,
// show only the caller's own, and hold no money. Every value is synthetic.

const MONEY_KEY = /(cents|amount|price|total|cost|rate|margin|overhead|fee|dollar|payment|deposit|installment|balance|commission|invoice|receipt|revenue|profit|received|paid|cleared|clearing|credit|value|base|change)/i;
const DOLLARS = /\$\s?\d/;

function scan(value: unknown, path = "", out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v, i) => scan(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (MONEY_KEY.test(k)) out.push(`${path}.${k}`);
      scan(v, `${path}.${k}`, out);
    }
  } else if (typeof value === "string" && DOLLARS.test(value)) out.push(`${path}: ${value}`);
  return out;
}

describe.skipIf(!hasDatabase)("A20a: notices and the bell", () => {
  let w: World;
  let sales: Member;
  let pm: Member;
  let gc: Member;
  let address = 900;
  const bodies: unknown[] = [];

  const list = async (m: Member) => {
    const r = await w.request(m, "GET", "/api/notifications");
    expect(r.status).toBe(200);
    bodies.push(r.body);
    return r.body as { items: Array<{ id: string | null; kind: string; text: string; where: string; createdAt: string; href: string | null; overdue: boolean; needsYou: boolean; readAt: string | null }>; unread: number; unreadOverdue: number };
  };
  const kinds = async (m: Member) => (await list(m)).items.filter((i) => i.id !== null).map((i) => i.kind);
  const count = async () => Number((await w.pool.query("select count(*) as n from notification")).rows[0].n);
  const jobOf = async (m: Member) => {
    const built = await buildRoof(w, w.ownerA, `${(address += 2)} Bell Ave`, oneSection("2200", "6.00"));
    await w.pool.query("update project set sold_by = $2 where id = $1", [built.projectId, m.userId]);
    return built.projectId;
  };

  beforeAll(async () => {
    w = await paymentApiWorld("a20a");
    sales = await w.addMember(w.companyA, "estimator", "sales@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  it("an Owner preparing a draft notifies no one", async () => {
    const projectId = await jobOf(sales);
    const r = await prepare(w, w.ownerA, projectId, { pricing: CASH });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await count()).toBe(0);
  });

  let salesVersion = "";
  it("a Sales draft notifies the Owner and the Project manager, not Sales, not the General contractor, not Crew", async () => {
    const projectId = await jobOf(sales);
    const v = await prepared(w, sales, projectId, { pricing: CASH });
    salesVersion = v.version.id;
    for (const m of [w.ownerA, pm]) {
      const items = (await list(m)).items.filter((i) => i.id !== null);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ kind: "quote_waiting_approval", needsYou: true, readAt: null, overdue: false });
      expect(items[0]!.text).toMatch(/^Quote version 1 on job P-\d+ is waiting for approval\.$/);
      expect(items[0]!.href).toBe(`/projects/${projectId}/quote`);
    }
    for (const m of [sales, gc, w.crewA, w.estimatorA]) expect(await kinds(m)).toEqual([]);
  });

  it("an approval notifies the preparer, not the approver; the waiting notice stops asking", async () => {
    const r = await approve(w, w.ownerA, salesVersion);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const mine = (await list(sales)).items.filter((i) => i.id !== null);
    expect(mine.map((i) => i.kind)).toEqual(["quote_decision"]);
    expect(mine[0]!.text).toMatch(/was approved\.$/);
    expect(await kinds(w.ownerA)).toEqual(["quote_waiting_approval"]);
    expect((await list(w.ownerA)).items.find((i) => i.kind === "quote_waiting_approval")!.needsYou).toBe(false);
  });

  it("a decision notice counts as unread until it is marked read; a settled waiting notice counts too", async () => {
    const ownerBefore = await list(w.ownerA);
    expect(ownerBefore.items.filter((i) => i.kind === "quote_waiting_approval" && !i.needsYou && i.readAt === null)).not.toHaveLength(0);
    const mine = await list(sales);
    const decision = mine.items.find((i) => i.kind === "quote_decision" && i.needsYou === false && i.readAt === null)!;
    expect(decision.id).not.toBeNull();
    // Every stored notice with no read mark is in the count, "needs you" or not; the bell's number is the server's number.
    expect(mine.unread).toBe(mine.items.filter((i) => i.readAt === null).length);
    expect(mine.unread).toBeGreaterThan(0);
    expect((await w.request(sales, "POST", `/api/notifications/${decision.id}/read`, {})).status).toBe(200);
    const after = await list(sales);
    expect(after.items.find((i) => i.id === decision.id)!.readAt).not.toBeNull();
    expect(after.unread).toBe(mine.unread - 1);
  });

  it("a return by the Project manager notifies the preparer", async () => {
    const projectId = await jobOf(sales);
    const v = await prepared(w, sales, projectId, { pricing: CASH });
    const got = await w.request(pm, "GET", `/api/quote-versions/${v.version.id}`);
    const r = await w.request(pm, "POST", `/api/quote-versions/${v.version.id}/return`, { revision: got.body.version.revision, reason: "Please re-measure the garage." });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const text = (await list(sales)).items.filter((i) => i.kind === "quote_decision").map((i) => i.text);
    expect(text.some((t) => /was returned for changes\.$/.test(t))).toBe(true);
    expect(text.join(" ")).not.toContain("garage");
  });

  it("a change-order version by Sales notifies only the Owner/Admin; its approval notifies the preparer", async () => {
    const executed = await executedAt(w, "10000.00");
    await w.pool.query("update project set sold_by = $2 where id = $1", [executed.projectId, sales.userId]);
    const before = await count();
    const ownerBefore = (await kinds(w.ownerA)).length;
    const pmBefore = (await kinds(pm)).length;
    const r = await prepareChange(w, sales, executed.projectId, { pricing: CASH });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await count()).toBe(before + 1);
    const owner = await list(w.ownerA);
    expect(owner.items.filter((i) => i.id !== null)).toHaveLength(ownerBefore + 1);
    expect(owner.items.find((i) => i.kind === "change_order_waiting")!.text).toMatch(/^A change order on job P-\d+ is waiting for approval\.$/);
    expect(await kinds(pm)).toHaveLength(pmBefore);
    expect(await kinds(pm)).not.toContain("change_order_waiting");
    for (const m of [gc, w.crewA, sales]) expect(await kinds(m)).not.toContain("change_order_waiting");
    // The PM cannot approve or return a change order, so the Owner does.
    const approved = await approve(w, w.ownerA, r.body.version.id);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(await kinds(sales)).toContain("change_order_decision");
  });

  it("marks one notice read, then all; another member's or another company's id is a 404", async () => {
    const ownerList = (await list(w.ownerA)).items.filter((i) => i.id !== null);
    expect(ownerList.length).toBeGreaterThan(1);
    const before = await list(w.ownerA);
    const id = ownerList[0]!.id!;
    // Not this member's own: 404 for Crew, Sales, and the other company's Owner.
    for (const m of [w.crewA, sales, w.ownerB]) expect((await w.request(m, "POST", `/api/notifications/${id}/read`, {})).status).toBe(404);
    expect((await w.request(w.ownerA, "POST", "/api/notifications/not-an-id/read", {})).status).toBe(404);
    expect((await w.request(w.ownerA, "POST", `/api/notifications/${id}/read`, {})).body).toEqual({ ok: true });
    expect((await w.request(w.ownerA, "POST", `/api/notifications/${id}/read`, {})).status).toBe(200);
    const after = await list(w.ownerA);
    expect(after.items.find((i) => i.id === id)!.readAt).not.toBeNull();
    expect(after.unread).toBe(before.unread - 1);
    expect((await w.request(w.ownerA, "POST", "/api/notifications/read-all", {})).body).toEqual({ ok: true });
    const all = await list(w.ownerA);
    expect(all.items.filter((i) => i.id !== null).every((i) => i.readAt !== null)).toBe(true);
    // The Project manager's own notices are untouched by the Owner's read-all.
    expect((await list(pm)).items.filter((i) => i.id !== null).some((i) => i.readAt === null)).toBe(true);
  });

  it("Crew never sees the Owner's notices, and another company's notices never show", async () => {
    expect((await list(w.crewA)).items.filter((i) => i.id !== null)).toEqual([]);
    expect((await list(w.ownerB)).items.filter((i) => i.id !== null)).toEqual([]);
    expect(JSON.stringify((await list(w.crewA)).items)).not.toMatch(/quote|change order/i);
  });

  it("choices list the kinds a member may receive, and turning a kind off hides it", async () => {
    const own = await w.request(w.ownerA, "GET", "/api/notifications/choices");
    bodies.push(own.body);
    expect(own.body.choices).toEqual(expect.arrayContaining([{ kind: "quote_waiting_approval", on: true }, { kind: "change_order_waiting", on: true }, { kind: "backup", on: true }]));
    const pmChoices = (await w.request(pm, "GET", "/api/notifications/choices")).body.choices.map((c: { kind: string }) => c.kind);
    expect(pmChoices).toContain("quote_waiting_approval");
    expect(pmChoices).not.toContain("change_order_waiting");
    expect(pmChoices).not.toContain("backup");
    expect((await w.request(pm, "GET", "/api/notifications/choices")).body.choices.some((c: { kind: string }) => c.kind === "quote_waiting_approval")).toBe(true);
    // A kind the member may not receive, an unknown kind and a bad body are refused.
    expect((await w.request(pm, "PUT", "/api/notifications/choices", { kind: "change_order_waiting", on: false })).status).toBe(400);
    expect((await w.request(pm, "PUT", "/api/notifications/choices", { kind: "nope", on: false })).status).toBe(400);
    expect((await w.request(pm, "PUT", "/api/notifications/choices", { kind: "quote_waiting_approval", on: "no" })).status).toBe(400);
    expect((await kinds(pm)).includes("quote_waiting_approval")).toBe(true);
    expect((await w.request(pm, "PUT", "/api/notifications/choices", { kind: "quote_waiting_approval", on: false })).status).toBe(200);
    expect((await kinds(pm)).includes("quote_waiting_approval")).toBe(false);
    expect((await w.request(pm, "GET", "/api/notifications/choices")).body.choices).toContainEqual({ kind: "quote_waiting_approval", on: false });
    // Someone else's choice is not mine: the Owner still has hers.
    expect((await kinds(w.ownerA)).includes("quote_waiting_approval")).toBe(true);
    expect((await w.request(pm, "PUT", "/api/notifications/choices", { kind: "quote_waiting_approval", on: true })).status).toBe(200);
    expect((await kinds(pm)).includes("quote_waiting_approval")).toBe(true);
  });

  it("the backup notice is computed at read time for backup.read only, has no id, and a choice hides it", async () => {
    // A fresh server has run no backup: a warning.
    const first = (await list(w.ownerA)).items.filter((i) => i.kind === "backup");
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ id: null, readAt: null, needsYou: true, overdue: false });
    for (const m of [pm, sales, gc, w.crewA]) expect((await list(m)).items.some((i) => i.kind === "backup")).toBe(false);
    // A failed run is an alert and counts as unread and overdue; marking all read does not clear a computed notice.
    await w.pool.query("insert into backup_run (status, finished_at, reason) values ('failed', now(), 'the offsite copy could not be reached')");
    try {
      const failed = await list(w.ownerA);
      expect(failed.items.find((i) => i.kind === "backup")).toMatchObject({ id: null, overdue: true });
      expect(failed.unreadOverdue).toBe(1);
      await w.request(w.ownerA, "POST", "/api/notifications/read-all", {});
      expect((await list(w.ownerA)).unread).toBe(1);
      expect((await w.request(w.ownerA, "PUT", "/api/notifications/choices", { kind: "backup", on: false })).status).toBe(200);
      const off = await list(w.ownerA);
      expect(off.items.some((i) => i.kind === "backup")).toBe(false);
      expect(off.unread).toBe(0);
      expect(off.unreadOverdue).toBe(0);
    } finally {
      await w.pool.query("delete from backup_run");
    }
  });

  it("a kind the member may not receive neither uses up the newest 100 nor is marked by Mark all read", async () => {
    // Sales may not receive change_order_waiting (it needs estimate.approve). 101 newer notices of it, written straight to the table,
    // must not push Sales' own notices out of the list, and read-all must leave them unread.
    const before = (await list(sales)).items.filter((i) => i.id !== null);
    expect(before.length).toBeGreaterThan(0);
    await w.pool.query(
      `insert into notification (company_id, membership_id, kind, event_at, payload)
       select $1, $2, 'change_order_waiting', now() + interval '1 hour' + (g || ' seconds')::interval, '{}'::jsonb from generate_series(1, 101) g`,
      [w.companyA, sales.membershipId],
    );
    const after = (await list(sales)).items.filter((i) => i.id !== null);
    expect(after.map((i) => i.id)).toEqual(before.map((i) => i.id));
    await w.request(sales, "POST", "/api/notifications/read-all", {});
    expect((await list(sales)).items.filter((i) => i.id !== null).every((i) => i.readAt !== null)).toBe(true);
    const hidden = await w.pool.query("select count(*) as n from notification where membership_id = $1 and kind = 'change_order_waiting' and read_at is null", [sales.membershipId]);
    expect(Number(hidden.rows[0].n)).toBe(101);
    // A kind the member turned off is likewise left alone.
    expect((await w.request(pm, "PUT", "/api/notifications/choices", { kind: "quote_waiting_approval", on: false })).status).toBe(200);
    const waitingUnread = async () => Number((await w.pool.query("select count(*) as n from notification where membership_id = $1 and kind = 'quote_waiting_approval' and read_at is null", [pm.membershipId])).rows[0].n);
    const held = await waitingUnread();
    expect(held).toBeGreaterThan(0);
    await w.request(pm, "POST", "/api/notifications/read-all", {});
    expect(await waitingUnread()).toBe(held);
    expect((await w.request(pm, "PUT", "/api/notifications/choices", { kind: "quote_waiting_approval", on: true })).status).toBe(200);
  });

  it("an Español member's bell reads in Español: the sentences, the place and the backup notice; an English member's stays English", async () => {
    for (const m of [pm, w.ownerA]) expect((await w.request(m, "PUT", "/api/me/language", { language: "es" })).status).toBe(200);
    // The backup notice was turned off by the test above; turn it back on for this one.
    expect((await w.request(w.ownerA, "PUT", "/api/notifications/choices", { kind: "backup", on: true })).status).toBe(200);
    try {
      const mine = (await list(pm)).items.filter((i) => i.id !== null);
      expect(mine.length).toBeGreaterThan(0);
      const waiting = mine.find((i) => i.kind === "quote_waiting_approval")!;
      expect(waiting.text).toMatch(/^La versión 1 de la cotización del trabajo P-\d+ espera aprobación\.$/);
      expect(waiting.where).toMatch(/^P-\d+$/);
      for (const i of mine) expect(i.text, i.kind).not.toMatch(/\b(Quote|Change order|waiting|approved|returned|job|is|was)\b/i);
      // The Owner's backup notice (no backup has run) is worded from its code, and its place is the Spanish word.
      const backup = (await list(w.ownerA)).items.find((i) => i.kind === "backup")!;
      expect(backup.text).toMatch(/^Todavía no se ha hecho ninguna copia de seguridad en este servidor\. Las fotos se quedan/);
      expect(backup.where).toBe("Copias de seguridad");
      // Another member of the same company who reads English is not changed by it.
      const english = (await list(sales)).items;
      expect(english.every((i) => !/versión|trabajo/.test(i.text))).toBe(true);
    } finally {
      for (const m of [pm, w.ownerA]) await w.request(m, "PUT", "/api/me/language", { language: "en" });
    }
    expect((await list(pm)).items.find((i) => i.kind === "quote_waiting_approval")!.text).toMatch(/^Quote version 1 on job P-\d+ is waiting for approval\.$/);
    expect((await list(w.ownerA)).items.find((i) => i.kind === "backup")!.where).toBe("Backups");
    expect((await w.request(w.ownerA, "PUT", "/api/notifications/choices", { kind: "backup", on: false })).status).toBe(200);
  });

  it("no money anywhere: no money key and no dollar amount in any answer, and none in a stored payload", async () => {
    expect(bodies.length).toBeGreaterThan(10);
    expect(scan(bodies)).toEqual([]);
    const { rows } = await w.pool.query<{ payload: unknown }>("select payload from notification");
    expect(rows.length).toBeGreaterThan(3);
    expect(scan(rows.map((r) => r.payload))).toEqual([]);
    for (const r of rows) expect(Object.keys(r.payload as object).sort().filter((k) => !["decision", "jobNumber", "projectId", "versionNumber"].includes(k))).toEqual([]);
  });
});
