import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { erecordsConsent, localDay, tokenOf } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, invoice, ledger, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// A34a (docs/changes/2026-12-10-A34a.md): the payments rules in the engine. Synthetic figures: a $10,000.00 job, a $3,000.00 deposit.

const keysOf = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(keysOf) : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keysOf(x)]) : []);
const MONEY_KEY = /amount|cents|dollar|price|total|paid|balance|cost|profit|rate|\$/i;

describe.skipIf(!hasDatabase)("A34a: payments rules", () => {
  let w: World;
  let admin: Member;
  let sales: Member;
  let pm: Member;
  let gc: Member;
  let day: string;
  let e: Awaited<ReturnType<typeof executedAt>>;

  const bell = async (m: Member) => {
    const r = await w.request(m, "GET", "/api/notifications");
    expect(r.status).toBe(200);
    return r.body.items as Array<{ id: string | null; kind: string; text: string; href: string | null }>;
  };
  const PAY_KINDS = ["payment_recorded", "invoice_issued"];

  beforeAll(async () => {
    w = await paymentApiWorld("a34a");
    day = await today(w);
    admin = await w.addMember(w.companyA, "owner_admin", "admin-a34a@company-a.test");
    sales = await w.addMember(w.companyA, "estimator", "sales-a34a@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a34a@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a34a@company-a.test");
    e = await executedAt(w, "10000.00");
    await w.pool.query("update project set sold_by = $2 where id = $1", [e.projectId, sales.userId]);
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
  }, 300_000);
  afterAll(async () => w?.close());

  describe("notices", () => {
    it("a recorded payment and an issued invoice notify the other Owner/Admin, never the actor or another role, and hold no amount", async () => {
      await w.pool.query("delete from notification");
      expect((await pay(w, e.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
      expect((await invoice(w, e.agreementId, "progress")).status).toBe(201);
      const { rows } = await w.pool.query<{ user_id: string; kind: string; payload: Record<string, unknown> }>(
        "select m.user_id, n.kind, n.payload from notification n join membership m on m.id = n.membership_id where n.kind = any($1)", [PAY_KINDS]);
      expect(rows.map((r) => [r.kind, r.user_id]).sort()).toEqual([["invoice_issued", admin.userId], ["payment_recorded", admin.userId]]);
      for (const r of rows) {
        expect(r.payload).toMatchObject({ projectId: e.projectId });
        expect(Object.keys(r.payload).sort()).toEqual(["installment", "jobNumber", "projectId"]);
        expect(keysOf(r.payload).filter((k) => MONEY_KEY.test(k))).toEqual([]);
        // projectId is a random UUID (checked above) and can hold "000" by chance; look for amounts in the other keys only.
        const { projectId: _id, ...rest } = r.payload;
        expect(JSON.stringify(rest)).not.toMatch(/\$|\d{4}\.\d{2}|000/);
      }
    });

    it("no role's bell holds an amount or a dollar figure, and only Owner/Admin hold the payment kinds", async () => {
      for (const m of [w.ownerA, admin, sales, pm, gc, w.crewA]) {
        const items = await bell(m);
        for (const i of items) {
          expect(i.text, `${m.email} ${i.kind}`).not.toMatch(/\$|\d[\d,]*\.\d{2}|3,?000|4,?000/);
        }
        const mine = items.filter((i) => PAY_KINDS.includes(i.kind));
        if (m === admin) {
          expect(mine.map((i) => i.kind).sort()).toEqual([...PAY_KINDS].sort());
          expect(mine.find((i) => i.kind === "payment_recorded")!.text).toMatch(/^A payment was recorded on job P-\d+ \(deposit\)\.$/);
          expect(mine.find((i) => i.kind === "invoice_issued")!.text).toMatch(/^An invoice was issued on job P-\d+ \(progress payment\)\.$/);
        } else expect(mine, m.email).toEqual([]);
      }
      const choices = async (m: Member) => ((await w.request(m, "GET", "/api/notifications/choices")).body.choices as Array<{ kind: string }>).map((c) => c.kind);
      for (const m of [w.ownerA, admin]) for (const k of PAY_KINDS) expect(await choices(m), m.email).toContain(k);
      for (const m of [sales, pm, gc, w.crewA]) for (const k of PAY_KINDS) expect(await choices(m), m.email).not.toContain(k);
    });

    it("a replayed invoice raises no second notice", async () => {
      const k = key("inv");
      expect((await invoice(w, e.agreementId, "final", w.ownerA, k)).status).toBe(201);
      const before = (await w.pool.query("select 1 from notification where kind = 'invoice_issued'")).rowCount;
      expect((await invoice(w, e.agreementId, "final", w.ownerA, k)).status).toBe(200);
      expect((await w.pool.query("select 1 from notification where kind = 'invoice_issued'")).rowCount).toBe(before);
    });
  });

  describe("the payments read", () => {
    it("reports the next reminder day as not set, offers no draft and no send control, and is Owner/Admin only", async () => {
      const r = await ledger(w, e.projectId);
      expect(r.status).toBe(200);
      expect(r.body.reminder.nextDay).toMatchObject({ known: false });
      expect(r.body.reminder.nextDay.reason).toMatch(/not set/);
      expect(Object.keys(r.body.reminder)).toEqual(["nextDay"]);
      // A34 turns "no send key" into the presence rules (the describe below); a reminder draft and a ready-made link are still nowhere.
      expect(keysOf(r.body).filter((k) => /^(mailto|sms|reminderDraft)|byEmail|byText/i.test(k))).toEqual([]);
      for (const m of [sales, pm, gc, w.crewA]) {
        const x = await ledger(w, e.projectId, m);
        expect(x.status, m.email).toBe(403);
        expect(JSON.stringify(x.body)).not.toMatch(/reminder/);
      }
    });
  });

  describe("A34: the send controls on the payments read", () => {
    type Doc = { id: string; kind: string; installment: string; send?: { text?: { recipients: Array<Record<string, string>> }; email?: { recipients: Array<Record<string, string>> } } };
    /** A job with an unsettled progress invoice, a settled deposit invoice, its receipt, and a credit memo on the progress invoice. */
    async function job() {
      const j = await executedAt(w, "10000.00");
      expect((await postSchedule(w, j.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
      expect((await invoice(w, j.agreementId, "deposit")).status).toBe(201);
      expect((await pay(w, j.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
      const progress = await invoice(w, j.agreementId, "progress");
      expect(progress.status).toBe(201);
      const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${progress.body.document.id}/credit-memos`, { idempotencyKey: key("credit"), amount: "100.00", reason: "Goodwill adjustment" });
      expect(memo.status, JSON.stringify(memo.body)).toBe(201);
      return j;
    }
    const docs = async (j: { projectId: string }) => (await ledger(w, j.projectId)).body.documents as Doc[];
    /** Which channels each paper offers: [kind installment]: channels. */
    const offered = async (j: { projectId: string }) => Object.fromEntries((await docs(j)).map((d) => [`${d.kind} ${d.installment}`, Object.keys(d.send ?? {}).sort()]));
    const ALL = { "invoice deposit": [], "receipt deposit": ["text"], "invoice progress": ["text"], "credit_memo progress": ["text"] };

    it("an unsettled invoice, a receipt and a credit memo offer a send by text; a settled invoice offers none; email waits for its e-records consent", async () => {
      const j = await job();
      expect(await offered(j)).toEqual(ALL);
      const progress = (await docs(j)).find((d) => d.kind === "invoice" && d.installment === "progress")!;
      expect(progress.send).toEqual({ text: { recipients: [{ projectContactId: j.owner.projectContactId, contactPointId: j.owner.phonePointId, name: j.owner.name }] } });
      expect(keysOf(progress.send).filter((k) => MONEY_KEY.test(k))).toEqual([]);
      await erecordsConsent(w, j.owner, j.projectId, "email");
      expect(await offered(j)).toEqual({ "invoice deposit": [], "receipt deposit": ["email", "text"], "invoice progress": ["email", "text"], "credit_memo progress": ["email", "text"] });
      const mail = (await docs(j)).find((d) => d.kind === "receipt")!.send!.email!;
      expect(mail.recipients).toEqual([{ projectContactId: j.owner.projectContactId, contactPointId: j.owner.emailPointId, name: j.owner.name }]);
    }, 120_000);

    it("a consent withdrawn, a stop or a do-not-contact on the channel takes that control away, for each paper, and nothing else", async () => {
      const j = await job();
      await erecordsConsent(w, j.owner, j.projectId, "email");
      const both = { "invoice deposit": [], "receipt deposit": ["email", "text"], "invoice progress": ["email", "text"], "credit_memo progress": ["email", "text"] };
      const only = (ch: string) => ({ "invoice deposit": [], "receipt deposit": [ch], "invoice progress": [ch], "credit_memo progress": [ch] });
      expect(await offered(j)).toEqual(both);
      await w.pool.query("update contact_point set consent_text = false where id = $1", [j.owner.phonePointId]);
      expect(await offered(j)).toEqual(only("email"));
      await w.pool.query("update contact_point set consent_text = true where id = $1", [j.owner.phonePointId]);
      await w.pool.query("update contact_point set consent_email = false where id = $1", [j.owner.emailPointId]);
      expect(await offered(j)).toEqual(only("text"));
      await w.pool.query("update contact_point set consent_email = true where id = $1", [j.owner.emailPointId]);
      expect(await offered(j)).toEqual(both);
      await w.pool.query("update contact set stop_text_at = now(), stop_text_by = $2 where id = $1", [j.owner.contactId, w.ownerA.userId]);
      expect(await offered(j)).toEqual(only("email"));
      await w.pool.query("update contact set stop_text_at = null, stop_text_by = null, stop_email_at = now(), stop_email_by = $2 where id = $1", [j.owner.contactId, w.ownerA.userId]);
      expect(await offered(j)).toEqual(only("text"));
      await w.pool.query("update contact set stop_email_at = null, stop_email_by = null where id = $1", [j.owner.contactId]);
      expect(await offered(j)).toEqual(both);
      expect((await w.request(w.ownerA, "POST", `/api/projects/${j.projectId}/outcomes`, { kind: "opt_out", note: "Synthetic: asked not to be contacted" })).status).toBe(201);
      expect(await offered(j)).toEqual({ "invoice deposit": [], "receipt deposit": [], "invoice progress": [], "credit_memo progress": [] });
      expect(JSON.stringify((await ledger(w, j.projectId)).body)).not.toMatch(/"send"/);
    }, 120_000);

    it("a Spanish sale offers no send until the Spanish papers are built", async () => {
      const j = await job();
      expect(Object.values(await offered(j)).flat()).not.toEqual([]);
      await w.pool.query("update project set sales_language = 'es' where id = $1", [j.projectId]);
      expect(Object.values(await offered(j)).flat()).toEqual([]);
    }, 120_000);

    it("an invoice settled by a payment offers no send, and Sales, a Project manager, a General contractor and Crew read no payments page at all", async () => {
      const j = await job();
      expect((await pay(w, j.agreementId, settled("4000.00", "progress", day))).status).toBe(201);
      expect(await offered(j)).toMatchObject({ "invoice progress": [] });
      for (const m of [sales, pm, gc, w.crewA]) expect((await ledger(w, j.projectId, m)).status, m.email).toBe(403);
    }, 120_000);

    /** Queue a send of the job's unsettled progress invoice by `channel` to the owner's point, approved if it needs it. */
    async function queued(j: Awaited<ReturnType<typeof job>>, channel: "sms_carson_phone" | "email_carson_mailbox") {
      const progress = (await docs(j)).find((d) => d.kind === "invoice" && d.installment === "progress")!;
      const to = (channel === "sms_carson_phone" ? progress.send!.text! : progress.send!.email!).recipients[0]!;
      const made = await w.request(w.ownerA, "POST", "/api/deliveries", {
        idempotencyKey: key("dlv"), mode: "manual", purpose: "invoice", paymentDocumentId: progress.id, linkExpiresOn: await localDay(w, 7),
        recipients: [{ projectContactId: to.projectContactId, channel, contactPointId: to.contactPointId }],
      });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const d = made.body.deliveries[0];
      if (d.status === "draft") expect((await w.request(w.ownerA, "POST", `/api/deliveries/${d.id}/approve`, {})).status).toBe(200);
      return d.id as string;
    }

    it("a send records the hand-over with the paper's link and the number, and sends nothing: the sender's own app opens", async () => {
      const j = await job();
      const id = await queued(j, "sms_carson_phone");
      const h = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, {});
      expect(h.status, JSON.stringify(h.body)).toBe(200);
      expect(h.body.status).toBe("handed");
      expect(h.body.uri).toMatch(new RegExp(`^sms:${j.owner.phone}\\?body=`));
      expect(tokenOf(h.body)).toMatch(/\S+/);
      const row = (await w.pool.query("select status, link_id, sent_at, recipient_snapshot from delivery where id = $1", [id])).rows[0];
      expect(row).toMatchObject({ status: "handed", sent_at: null, recipient_snapshot: j.owner.phone });
      expect(row.link_id).toMatch(/\S+/);
      const link = (await w.pool.query("select purpose, files from signed_link where id = $1", [row.link_id])).rows[0];
      expect(link.purpose).toBe("documents");
      expect(link.files).toEqual([{ kind: "invoice", sha256: expect.any(String) }]);
      // The limit of this check: the app has no mailer or SMS client, so there is nothing to stub; a hand-over only opens the sender's
      // own app. "Nothing went out" is therefore the delivery staying handed and never reaching 'sent' by itself.
      expect((await w.pool.query("select count(*)::int as n from delivery where id = $1 and status = 'sent'", [id])).rows[0].n).toBe(0);
    }, 120_000);

    it("an email send builds a mailto: link with the address, the encoded subject and the message with the paper's link, records the hand-over, and sends nothing", async () => {
      const j = await job();
      await erecordsConsent(w, j.owner, j.projectId, "email");
      const id = await queued(j, "email_carson_mailbox");
      const h = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, {});
      expect(h.status, JSON.stringify(h.body)).toBe(200);
      expect(h.body.status).toBe("handed");
      const uri = new URL(h.body.uri as string);
      expect(uri.protocol).toBe("mailto:");
      expect(h.body.uri).toMatch(new RegExp(`^mailto:${j.owner.email.replace(/\./g, "\\.")}\\?subject=[^&]+&body=`));
      const subject = uri.searchParams.get("subject")!;
      const body = uri.searchParams.get("body")!;
      expect(subject).toMatch(/\S/);
      expect(body).toBe(h.body.message);
      const token = tokenOf(h.body);
      expect(body).toContain(`#t=${token}`);
      expect(uri.searchParams.get("bcc")).toBeNull();
      const row = (await w.pool.query("select status, link_id, sent_at, recipient_snapshot, message_text from delivery where id = $1", [id])).rows[0];
      expect(row).toMatchObject({ status: "handed", sent_at: null, recipient_snapshot: j.owner.email });
      expect(row.message_text).not.toContain(token);
      const link = (await w.pool.query("select purpose, files from signed_link where id = $1", [row.link_id])).rows[0];
      expect(link.purpose).toBe("documents");
      expect(link.files).toEqual([{ kind: "invoice", sha256: expect.any(String) }]);
      // The app has no mailer or SMS client to stub; a hand-over only opens the sender's own app. "Nothing went out" is the delivery
      // staying handed, never 'sent' by itself.
      expect((await w.pool.query("select count(*)::int as n from delivery where id = $1 and status = 'sent'", [id])).rows[0].n).toBe(0);
    }, 120_000);

    it("an address that could add a recipient or header offers no email control, and a hand-over to one is refused before any link exists", async () => {
      const j = await job();
      await erecordsConsent(w, j.owner, j.projectId, "email");
      const hostile = "a@b.com?bcc=x@y.example";
      // The address is changed on the contact point before the send is queued (a queued delivery's recipient never changes).
      await w.pool.query("update contact_point set normalized = $2 where id = $1", [j.owner.emailPointId, hostile]);
      expect(Object.keys((await docs(j)).find((d) => d.kind === "invoice" && d.installment === "progress")!.send ?? {})).toEqual(["text"]);
      const progress = (await docs(j)).find((d) => d.kind === "invoice" && d.installment === "progress")!;
      const made = await w.request(w.ownerA, "POST", "/api/deliveries", {
        idempotencyKey: key("dlv"), mode: "manual", purpose: "invoice", paymentDocumentId: progress.id, linkExpiresOn: await localDay(w, 7),
        recipients: [{ projectContactId: j.owner.projectContactId, channel: "email_carson_mailbox", contactPointId: j.owner.emailPointId }],
      });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const id = made.body.deliveries[0].id as string;
      if (made.body.deliveries[0].status === "draft") expect((await w.request(w.ownerA, "POST", `/api/deliveries/${id}/approve`, {})).status).toBe(200);
      const linkCount = async () => (await w.pool.query("select count(*)::int as n from signed_link where project_id = $1", [j.projectId])).rows[0].n as number;
      const linksBefore = await linkCount();
      const h = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, {});
      expect(h.status, JSON.stringify(h.body)).toBe(409);
      expect(JSON.stringify(h.body)).toContain("unsafe_recipient");
      const row = (await w.pool.query("select status, link_id from delivery where id = $1", [id])).rows[0];
      expect(row).toMatchObject({ status: "queued", link_id: null });
      expect(await linkCount()).toBe(linksBefore);
    }, 120_000);
  });

  describe("role lines on the payments read (plan A34, sixth round; also covered in a15-job-scope and t14-permissions)", () => {
    const hasMoneyKey = (b: unknown) => keysOf(b).filter((k) => /paid|received|collected|receipt|invoice|outstanding|receivable|ledger|summary|documents/i.test(k));
    let r: Awaited<ReturnType<typeof executedAt>>;
    let sales2: Member;
    let admin2: Member;

    beforeAll(async () => {
      sales2 = await w.addMember(w.companyA, "estimator", "sales2-a34a@company-a.test");
      admin2 = await w.addMember(w.companyA, "owner_admin", "admin2-a34a@company-a.test");
      r = await executedAt(w, "10000.00");
      await w.pool.query("update project set sold_by = $2 where id = $1", [r.projectId, sales.userId]);
      expect((await postSchedule(w, r.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    }, 120_000);

    const balance = (m: Member, projectId = r.projectId) => w.request(m, "GET", `/api/projects/${projectId}/balance`);

    it("a non-owner gets the balance word and no ledger, receipt, invoice or outstanding amount; the ledger read is refused", async () => {
      for (const m of [sales, sales2, pm, gc]) {
        const b = await balance(m);
        expect(b.status, m.email).toBe(200);
        expect(typeof b.body.balance.word, m.email).toBe("string");
        expect(hasMoneyKey(b.body), m.email).toEqual([]);
        expect((await ledger(w, r.projectId, m)).status, m.email).toBe(403);
      }
      // Crew cannot read the balance at all.
      expect((await balance(w.crewA)).status).toBe(403);
      expect((await ledger(w, r.projectId, w.crewA)).status).toBe(403);
    });

    it("Sales get the schedule's amounts and the contract amount on a job they sold, and neither on another's job", async () => {
      const own = await balance(sales);
      expect(own.body.schedule.installments.map((i: { kind: string; amount: string }) => [i.kind, i.amount])).toEqual([["deposit", "3000.00"], ["progress", "4000.00"], ["final", "3000.00"]]);
      expect((await balance(sales2)).body).toEqual({ balance: { word: own.body.balance.word } });
      const mine = JSON.stringify((await w.request(sales, "GET", `/api/projects/${r.projectId}/quote`)).body);
      expect(mine).toMatch(/total/i);
      const other = await w.request(sales2, "GET", `/api/projects/${r.projectId}/quote`);
      expect(other.status).toBe(200);
      expect(JSON.stringify(other.body)).not.toMatch(/10000|1000000|total|"price|deposit|installment/i);
    });

    it("the Project manager gets the schedule's amounts on every job; the General contractor gets no amount at all", async () => {
      for (const id of [r.projectId, e.projectId]) {
        const p = await balance(pm, id);
        expect(p.body.schedule.installments, id).toHaveLength(3);
        expect(hasMoneyKey(p.body), id).toEqual([]);
      }
      const g = await balance(gc);
      expect(g.status).toBe(200);
      expect(g.body).toEqual({ balance: { word: "Not paid" } });
      expect(JSON.stringify(g.body)).not.toMatch(/\d/);
    });

    it("only the Owner or an Admin creates an invoice or records a payment; Sales, a Project manager, a General contractor and Crew are refused and nothing is written", async () => {
      const rows = async () => (await w.pool.query("select (select count(*) from payment_document) as d, (select count(*) from payment_event) as p")).rows[0];
      const before = await rows();
      for (const m of [sales, pm, gc, w.crewA]) {
        expect((await invoice(w, r.agreementId, "deposit", m)).status, `invoice ${m.email}`).toBe(403);
        expect((await pay(w, r.agreementId, settled("3000.00", "deposit", day), m)).status, `pay ${m.email}`).toBe(403);
      }
      expect(await rows()).toEqual(before);
      expect((await invoice(w, r.agreementId, "deposit", admin2)).status).toBe(201);
      expect((await pay(w, r.agreementId, settled("3000.00", "deposit", day), admin2)).status).toBe(201);
    });
  });

  describe("the commission answer and its lock", () => {
    // The installment, lead type and rate, the amount and the state, and the ids and flags the view needs (Carson, 2026-11-17, rows W51 to W55).
    const ALLOWED = new Set(["id", "projectId", "kind", "installment", "leadType", "rate", "amount", "known", "dollars", "reason", "text", "state", "nettedAgainst", "payable"]);

    it("the seller's answer holds only the allowed keys; an unknown amount reads the costs sentence and approving it warns", async () => {
      const own = await w.request(sales, "GET", `/api/projects/${e.projectId}/commission`);
      expect(own.status, JSON.stringify(own.body)).toBe(200);
      const lines = own.body.commission.lines as Array<Record<string, any>>;
      expect(lines.length).toBeGreaterThan(0);
      const stray = [...new Set(keysOf(lines))].filter((k) => !ALLOWED.has(k));
      expect(stray).toEqual([]);
      expect(Object.keys(own.body.commission).sort()).toEqual(["carry", "leadType", "lines"]);
      expect(JSON.stringify(lines)).not.toMatch(/profit|working|received|cleared|cost\b|margin/i);
      // No cost entered on this job: the amount is unknown, in the words, and cannot be approved.
      expect(lines[0]!.amount).toMatchObject({ known: false, text: "unknown: this job's costs are not complete" });
      const refused = await w.request(w.ownerA, "POST", `/api/commission-lines/${lines[0]!.id}/approve`);
      // Gates 2 (Carson, 2026-12-16): approving an unknown amount warns; nothing is approved until it is acknowledged (gates2-payments.test.ts).
      expect([refused.status, refused.body.error, refused.body.warnings[0].key]).toEqual([409, "acknowledge_required", "commission.approve_unknown_amount"]);
      for (const m of [sales, pm, gc]) expect((await w.request(m, "POST", `/api/commission-lines/${lines[0]!.id}/approve`)).status, m.email).toBe(403);
    });

    it("a job with its costs complete gives a known amount, and the answer holds only the allowed keys", async () => {
      const k = await executedAt(w, "10000.00");
      await w.pool.query("update project set sold_by = $2 where id = $1", [k.projectId, sales.userId]);
      expect((await postSchedule(w, k.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
      const permit = await w.request(w.ownerA, "POST", `/api/projects/${k.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" });
      expect(permit.status, JSON.stringify(permit.body)).toBe(201);
      const labor = await w.request(w.ownerA, "POST", `/api/projects/${k.projectId}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "labor", state: "estimated", amount: "6000.00" });
      expect(labor.status, JSON.stringify(labor.body)).toBe(201);
      expect((await pay(w, k.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
      const own = await w.request(sales, "GET", `/api/projects/${k.projectId}/commission`);
      expect(own.status, JSON.stringify(own.body)).toBe(200);
      const lines = own.body.commission.lines as Array<Record<string, any>>;
      expect(lines.length).toBeGreaterThan(0);
      // $3,000.00 x ($4,000.00 / $10,000.00) x 12% = $144.00
      expect(lines[0]!.amount).toEqual({ known: true, dollars: "144.00" });
      expect([...new Set(keysOf(lines))].filter((x) => !ALLOWED.has(x))).toEqual([]);
      expect(Object.keys(own.body.commission).sort()).toEqual(["carry", "leadType", "lines"]);
      expect(JSON.stringify(lines)).not.toMatch(/profit|working|received|cleared|cost\b|margin/i);
    });

    it("the Project manager and the General contractor are refused whatever the permission store holds", async () => {
      for (const m of [pm, gc]) {
        for (const level of ["read", "full"]) {
          // The API refuses to store the grant, with the lock's own status and error.
          const stored = await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: m.membershipId, area: "commission", level });
          expect([stored.status, stored.body.error], `${m.email} store ${level}: ${JSON.stringify(stored.body)}`).toEqual([403, "locked"]);
          // A row written past the guard (the database owner's own session) opens nothing: the lock answers first.
          await w.pool.query("insert into member_permission (company_id, membership_id, area, level, created_by) values ($1, $2, 'commission', $3, $4)", [w.companyA, m.membershipId, level, w.ownerA.userId]);
          for (const path of [`/api/projects/${e.projectId}/commission`, "/api/commission"]) {
            expect((await w.request(m, "GET", path)).status, `${m.email} ${level} ${path}`).toBe(403);
          }
        }
      }
    });
  });
});
