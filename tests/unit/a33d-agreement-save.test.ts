import { describe, expect, it } from "vitest";

import type { AgreementPage, DeliveryView } from "../../app/pages/project/agreement/data";
import { type Env, type FileLike, planSend, planSheet, runApprove, runHandoff, runMarkSent, runSheet, type SendForm } from "../../app/pages/project/agreement/save";

// A33d1: the executed job's writes, by the routes the old screen used: the hold's release and its Owner override, a customer's cancellation (with the unreadable postmark), the delivery log's three
// reasons and its steps, another executed copy, and the Send form. Synthetic data only. `fetch` is injected, so nothing here touches a network.
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const hold = (over: Record<string, unknown> = {}) => ({ status: "held", reasons: ["windows_open"], reasonText: [], canOverride: false, released: null, ...over });
const agreement = (over: Record<string, unknown> = {}) => ({
  id: AG, versionId: id(40), revision: 7, timeZone: "America/Chicago", state: "executed", hold: hold(), version: { validUntil: { known: true, value: "2026-12-30" } },
  signers: [{ projectContactId: id(61), name: "Wren Example" }, { projectContactId: id(62), name: "Sam Example" }], signatures: [], ...over,
});
const contact = (n: number, name: string) => ({
  projectContactId: id(60 + n), contactId: id(70 + n), role: "owner", name, eRecords: { sms: null, email: null },
  points: [{ id: id(80 + n), kind: "email", masked: "x", consent: true }, { id: id(90 + n), kind: "phone", masked: "y", consent: false }],
});
const page = (ag: unknown = agreement()): AgreementPage =>
  ({ project: { id: "p" }, can: { manage: true, send: true, payment: false, attach: true }, company: { timeZone: "America/Chicago" }, contacts: [contact(1, "Wren Example"), contact(2, "Sam Example")], eligibleVersions: [], members: [], agreement: ag }) as never;
const delivery = (over: Record<string, unknown> = {}): DeliveryView =>
  ({ id: id(200), purpose: "executed_copy", channel: "email_carson_mailbox", mode: "manual", status: "handed", projectContactId: id(61), agreementId: AG, revision: 3, link: { linkId: id(300), expiresOn: "2026-12-20", revoked: false }, created: { at: "2026-12-10T10:00:00Z" }, ...over }) as never;
const file = (): FileLike => ({ name: "notice.pdf", type: "application/pdf", size: 5, arrayBuffer: async () => new TextEncoder().encode("%PDF-").buffer as ArrayBuffer });
const env = (sheet: Env["ui"]["sheet"], f: Record<string, string>, over: Partial<Env> = {}, target = ""): Env => ({ ui: { sheet, f, signer: "", sigId: "", target }, page: page(), company: null, file: null, today: "2026-12-10", key: "key-1", deliveries: [delivery()], ...over });
const ok = <T extends { ok: boolean }>(p: T) => {
  expect(p.ok, JSON.stringify(p)).toBe(true);
  return p as Extract<T, { ok: true }>;
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("the hold's release and the Owner override", () => {
  it("the computed release sends only the revision, and only when the server says the hold is releasable", () => {
    const releasable = page(agreement({ hold: hold({ status: "releasable", reasons: [] }) }));
    expect(ok(planSheet(env("release", {}, { page: releasable }))).request).toEqual({ method: "POST", path: `/api/agreements/${AG}/release-hold`, body: { revision: 7 } });
    // Held, released and cancelled holds are not released from here.
    for (const h of [hold(), hold({ status: "released" }), hold({ status: "cancelled" })]) expect(planSheet(env("release", {}, { page: page(agreement({ hold: h })) }))).toMatchObject({ ok: false });
  });

  it("the computed release says where orders go now: the Materials tab, not a task that has long been built", async () => {
    const p = ok(planSheet(env("release", {}, { page: page(agreement({ hold: hold({ status: "releasable", reasons: [] }) })) })));
    const out = await runSheet(async () => json({ agreement: {} }), p);
    expect(out).toMatchObject({ done: true, notice: "Hold released; work commenced recorded. Orders can now be placed on the Materials tab." });
    expect((out as { notice: string }).notice).not.toMatch(/T15|arrive/);
  });

  it("the override is offered only when the server allows it, and needs a reason of 1 to 500 characters", () => {
    const both = page(agreement({ hold: hold({ reasons: ["mail_grace_unset"], canOverride: true }) }));
    expect(ok(planSheet(env("ovr", { why: "  The roof is open to rain.  " }, { page: both }))).request).toEqual({
      method: "POST", path: `/api/agreements/${AG}/release-hold`, body: { revision: 7, override: { reason: "The roof is open to rain." } },
    });
    expect(planSheet(env("ovr", { why: " " }, { page: both }))).toMatchObject({ ok: false, err: { why: expect.any(String) } });
    expect(planSheet(env("ovr", { why: "x".repeat(501) }, { page: both }))).toMatchObject({ ok: false, err: { why: expect.any(String) } });
    // When the server does not offer it (the agreement is not executed, or the hold is released or cancelled) nothing is sent, and the sheet says why under its one field. A window still open is not that: it is a warning (legal 1).
    expect(planSheet(env("ovr", { why: "Now." }))).toMatchObject({ ok: false, err: { why: expect.stringContaining("not executed") } });
    expect(planSheet(env("ovr", { why: "Now." }, { page: page(agreement({ hold: hold({ status: "releasable", reasons: [] }) })) }))).toMatchObject({ ok: false });
  });

  it("a refusal of the override is said under its field, in the server's own sentence", async () => {
    const both = page(agreement({ hold: hold({ reasons: [], canOverride: true }) }));
    const p = ok(planSheet(env("ovr", { why: "Now." }, { page: both })));
    const out = await runSheet(async () => json({ error: "windows_open", message: "An override waits until both cancellation windows have ended." }, 409), p);
    expect(out).toMatchObject({ done: false, err: { why: "An override waits until both cancellation windows have ended." }, reload: true });
    expect(await runSheet(async () => json({ agreement: {} }), p)).toMatchObject({ done: true, notice: expect.stringContaining("Owner override") });
    // The sheet has no message line, so a lost reply and an unreadable answer are said under the field too.
    const lost = await runSheet(async () => { throw new TypeError("Failed to fetch"); }, p);
    expect(lost).toMatchObject({ done: false, err: { why: expect.stringContaining("may or may not") } });
    expect(await runSheet(async () => new Response("<html>bad gateway</html>", { status: 200 }), p)).toMatchObject({ done: false, err: { why: expect.stringContaining("may or may not") } });
  });
});

describe("a customer's cancellation (PG-57)", () => {
  const FULL = { sent: "Dec 9, 1:55 pm", arrived: "Dec 9, 4:00 pm", how: "Mail", note: "  Left on the porch.  " };

  it("sends the times in the agreement's zone, the method, the note and the revision; no postmark field when it can be read", () => {
    const p = ok(planSheet(env("can", FULL)));
    expect(p.request).toEqual({
      method: "POST", path: `/api/agreements/${AG}/cancellation`,
      body: { customerSentAt: "2026-12-09T19:55:00.000Z", receivedAt: "2026-12-09T22:00:00.000Z", method: "mail", note: "Left on the porch.", revision: 7 },
    });
    expect(p.upload).toBeUndefined();
    for (const [label, method] of [["Hand delivery", "hand_delivery"], ["Email", "email"], ["Other", "other"]] as const) expect(ok(planSheet(env("can", { ...FULL, how: label }))).request!.body.method).toBe(method);
  });

  it("an unreadable postmark is a mailed cancellation with the sent time optional; the sent time stays unknown when left out", () => {
    const p = ok(planSheet(env("can", { sent: "", arrived: "Dec 9, 4:00 pm", how: "Mail, postmark unreadable", note: "" })));
    expect(p.request!.body).toEqual({ customerSentAt: null, receivedAt: "2026-12-09T22:00:00.000Z", method: "mail", note: null, revision: 7, postmark: "unreadable" });
    // A sent time that is given is still sent; a readable postmark needs one.
    expect(ok(planSheet(env("can", { sent: "Dec 9, 1:55 pm", arrived: "Dec 9, 4:00 pm", how: "Mail, postmark unreadable" }))).request!.body).toMatchObject({ customerSentAt: "2026-12-09T19:55:00.000Z", postmark: "unreadable" });
    expect(planSheet(env("can", { ...FULL, sent: "" }))).toMatchObject({ ok: false, err: { sent: expect.any(String) } });
  });

  it("holds a missing method, a time that has not come, a sent time after the arrival and a bad file, each in words", () => {
    expect(planSheet(env("can", { ...FULL, how: "" }))).toMatchObject({ ok: false, err: { how: expect.any(String) } });
    expect(planSheet(env("can", { ...FULL, arrived: "Dec 11, 1:00 pm" }))).toMatchObject({ ok: false, err: { arrived: expect.stringContaining("future") } });
    expect(planSheet(env("can", { ...FULL, sent: "Dec 9, 5:00 pm" }))).toMatchObject({ ok: false, err: { arrived: expect.any(String) } });
    expect(planSheet(env("can", FULL, { file: { ...file(), type: "text/plain" } }))).toMatchObject({ ok: false, err: { file: expect.any(String) } });
    // Only an executed agreement is cancelled.
    expect(planSheet(env("can", FULL, { page: page(agreement({ state: "approved" })) }))).toMatchObject({ ok: false });
  });

  it("the signed notice, when there is one, is stored first for the cancellation (purpose cancellation) and its id goes in the body", async () => {
    const p = ok(planSheet(env("can", FULL, { file: file() })));
    expect(p.upload).toMatchObject({ agreementId: AG, purpose: "cancellation", optional: true });
    const calls: Array<{ url: string; body: string }> = [];
    const out = await runSheet(async (url, init) => {
      calls.push({ url, body: typeof init?.body === "string" ? init.body : "(bytes)" });
      return url.includes("/returns") ? json({ file: { id: id(500) } }, 201) : json({ agreement: {} });
    }, p);
    expect(out).toMatchObject({ done: true, notice: expect.stringContaining("Cancellation recorded") });
    expect(calls[0]!.url).toBe(`/api/agreements/${AG}/returns?purpose=cancellation`);
    expect(JSON.parse(calls[1]!.body)).toMatchObject({ returnedFileId: id(500), method: "mail", revision: 7 });
  });

  it("the server's refusal says which field it was about", async () => {
    const p = ok(planSheet(env("can", FULL)));
    expect(await runSheet(async () => json({ error: "invalid", field: "receivedAt", message: "The stated times cannot be in the future." }, 400), p)).toMatchObject({ done: false, err: { arrived: "The stated times cannot be in the future." } });
  });
});

describe("the delivery log's reasons and steps", () => {
  it("failed carries the reason and the delivery's revision; sent earlier carries the typed time", () => {
    expect(ok(planSheet(env("fail", { text: " The text bounced. " }, {}, id(200)))).request).toEqual({ method: "POST", path: `/api/deliveries/${id(200)}/outcome`, body: { outcome: "failed", reason: "The text bounced.", revision: 3 } });
    expect(ok(planSheet(env("earlier", { text: "Dec 9, 1:55 pm" }, {}, id(200)))).request).toEqual({ method: "POST", path: `/api/deliveries/${id(200)}/outcome`, body: { outcome: "sent", sentAt: "2026-12-09T19:55:00.000Z", revision: 3 } });
    expect(planSheet(env("fail", { text: "" }, {}, id(200)))).toMatchObject({ ok: false, err: { text: expect.any(String) } });
    expect(planSheet(env("earlier", { text: "soon" }, {}, id(200)))).toMatchObject({ ok: false, err: { text: expect.any(String) } });
    expect(planSheet(env("earlier", { text: "Dec 11, 1:00 pm" }, {}, id(200)))).toMatchObject({ ok: false, err: { text: expect.stringContaining("future") } });
  });

  it("revoke posts the link's id with the reason, and only for a live link", () => {
    expect(ok(planSheet(env("revoke", { text: "Wrong customer." }, {}, id(200)))).request).toEqual({ method: "POST", path: `/api/links/${id(300)}/revoke`, body: { reason: "Wrong customer." } });
    const gone = delivery({ link: { linkId: id(300), expiresOn: "2026-12-20", revoked: true } });
    expect(planSheet(env("revoke", { text: "Again." }, { deliveries: [gone] }, id(200)))).toMatchObject({ ok: false });
    expect(planSheet(env("revoke", { text: "Again." }, { deliveries: [] }, id(999)))).toMatchObject({ ok: false });
  });

  it("another executed copy goes to the same signer to hand over in person, with its own key", () => {
    expect(ok(planSheet(env("requeue", {}, { key: "k-9" }, id(200)))).request).toEqual({ method: "POST", path: `/api/agreements/${AG}/executed-copies`, body: { idempotencyKey: "k-9", projectContactId: id(61), channel: "in_person" } });
  });

  it("approve, hand off and mark sent use the old log's routes; a hand-off's message and address come back once; a suppression says its reason", async () => {
    const seen: Array<[string, unknown]> = [];
    const f = (reply: unknown, status = 200) => async (url: string, init?: RequestInit) => (seen.push([url, init?.body ? JSON.parse(String(init.body)) : null]), json(reply, status));
    expect(await runApprove(f({ delivery: {} }), id(200))).toMatchObject({ done: true });
    expect(await runMarkSent(f({ delivery: {} }), { id: id(200), revision: 3 })).toMatchObject({ done: true, notice: "Marked sent." });
    expect(seen).toEqual([[`/api/deliveries/${id(200)}/approve`, {}], [`/api/deliveries/${id(200)}/outcome`, { outcome: "sent", revision: 3 }]]);
    const handed = await runHandoff(f({ status: "handed", message: "Hello, your agreement.", uri: "sms:+16055550100?body=Hello" }), id(200));
    expect(handed).toMatchObject({ done: true, shown: { message: "Hello, your agreement.", uri: "sms:+16055550100?body=Hello" } });
    const stopped = await runHandoff(f({ status: "suppressed", reason: "opted_out" }), id(200));
    expect(stopped).toMatchObject({ done: false, msg: "Not handed off: the customer opted out.", reload: true });
    expect(stopped.shown).toBeUndefined();
    // In person: nothing to open, nothing shown.
    expect((await runHandoff(f({ status: "sent", message: null, uri: null }), id(200))).shown).toBeUndefined();
    // A lost reply does not promise it was or was not recorded.
    expect(await runHandoff(async () => { throw new TypeError("x"); }, id(200))).toMatchObject({ done: false, reload: true, msg: expect.stringContaining("may or may not") });
  });
});

describe("the Send form", () => {
  const form = (over: Partial<SendForm> = {}): SendForm => ({ purpose: "agreement", channels: { [id(61)]: "in_person", [id(62)]: "none" }, points: {}, mode: "manual", day: "", ...over });
  const approved = page(agreement({ state: "approved", hold: hold({ reasons: ["no_executed_agreement"] }) }));
  const plan = (f: SendForm, p = approved) => planSend({ form: f, page: p, today: "2026-12-10", key: "k-1" });

  it("queues one row per recipient: paper in person needs no link day, and the key travels", () => {
    expect(ok(plan(form())).request).toEqual({
      method: "POST", path: "/api/deliveries",
      body: { idempotencyKey: "k-1", purpose: "agreement", versionId: id(40), agreementId: AG, recipients: [{ projectContactId: id(61), channel: "in_person" }], mode: "manual" },
    });
  });

  it("an electronic send names the contact's own point and the link's last day, no later than the price's valid-until day", () => {
    const f = form({ channels: { [id(61)]: "email_carson_mailbox", [id(62)]: "sms_carson_phone" }, points: { [id(62)]: id(92) }, day: "Dec 20", purpose: "reminder" });
    expect(ok(plan(f)).request!.body).toMatchObject({ purpose: "reminder", linkExpiresOn: "2026-12-20", recipients: [{ projectContactId: id(61), channel: "email_carson_mailbox", contactPointId: id(81) }, { projectContactId: id(62), channel: "sms_carson_phone", contactPointId: id(92) }] });
    expect(plan(form({ ...f, day: "Dec 31" }))).toMatchObject({ ok: false, err: { day: expect.any(String) } });
    expect(plan(form({ ...f, day: "Dec 1" }))).toMatchObject({ ok: false, err: { day: expect.any(String) } });
    // With the price-hold days unset (CLK-10) the day must be entered: there is no default lifetime.
    const unset = page(agreement({ state: "approved", version: { validUntil: { known: false, reason: "CLK-10" } } }));
    expect(plan({ ...f, day: "" }, unset)).toMatchObject({ ok: false, err: { day: expect.stringContaining("CLK-10") } });
    expect(ok(plan({ ...f, day: "Dec 20" }, unset)).request!.body).toMatchObject({ linkExpiresOn: "2026-12-20" });
    // A simulated send carries no link day.
    expect(ok(plan({ ...f, day: "", mode: "simulated" })).request!.body).not.toHaveProperty("linkExpiresOn");
  });

  it("holds nobody chosen, an agreement that is not approved, and a contact with no point of the kind", () => {
    expect(plan(form({ channels: { [id(61)]: "none" } }))).toMatchObject({ ok: false, msg: "Choose who it goes to." });
    expect(plan(form(), page())).toMatchObject({ ok: false });
    const noPhone = page(agreement({ state: "approved" }));
    (noPhone.contacts[0]!.points as unknown[]) = [{ id: id(81), kind: "email", masked: "x", consent: true }];
    expect(plan(form({ channels: { [id(61)]: "sms_carson_phone" }, day: "Dec 20" }), noPhone)).toMatchObject({ ok: false, msg: "Wren Example has no phone on file." });
  });
});
