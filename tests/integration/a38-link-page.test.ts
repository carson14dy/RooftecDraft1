import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, erecordsConsent, localDay, prepareAgreement, publicLink, sendAgreementSms, setS49, tokenOf } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { executedAt, invoice, paymentApiWorld, postSchedule, type ExecutedAt } from "./payment-api-helpers";
import { ODD_PRICES, addPrices, key, syntheticFull } from "./quote-helpers";

/** Run `body` while everything written to stdout, stderr and the console is captured; returns what it returned and what was written. */
async function captured<T>(body: () => Promise<T>): Promise<{ value: T; seen: string }> {
  const seen: string[] = [];
  const out = process.stdout.write.bind(process.stdout);
  const err = process.stderr.write.bind(process.stderr);
  const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
  const originals = methods.map((m) => console[m]);
  const note = (chunk: unknown) => seen.push(typeof chunk === "string" ? chunk : Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk));
  process.stdout.write = ((chunk: unknown, ...rest: unknown[]) => (note(chunk), (out as (...a: unknown[]) => boolean)(chunk, ...rest))) as typeof process.stdout.write;
  process.stderr.write = ((chunk: unknown, ...rest: unknown[]) => (note(chunk), (err as (...a: unknown[]) => boolean)(chunk, ...rest))) as typeof process.stderr.write;
  methods.forEach((m, i) => {
    console[m] = (...args: unknown[]) => {
      seen.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
      (originals[i] as (...a: unknown[]) => void)(...args);
    };
  });
  try {
    return { value: await body(), seen: seen.join("\n") };
  } finally {
    process.stdout.write = out as typeof process.stdout.write;
    process.stderr.write = err as typeof process.stderr.write;
    methods.forEach((m, i) => {
      console[m] = originals[i] as never;
    });
  }
}

// A38 T1: what the customer link page reads from the public answer. An invoice link says the amount due now of its own stored invoice and
// whom it is payable to, and nothing on any other kind; and the raw token is in nothing the server writes to its output. Every value is synthetic.

describe.skipIf(!hasDatabase)("A38 T1: the invoice key on the public link answer, and a quiet server", () => {
  let w: World;

  beforeAll(async () => {
    w = await paymentApiWorld("a38p");
  }, 180_000);
  afterAll(async () => w?.close());

  const sms = (e: ExecutedAt) => [{ projectContactId: e.owner.projectContactId, channel: "sms_carson_phone", contactPointId: e.owner.phonePointId }];
  async function invoiceLink(e: ExecutedAt, doc: { id: string }) {
    const made = await w.request(w.ownerA, "POST", "/api/deliveries", {
      idempotencyKey: key("dlv"),
      mode: "manual",
      purpose: "invoice",
      paymentDocumentId: doc.id,
      recipients: sms(e),
      linkExpiresOn: await localDay(w, 7),
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const d = made.body.deliveries[0];
    if (d.status === "draft") expect((await w.request(w.ownerA, "POST", `/api/deliveries/${d.id}/approve`, {})).status).toBe(200);
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${d.id}/handoff`, {});
    expect(h.status, JSON.stringify(h.body)).toBe(200);
    return tokenOf(h.body);
  }
  /** An executed job (10000.00) with a schedule of distinctive amounts and a first invoice for its deposit. */
  async function job() {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, { deposit: "3137.42", progress: "2862.58", final: "4000.00" })).status).toBe(201);
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    return { e, inv: inv.body.document as { id: string; sha256: string } };
  }

  it("the figure is the stored row's due_now_cents as text, and the payee is the company name", async () => {
    const { e, inv } = await job();
    const token = await invoiceLink(e, inv);
    const stored = (await w.pool.query<{ due: string; name: string }>("select d.due_now_cents::text as due, c.name from payment_document d join company c on c.id = d.company_id where d.id = $1", [inv.id])).rows[0]!;
    expect(stored.due).toBe("313742");
    const page = await publicLink(w, token, "GET");
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(page.body.invoice).toEqual({ dueNowCents: "313742", payee: stored.name });
    expect(typeof page.body.invoice.dueNowCents).toBe("string");
  });

  it("a second, later invoice on the same job leaves the first link's figure as it was", async () => {
    const { e, inv } = await job();
    const token = await invoiceLink(e, inv);
    const before = (await publicLink(w, token, "GET")).body.invoice;
    const second = await invoice(w, e.agreementId, "progress");
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect((await w.pool.query("select due_now_cents::text as d from payment_document where id = $1", [second.body.document.id])).rows[0].d).toBe("600000"); // cumulative: a different figure from the first link's
    const after = await publicLink(w, token, "GET");
    expect(after.status, JSON.stringify(after.body)).toBe(200);
    expect(after.body.invoice).toEqual(before);
    expect(after.body.invoice.dueNowCents).toBe("313742");
  });

  // The database makes an invoice's due_now_cents not null (check payment_document_shape), so a null cannot be stored for the row a link
  // carries; the route's null is the answer for a row it cannot find, and it is never "0".
  it("an invoice's amount is never answered as zero when no row is found", async () => {
    const { e, inv } = await job();
    const token = await invoiceLink(e, inv);
    const page = await publicLink(w, token, "GET");
    expect(page.body.invoice.dueNowCents).not.toBe("0");
    expect(page.body.invoice.dueNowCents).not.toBeNull();
  });

  it("the raw link token is in nothing the server writes to its output", async () => {
    const { e, inv } = await job();
    const token = await invoiceLink(e, inv);
    const { value: statuses, seen } = await captured(async () => {
      const page = await publicLink(w, token, "GET");
      const file = await publicLink(w, token, "GET", `/files/${inv.sha256}`);
      const consent = await publicLink(w, token, "POST", "/consent", {});
      const sign = await publicLink(w, token, "POST", "/sign", { typedName: "Pat", shownDocumentSha256: inv.sha256, idempotencyKey: key("s") });
      return [page.status, file.status, consent.status, sign.status];
    });
    expect(statuses).toEqual([200, 200, 403, 403]);
    expect(seen).not.toContain(token);
  });
});

describe.skipIf(!hasDatabase)("A38 T1: a quiet server on a successful consent and sign", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a38q") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  }, 180_000);
  afterAll(async () => w?.close());

  it("the raw link token is in nothing the server writes while a consent (201, then 200) and a typed-name sign (201, then 200) succeed on an agreement link", async () => {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const sent = await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact: p.owner, linkExpiresOn: await localDay(w, 7) });
    const { token } = sent;
    expect(token.length).toBeGreaterThanOrEqual(20);
    const sign = () => publicLink(w, token, "POST", "/sign", { typedName: "Pat Example", shownDocumentSha256: agreement.hashes.contract, idempotencyKey: key("sign") });
    const { value: statuses, seen } = await captured(async () => {
      const page = await publicLink(w, token, "GET");
      const first = await publicLink(w, token, "POST", "/consent", {});
      const again = await publicLink(w, token, "POST", "/consent", {});
      const s1 = await sign();
      const s2 = await sign();
      const file = await publicLink(w, token, "GET", `/files/${agreement.hashes.contract}`);
      return [page.status, first.status, again.status, s1.status, s2.status, file.status];
    });
    expect(statuses).toEqual([200, 201, 200, 201, 200, 200]);
    expect(seen).not.toContain(token);
  });
});
