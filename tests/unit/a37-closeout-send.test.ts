import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { closeoutBag, NO_ACTIONS, NO_UI } from "../../app/pages/project/closeout/bag";
import { type CloseoutBody, LOADING, type PageData, type SendRead, sendReadOf } from "../../app/pages/project/closeout/data";
import { useCloseoutSend } from "../../app/pages/project/closeout/SendPanels";
import { awaitingOutcome, sendOffers, sendOn, sentLine } from "../../app/pages/project/closeout/send";
import type { DeliveryView } from "../../app/pages/project/payments/data";
import { handedTo, runSend, sendBody } from "../../app/pages/project/payments/save";

// The Closeout tab's "Send by email" and "Send by text" on a stored completion certificate or warranty. Synthetic data only.
const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const CERT = "00000000-0000-0000-0000-000000000001";
const WARR = "00000000-0000-0000-0000-000000000002";
const PC = "00000000-0000-0000-0000-000000000060";
const PT = "00000000-0000-0000-0000-000000000061";
const PE = "00000000-0000-0000-0000-000000000062";
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const LEVELS: Record<string, string> = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };
const DOC = (id: string, kind: "completion_certificate" | "warranty") => ({ id, kind, contractVersionId: "v1", sha256: "ab", createdAt: "2026-12-10T18:00:00.000Z" });
const closeout = (documents: CloseoutBody["documents"]): CloseoutBody =>
  ({ flags: { physical: true, paperwork: false, paid: { known: true, value: false } }, callback: false, records: { physical: null, paperwork: null, closed: null }, stages: { present: [], missing: [] }, punch: [], checks: [], documents,
    laborWarranty: { years: 5, display: "5 years" }, permit: null, warranty: null, callbacks: [], closeAllowed: { ok: true }, commission: null, money: null, note: "" }) as never;
const READ: SendRead = {
  agreementId: AG,
  executed: true,
  contacts: [{ projectContactId: PC, name: "Send Example", points: [{ id: PT, kind: "phone", consent: true }, { id: PE, kind: "email", consent: true }], eRecords: { sms: true, email: true } }],
};
const delivery = (over: Partial<DeliveryView>): DeliveryView =>
  ({ id: "d1", purpose: "completion_certificate", channel: "email_carson_mailbox", channelText: "email from the Owner's mailbox", projectContactId: PC, contactName: "Send Example", paymentDocumentId: null, closeoutDocumentId: CERT, status: "handed", suppressedReason: null,
    created: null, approved: null, handed: { userId: "u", name: "Owner", at: "2026-12-10T19:00:00.000Z" }, sentAt: null, revision: 2, link: null, ...over }) as never;
const bag = (role: string, extra: Partial<PageData>, docs = [DOC(CERT, "completion_certificate"), DOC(WARR, "warranty")], act = NO_ACTIONS) =>
  closeoutBag({ jobId: JOB, role: role as never, data: { ...LOADING, head, overview: "denied", closeout: closeout(docs), levels: LEVELS, contact: "skipped", ...extra } as PageData, now: null, online: true, ui: NO_UI, act }) as Record<string, unknown>;
type Row = { canSend: boolean; sent: string; email: () => void; text: () => void; sendMail: string };

describe("who is offered", () => {
  it("takes a contact with the customer's consent and the e-records consent on file for the channel, and nothing without an executed agreement", () => {
    expect(sendOffers(READ, "email")).toEqual([{ projectContactId: PC, contactPointId: PE, name: "Send Example" }]);
    expect(sendOffers(READ, "text")).toEqual([{ projectContactId: PC, contactPointId: PT, name: "Send Example" }]);
    expect(sendOffers({ ...READ, executed: false }, "email")).toEqual([]);
    expect(sendOffers({ ...READ, contacts: [{ ...READ.contacts[0]!, eRecords: { sms: true, email: false } }] }, "email")).toEqual([]);
    expect(sendOffers({ ...READ, contacts: [{ ...READ.contacts[0]!, points: [{ id: PE, kind: "email", consent: false }] }] }, "email")).toEqual([]);
    expect(sendOn(null)).toBe(false);
    expect(sendOn("skipped")).toBe(false);
    expect(sendOn(READ)).toBe(true);
  });
  it("reads the agreement page: its id and state, and each contact's points and consents", () => {
    const r = sendReadOf({ agreement: { id: AG, state: "executed" }, contacts: [{ projectContactId: PC, name: "A", points: [{ id: PT, kind: "phone", consent: true }], eRecords: { sms: "Dec 1", email: null } }] });
    expect(r).toEqual({ agreementId: AG, executed: true, contacts: [{ projectContactId: PC, name: "A", points: [{ id: PT, kind: "phone", consent: true }], eRecords: { sms: true, email: false } }] });
    expect(sendReadOf({ agreement: null })).toBeNull();
    expect(sendReadOf({ agreement: { id: AG, state: "prepared" } })?.executed).toBe(false);
  });
});

describe("the document rows", () => {
  it("draw the send buttons for the Owner or an Admin only, on a stored paper of an executed agreement with someone to offer", () => {
    const rows = (b: Record<string, unknown>) => b.pgDocs as Row[];
    const on = rows(bag("owner_admin", { send: READ, deliveries: [] }));
    expect(on.map((r) => r.canSend)).toEqual([true, true]);
    expect(on[1]!.sendMail).toBe("Send the warranty by email");
    for (const role of ["general_contractor", "project_manager", "estimator"]) expect(rows(bag(role, { send: "skipped", deliveries: "skipped" })).every((r) => !r.canSend), role).toBe(true);
    expect(rows(bag("owner_admin", { send: { ...READ, executed: false }, deliveries: [] })).every((r) => !r.canSend)).toBe(true);
    expect(rows(bag("owner_admin", { send: null, deliveries: null })).every((r) => !r.canSend)).toBe(true);
    expect(rows(bag("owner_admin", {})).every((r) => !r.canSend)).toBe(true);
    // Nothing stored yet: nothing to send.
    expect(rows(bag("owner_admin", { send: READ, deliveries: [] }, [DOC(CERT, "completion_certificate")])).map((r) => r.canSend)).toEqual([true, false]);
  });
  it("are off while the Owner is viewing as another person", () => {
    const b = closeoutBag({ jobId: JOB, role: "owner_admin", viewing: true, data: { ...LOADING, head, overview: "denied", closeout: closeout([DOC(CERT, "completion_certificate")]), levels: LEVELS, contact: "skipped", send: READ, deliveries: [delivery({})] } as PageData, now: null, online: true, ui: NO_UI, act: NO_ACTIONS }) as Record<string, unknown>;
    expect((b.pgDocs as Row[]).map((r) => [r.canSend, r.sent])).toEqual([[false, ""], [false, ""]]);
  });
  it("a press asks the page to send that paper by that channel", () => {
    const send = vi.fn();
    const rows = bag("owner_admin", { send: READ, deliveries: [] }, undefined, { ...NO_ACTIONS, send }).pgDocs as Row[];
    rows[0]!.email();
    rows[1]!.text();
    expect(send.mock.calls).toEqual([["certificate", "email"], ["warranty", "text"]]);
  });
  it("show the latest hand-over of the paper as the sent line", () => {
    const rows = (d: DeliveryView[]) => bag("owner_admin", { send: READ, deliveries: d }).pgDocs as Row[];
    expect(rows([])[0]!.sent).toBe("");
    expect(rows([delivery({})])[0]!.sent).toMatch(/^Handed to Send Example by email from the Owner's mailbox on .*Awaiting your confirmation$/);
    expect(rows([delivery({ status: "sent", sentAt: "2026-12-11T15:00:00.000Z" })])[0]!.sent).toMatch(/^Sent to Send Example by email/);
    expect(rows([delivery({ closeoutDocumentId: WARR })])[0]!.sent).toBe("");
    expect(sentLine([delivery({ status: "failed", failedReason: "bounced" })], CERT, () => "x")).toBe("Failed to send to Send Example: bounced");
    expect(sentLine([delivery({ status: "suppressed", suppressedReason: "opted_out" })], CERT, () => "x")).toMatch(/^Not handed to Send Example: /);
    expect(sentLine(null, CERT, () => "x")).toBe("");
  });
});

describe("the hand-overs", () => {
  it("wait for the Owner's word only while handed and by phone or mailbox", () => {
    const rows = [delivery({}), delivery({ id: "d2", status: "sent" }), delivery({ id: "d3", channel: "in_person" }), delivery({ id: "d4", closeoutDocumentId: null })];
    expect(awaitingOutcome(rows).map((d) => d.id)).toEqual(["d1"]);
    expect(awaitingOutcome(null)).toEqual([]);
  });
  it("count as handed for the paper's own purpose and channel, by the closeout document", () => {
    expect([...handedTo([delivery({}), delivery({ id: "x", purpose: "warranty" })], { id: CERT, kind: "completion_certificate" }, "email")]).toEqual([PC]);
    expect(handedTo([delivery({})], { id: CERT, kind: "completion_certificate" }, "text").size).toBe(0);
  });
  it("queue on the agreement with the stored document, as a manual hand-over", () => {
    const b = sendBody({ id: CERT, kind: "completion_certificate", agreementId: AG }, "email", READ.contacts.length ? sendOffers(READ, "email") : [], "k1", "2026-12-20");
    expect(b).toMatchObject({ idempotencyKey: "k1", mode: "manual", linkExpiresOn: "2026-12-20", purpose: "completion_certificate", agreementId: AG, closeoutDocumentId: CERT, recipients: [{ projectContactId: PC, channel: "email_carson_mailbox", contactPointId: PE }] });
    expect(b).not.toHaveProperty("paymentDocumentId");
    expect(sendBody({ id: CERT, kind: "invoice" }, "email", [], "k", "2026-12-20")).toMatchObject({ paymentDocumentId: CERT });
  });
  it("send runs queue, approve and hand-off, and a stopped hand-off sends nothing and says the server's reason", async () => {
    const calls: string[] = [];
    const f = (async (url: string) => {
      calls.push(url);
      const ok = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
      if (url === "/api/deliveries") return ok({ deliveries: [{ id: "d1", status: "draft", contactName: "Send Example", projectContactId: PC }] });
      if (url.endsWith("/approve")) return ok({ status: "queued" });
      return ok({ status: "suppressed", reason: "opted_out" });
    }) as never;
    const out = await runSend(f, { id: CERT, kind: "completion_certificate", agreementId: AG }, "email", sendOffers(READ, "email"), "k1", "2026-12-20");
    expect(calls).toEqual(["/api/deliveries", "/api/deliveries/d1/approve", "/api/deliveries/d1/handoff"]);
    expect(out.done).toBe(false);
    expect(out.links).toEqual([]);
    expect(out.msg).toMatch(/^Not handed over to Send Example: /);
  });
});

describe("the hand-overs to confirm panel", () => {
  const page = (viewing: boolean) => {
    const data = { ...LOADING, head, overview: "denied", closeout: closeout([DOC(CERT, "completion_certificate")]), levels: LEVELS, contact: "skipped", send: READ, deliveries: [delivery({})] } as PageData;
    const Probe = () => useCloseoutSend({ jobId: JOB, data, today: "2026-12-14", online: true, say: () => undefined, reload: () => undefined, viewing }).panels;
    return renderToStaticMarkup(createElement(Probe));
  };
  it("is drawn for the Owner, and not while the Owner is viewing as another person", () => {
    expect(page(false)).toContain("closeout-followups");
    expect(page(true)).toBe("");
  });
});
