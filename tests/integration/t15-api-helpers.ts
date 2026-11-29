import { randomBytes } from "node:crypto";

import { dollars } from "@rooftec/domain";
import { expect } from "vitest";

import { erecordsConsent, execute, localDay, oralNotice, prepareAgreement, recordSignature, seedContact, sendAgreementSms, sha256 } from "./agreement-helpers";
import type { Member, World } from "./helpers";
import { executedAt, type ExecutedAt, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { approve, approved, key, prepare, prepared, type Pricing } from "./quote-helpers";

// T15 API test helpers (change orders over HTTP). Later T15 test files import these names read-only. Every value is
// synthetic. prepareChange, approveChange, uploadChangeReturn and acceptChangeApi return the raw response ({ status,
// body }); preparedChange and approvedChange expect success and return the body.

/** The payments world (synthetic settings, a price book, the S49 block); the argument is a tag. */
export const changeWorld = (tag: string): Promise<World> => paymentApiWorld(tag);

/** FX10's first half through the routes: a $10,000.00 executed agreement, schedule 3,000 / 4,000 / 3,000, deposit and progress paid, $500.00 refunded on progress. */
export async function fx10World(w: World): Promise<{ project: ExecutedAt }> {
  const project = await executedAt(w, "10000.00");
  const sched = await postSchedule(w, project.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" });
  expect(sched.status, JSON.stringify(sched.body)).toBe(201);
  const day = await today(w);
  expect((await pay(w, project.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
  const progress = await pay(w, project.agreementId, settled("4000.00", "progress", day));
  expect(progress.status, JSON.stringify(progress.body)).toBe(201);
  const refund = await pay(w, project.agreementId, { kind: "refund", amount: "500.00", relatesTo: progress.body.payment.id, payerType: "homeowner", occurredOn: day });
  expect(refund.status, JSON.stringify(refund.body)).toBe(201);
  return { project };
}

export interface ChangeSpec {
  /** Default: final-entered at `total`. */
  pricing?: Pricing;
  /** Dollars text for the default final-entered pricing; default "11200.00". */
  total?: string;
  kind?: "scope" | "price" | "hidden_condition" | "credit";
  reason?: string;
  midInstall?: boolean;
  /** Dollars text; may be negative ("-300.00"). */
  lines?: { text: string; amount: string }[];
  optionId?: string;
  expectedHeadVersionId?: string | null;
  idempotencyKey?: string;
}

/** POST /quote-versions with a changeOrder block; the head is read first (unless given). Returns the raw response. */
export function prepareChange(w: World, m: Member, projectId: string, spec: ChangeSpec = {}) {
  const { total, kind, reason, midInstall, lines, pricing, ...rest } = spec;
  return prepare(w, m, projectId, {
    pricing: pricing ?? { mode: "final-entered", total: total ?? "11200.00" },
    changeOrder: {
      kind: kind ?? "price",
      reason: reason ?? "Synthetic: the customer asked for added work after signing.",
      midInstall: midInstall ?? false,
      ...(lines === undefined ? {} : { lines }),
    },
    ...rest,
  });
}

/** prepareChange expecting 201; returns the body. */
export async function preparedChange(w: World, m: Member, projectId: string, spec: ChangeSpec = {}) {
  const r = await prepareChange(w, m, projectId, spec);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
}

/** POST /approve (revision and snapshot hash read from GET) as Owner/Admin; the raw response. */
export const approveChange = (w: World, versionId: string, over: Record<string, unknown> = {}) => approve(w, w.ownerA, versionId, over);

/** approveChange expecting 200; returns the body. */
export async function approvedChange(w: World, versionId: string) {
  const r = await approveChange(w, versionId);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

/** A synthetic signed change order (a PDF by its magic bytes). */
export const signedChange = (): Buffer => Buffer.from(`%PDF-1.4\n% synthetic signed change order ${randomBytes(6).toString("hex")}\n`, "latin1");

/** POST the returned signed change order's bytes; the raw response ({ file }). */
export function uploadChangeReturn(w: World, versionId: string, bytes: Buffer = signedChange(), headers: Record<string, string> = {}, m: Member = w.ownerA) {
  return w.send(m, "POST", `/api/quote-versions/${versionId}/change-return-files`, bytes, {
    "content-type": "application/pdf",
    "x-rooftec-sha256": sha256(bytes),
    "x-rooftec-idempotency-key": key("chgfile"),
    "x-rooftec-method": "pdf_returned",
    ...headers,
  });
}

/** uploadChangeReturn expecting 201; returns the file's id. */
export async function uploadedChangeReturn(w: World, versionId: string, bytes?: Buffer): Promise<string> {
  const r = await uploadChangeReturn(w, versionId, bytes);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.file.id as string;
}

/** POST /accept for a change version (revision read from GET, any field overridable); the raw response. */
export async function acceptChangeApi(w: World, versionId: string, fileId: string | null, over: Record<string, unknown> = {}, m: Member = w.ownerA) {
  const { rows } = await w.pool.query<{ revision: number }>("select revision from estimate_version where id = $1", [versionId]);
  return w.request(m, "POST", `/api/quote-versions/${versionId}/accept`, {
    revision: rows[0]!.revision,
    idempotencyKey: key("chgaccept"),
    ...(fileId === null ? {} : { returnFileId: fileId }),
    note: "Synthetic: the customer signed the printed change order at the kitchen table.",
    ...over,
  });
}

let seq = 0;

/**
 * An executed agreement on a Project whose roof is already measured (the T14 executedAt, with the pricing and the roof the
 * caller chose): v1 prepared and approved at `pricing`, the agreement prepared, sent, signed, noticed and executed.
 */
export async function executedFor(w: World, projectId: string, pricing: Pricing): Promise<ExecutedAt> {
  seq += 1;
  const owner = await seedContact(w, w.companyA, projectId, `Pat Changer ${seq}`, "owner");
  const v = await prepared(w, w.ownerA, projectId, { pricing });
  await approved(w, w.ownerA, v.version.id);
  const agreement = await prepareAgreement(w, v.version.id, [{ projectContactId: owner.projectContactId }]);
  await erecordsConsent(w, owner, projectId, "sms");
  await sendAgreementSms(w, { versionId: v.version.id, agreementId: agreement.id, contact: owner, linkExpiresOn: await localDay(w, 7) });
  const sig = await recordSignature(w, agreement, owner);
  expect(sig.status, JSON.stringify(sig.body)).toBe(201);
  const noticed = await oralNotice(w, agreement.id, sig.body.agreement.revision);
  const ran = await execute(w, noticed, owner);
  expect(ran.status, JSON.stringify(ran.body)).toBe(200);
  const { rows } = await w.pool.query<{ total_cents: string }>("select total_cents::text from estimate_version where id = $1", [v.version.id]);
  const totalCents = BigInt(rows[0]!.total_cents);
  if (pricing.mode === "final-entered") expect(totalCents).toBe(dollars(pricing.total));
  return { agreementId: agreement.id, projectId, versionId: v.version.id, owner, revision: ran.body.agreement.revision, totalCents };
}
