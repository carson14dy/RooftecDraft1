import { dollars, type PaymentSettings } from "@rooftec/domain";
import { expect } from "vitest";

import type { PaymentSeams } from "../../server/payment-inbound";
import { erecordsConsent, execute, localDay, oralNotice, prepareAgreement, recordSignature, seedContact, sendAgreementSms, setS49, type SeededContact } from "./agreement-helpers";
import { buildRoof, createWorld, type Member, type RoofSpec, type World } from "./helpers";
import { ODD_PRICES, addPrices, approved, key, oneSection, prepared, syntheticFull } from "./quote-helpers";

// T14 API test helpers (payments over HTTP): the world, an executed agreement at a typed total, and the payment calls.
// Every value is synthetic.

/** A world with the synthetic engine settings, a price book and the S49 block; the payment seams are the caller's. */
export async function paymentApiWorld(tag: string, opts: { paymentSettings?: PaymentSettings; paymentSeams?: PaymentSeams } = {}): Promise<World> {
  const w = await createWorld({ engineSettings: syntheticFull(tag), ...opts });
  await addPrices(w, w.ownerA, ODD_PRICES);
  await setS49(w);
  return w;
}

let seq = 0;
export interface ExecutedAt {
  agreementId: string;
  projectId: string;
  versionId: string;
  owner: SeededContact;
  revision: number;
  totalCents: bigint;
}

/** A Project with a typed final price (dollars, "10000.00"), taken through approval, signing and execution. */
export async function executedAt(w: World, total: string, spec: RoofSpec = oneSection("2200", "6.00")): Promise<ExecutedAt> {
  seq += 1;
  const built = await buildRoof(w, w.ownerA, `${seq} Synthetic Payments Way`, spec, w.ownerA);
  const owner = await seedContact(w, w.companyA, built.projectId, `Pat Payer ${seq}`, "owner");
  const v = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total } });
  await approved(w, w.ownerA, v.version.id);
  const agreement = await prepareAgreement(w, v.version.id, [{ projectContactId: owner.projectContactId }]);
  await erecordsConsent(w, owner, built.projectId, "sms");
  await sendAgreementSms(w, { versionId: v.version.id, agreementId: agreement.id, contact: owner, linkExpiresOn: await localDay(w, 7) });
  const sig = await recordSignature(w, agreement, owner);
  expect(sig.status, JSON.stringify(sig.body)).toBe(201);
  const noticed = await oralNotice(w, agreement.id, sig.body.agreement.revision);
  const ran = await execute(w, noticed, owner);
  expect(ran.status, JSON.stringify(ran.body)).toBe(200);
  const { rows } = await w.pool.query<{ total_cents: string }>("select total_cents::text from estimate_version where id = $1", [v.version.id]);
  const totalCents = BigInt(rows[0]!.total_cents);
  expect(totalCents).toBe(dollars(total));
  return { agreementId: agreement.id, projectId: built.projectId, versionId: v.version.id, owner, revision: ran.body.agreement.revision, totalCents };
}

/** POST a schedule: dollar text per installment, with the usual due-upon words (any field overridable). */
export function postSchedule(
  w: World,
  agreementId: string,
  a: { deposit: string; progress: string; final: string },
  m: Member = w.ownerA,
  over: Record<string, unknown> = {},
) {
  return w.request(m, "POST", `/api/agreements/${agreementId}/payment-schedules`, {
    idempotencyKey: key("sched"),
    ...a,
    dueUpon: { deposit: "At signing", progress: "At material delivery", final: "At completion" },
    ...over,
  });
}

/** POST a manual payment with a fresh idempotency key unless the body names one. */
export function pay(w: World, agreementId: string, body: Record<string, unknown>, m: Member = w.ownerA) {
  return w.request(m, "POST", `/api/agreements/${agreementId}/payments`, { idempotencyKey: key("pay"), ...body });
}

/** A settled manual payment body. */
export function settled(amount: string, installment: string, day: string, over: Record<string, unknown> = {}) {
  return { kind: "settled", amount, installment, payerType: "homeowner", occurredOn: day, tender: "Check 1042", ...over };
}

/** GET the Payments screen's data. */
export function ledger(w: World, projectId: string, m: Member | null = w.ownerA) {
  return w.request(m, "GET", `/api/projects/${projectId}/payments`);
}

/** POST an invoice for one installment. */
export function invoice(w: World, agreementId: string, installment: string, m: Member = w.ownerA, k: string = key("inv")) {
  return w.request(m, "POST", `/api/agreements/${agreementId}/invoices`, { idempotencyKey: k, installment });
}

/** The company's local day, from SQL. */
export const today = (w: World) => localDay(w);

/** Row counts for one agreement, from the owner pool. */
export async function counts(w: World, agreementId: string) {
  const one = async (sql: string) => Number((await w.pool.query<{ n: string }>(sql, [agreementId])).rows[0]!.n);
  return {
    inbound: await one("select count(*) as n from inbound_event where agreement_id = $1"),
    payments: await one("select count(*) as n from payment_event where agreement_id = $1"),
    receipts: await one("select count(*) as n from payment_document where agreement_id = $1 and kind = 'receipt'"),
    invoices: await one("select count(*) as n from payment_document where agreement_id = $1 and kind = 'invoice'"),
    creditMemos: await one("select count(*) as n from payment_document where agreement_id = $1 and kind = 'credit_memo'"),
    moneyDeliveries: await one("select count(*) as n from delivery where agreement_id = $1 and purpose = 'receipt'"),
  };
}
