import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type Member, type World } from "./helpers";
import { paymentApiWorld } from "./payment-api-helpers";

// A20c: Message support and the support contact. Every value is synthetic.

const TEXT = "SYNTHETIC-SUPPORT-TEXT the ridge cap list will not save";

describe.skipIf(!hasDatabase)("A20c: support messages and the support contact", () => {
  let w: World;
  let admin: Member;
  let pm: Member;
  let sales: Member;
  let gc: Member;
  let people: Array<[string, Member]>;

  const bell = async (m: Member) => {
    const r = await w.request(m, "GET", "/api/notifications");
    expect(r.status).toBe(200);
    return (r.body as { items: Array<{ id: string | null; kind: string; text: string; href: string | null }> }).items.filter((i) => i.kind === "support_message");
  };
  const count = async () => Number((await w.pool.query("select count(*) as n from notification where kind = 'support_message'")).rows[0].n);

  beforeAll(async () => {
    w = await paymentApiWorld("a20c");
    admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    sales = await w.addMember(w.companyA, "estimator", "sales@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    people = [["admin", admin], ["pm", pm], ["sales", sales], ["gc", gc], ["crew", w.crewA]];
  }, 120_000);
  afterAll(async () => w?.close());

  it("a message from each role reaches the Owner's bell and nobody else's, with no text in the notice", async () => {
    for (const [who, m] of people) {
      const before = await count();
      const r = await w.request(m, "POST", "/api/support", { topic: "broken", text: `${TEXT} (${who})` });
      expect(r.status, `${who} ${JSON.stringify(r.body)}`).toBe(201);
      expect(Object.keys(r.body as object).sort()).toEqual(["id", "sentAt"]);
      expect(await count()).toBe(before + 1);
    }
    const notices = await bell(w.ownerA);
    expect(notices).toHaveLength(5);
    expect(notices.every((n) => n.href?.startsWith("/support/"))).toBe(true);
    for (const [, m] of people) expect(await bell(m)).toEqual([]);
    const stored = await w.pool.query("select membership_id, kind, payload::text as p from notification where kind = 'support_message'");
    expect(new Set(stored.rows.map((r) => r.membership_id))).toEqual(new Set([w.ownerA.membershipId]));
    expect(JSON.stringify(stored.rows)).not.toContain("SYNTHETIC-SUPPORT-TEXT");
    expect(JSON.stringify([notices, (await w.request(w.ownerA, "GET", "/api/notifications")).body])).not.toContain("SYNTHETIC-SUPPORT-TEXT");
  });

  it("an Owner's own message makes no notice", async () => {
    const before = await count();
    const r = await w.request(w.ownerA, "POST", "/api/support", { topic: "idea", text: "SYNTHETIC-SUPPORT-TEXT owner's own" });
    expect(r.status).toBe(201);
    expect(await count()).toBe(before);
  });

  it("the write-time rule holds on its own: an Admin is not handed a notice, and the bell hides one that is stored", async () => {
    const { notify } = await import("../../server/notifications");
    const id = (await w.request(pm, "POST", "/api/support", { topic: "question", text: "SYNTHETIC-SUPPORT-TEXT hand-made" })).body as { id: string };
    const c = await w.pool.connect();
    try {
      expect(await notify(c, { companyId: w.companyA, kind: "support_message", recipients: [admin.membershipId], payload: { supportId: id.id } })).toBe(0);
    } finally {
      c.release();
    }
    // A stored row for an Admin (written by hand) is not shown.
    await w.pool.query("insert into notification (company_id, membership_id, kind, payload) values ($1, $2, 'support_message', '{}')", [w.companyA, admin.membershipId]);
    expect(await bell(admin)).toEqual([]);
    const choices = (await w.request(admin, "GET", "/api/notifications/choices")).body as { choices: Array<{ kind: string }> };
    expect(choices.choices.map((x) => x.kind)).not.toContain("support_message");
    expect(((await w.request(w.ownerA, "GET", "/api/notifications/choices")).body as { choices: Array<{ kind: string }> }).choices.map((x) => x.kind)).toContain("support_message");
    await w.pool.query("delete from notification where membership_id = $1 and kind = 'support_message'", [admin.membershipId]).catch(() => undefined);
  });

  it("only the Owner reads /support and /support/:id", async () => {
    const list = await w.request(w.ownerA, "GET", "/api/support");
    expect(list.status).toBe(200);
    const rows = list.body as Array<{ id: string; topic: string; text: string; senderName: string; sentAt: string }>;
    expect(rows.length).toBeGreaterThanOrEqual(6);
    expect(Object.keys(rows[0]!).sort()).toEqual(["id", "senderName", "sentAt", "text", "topic"]);
    expect(rows.some((r) => r.text.includes("(gc)"))).toBe(true);
    const one = await w.request(w.ownerA, "GET", `/api/support/${rows[0]!.id}`);
    expect(one.status).toBe(200);
    expect((one.body as { text: string }).text).toBe(rows[0]!.text);
    for (const [who, m] of [...people, ["estimatorA", w.estimatorA] as [string, Member]]) {
      expect((await w.request(m, "GET", "/api/support")).status, who).toBe(403);
      expect((await w.request(m, "GET", `/api/support/${rows[0]!.id}`)).status, who).toBe(403);
      expect(JSON.stringify((await w.request(m, "GET", "/api/support")).body)).not.toContain("SYNTHETIC-SUPPORT-TEXT");
    }
    expect((await w.request(w.ownerA, "GET", "/api/support/00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("is in the audit trail with who, when and the topic, and an Admin reading /audit never sees the text", async () => {
    const audit = await w.request(admin, "GET", "/api/audit");
    expect(audit.status).toBe(200);
    expect((audit.body as Array<{ table_name: string }>).some((r) => r.table_name === "support_message")).toBe(true);
    expect(JSON.stringify(audit.body)).not.toContain("SYNTHETIC-SUPPORT-TEXT");
    // The stored audit rows hold no text either (the export reads before/after).
    const rows = await w.pool.query("select actor_user_id, action, after::text as a from audit_event where table_name = 'support_message'");
    expect(rows.rows.length).toBeGreaterThanOrEqual(6);
    expect(rows.rows.every((r) => r.actor_user_id && !r.a.includes("SYNTHETIC-SUPPORT-TEXT") && r.a.includes('"topic"'))).toBe(true);
    expect((await w.pool.query("select 1 from pg_trigger where tgrelid = 'support_message'::regclass and tgname like '%audit%'")).rows).toEqual([]);
  });

  it("refuses a bad topic, a bad text, and an unsigned request", async () => {
    for (const body of [{ topic: "other", text: "x" }, { topic: "idea", text: "   " }, { topic: "idea", text: "x".repeat(2001) }, { topic: "idea" }, {}]) {
      expect((await w.request(pm, "POST", "/api/support", body)).status).toBe(400);
    }
    const nul = await w.request(pm, "POST", "/api/support", { topic: "idea", text: "SYNTHETIC-SUPPORT-TEXT nul\u0000byte" });
    expect(nul.status).toBe(201);
    expect((await w.pool.query("select text from support_message where id = $1", [(nul.body as { id: string }).id])).rows[0].text).toBe("SYNTHETIC-SUPPORT-TEXT nulbyte");
  });

  it("the table is append-only, and another company never sees a message or a notice", async () => {
    await expect(w.pool.query("update support_message set text = 'x'")).rejects.toThrow(/append-only/);
    await expect(w.pool.query("delete from support_message")).rejects.toThrow(/append-only/);
    await expect(w.pool.query("truncate support_message")).rejects.toThrow(/append-only/);
    await w.request(w.ownerB, "POST", "/api/support", { topic: "question", text: "SYNTHETIC-SUPPORT-TEXT from company B" });
    const a = (await w.request(w.ownerA, "GET", "/api/support")).body as Array<{ text: string }>;
    const b = (await w.request(w.ownerB, "GET", "/api/support")).body as Array<{ text: string }>;
    expect(a.some((r) => r.text.includes("company B"))).toBe(false);
    expect(b.map((r) => r.text)).toEqual(["SYNTHETIC-SUPPORT-TEXT from company B"]);
    expect((await bell(w.ownerB)).length).toBe(0); // the sender is the Owner of B
    expect((await bell(w.ownerA)).length).toBeGreaterThanOrEqual(6);
  });

  it("the support contact reads null until set; the Owner and an Admin set it with history; others are refused", async () => {
    for (const [who, m] of people) {
      const r = await w.request(m, "GET", "/api/company/support-contact");
      expect(r.status, who).toBe(200);
      expect(r.body, who).toMatchObject({ supportEmail: null, supportPhone: null, history: [] });
    }
    for (const [who, m] of [["pm", pm], ["sales", sales], ["gc", gc], ["crew", w.crewA]] as Array<[string, Member]>) {
      expect((await w.request(m, "PUT", "/api/company/support-contact", { supportEmail: "x@example.test" })).status, who).toBe(403);
    }
    expect((await w.request(w.ownerA, "PUT", "/api/company/support-contact", {})).status).toBe(400);
    expect((await w.request(w.ownerA, "PUT", "/api/company/support-contact", { supportEmail: "not an email" })).status).toBe(400);
    expect((await w.request(w.ownerA, "PUT", "/api/company/support-contact", { supportPhone: "12" })).status).toBe(400);
    const set = await w.request(w.ownerA, "PUT", "/api/company/support-contact", { supportEmail: "help@example.test", supportPhone: "(605) 555-0100" });
    expect(set.status).toBe(201);
    expect(set.body).toEqual({ supportEmail: "help@example.test", supportPhone: "(605) 555-0100" });
    expect((await w.request(admin, "PUT", "/api/company/support-contact", { supportEmail: "desk@example.test" })).status).toBe(201);
    const read = (await w.request(gc, "GET", "/api/company/support-contact")).body as { supportEmail: string; supportPhone: string; history: Array<{ field: string; text: string | null; created_by: string }> };
    expect(read).toMatchObject({ supportEmail: "desk@example.test", supportPhone: "(605) 555-0100" });
    expect(read.history.map((h) => h.text)).toEqual(["help@example.test", "(605) 555-0100", "desk@example.test"]);
    expect(read.history[2]!.created_by).toBe(admin.userId);
    expect((await w.request(w.ownerA, "PUT", "/api/company/support-contact", { supportEmail: null })).status).toBe(201);
    expect(((await w.request(pm, "GET", "/api/company/support-contact")).body as { supportEmail: unknown }).supportEmail).toBeNull();
    expect(((await w.request(w.ownerB, "GET", "/api/company/support-contact")).body as { supportPhone: unknown }).supportPhone).toBeNull();
    await expect(w.pool.query("update company_support_value set value = null")).rejects.toThrow(/append-only/);
  });
});
