import { describe, expect, it, vi } from "vitest";

import type { PaymentsData as Body } from "../../app/components/payments/payments-view";
import { NO_ACTIONS, NO_UI, paymentsBag, type PaymentsInput } from "../../app/pages/project/payments/bag";
import type { PageData } from "../../app/pages/project/payments/data";
import { handedTo, nothingLeft, planAsk, runSend, sendBody, sendKeyOf, sortedRecipients, splitSend, statusText, SUPPRESS_TEXT, suppressWhy } from "../../app/pages/project/payments/save";

// A34d1, ticket 5: "Send by email" and "Send by text" on a paper row. The server's `send` entry decides; the app sends nothing and opens nothing by itself. Synthetic data only.
const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const maybe = <T>(v: T) => ({ known: true as const, value: v });
const LEVELS = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full" };
const inst = (kind: string, amount: string) => ({ kind, amount, dueUpon: "x", dueOn: null, lienWaiver: "none", paid: "0.00", isPaid: maybe(false) });
const schedule = { known: true, id: id(40), number: 1, supersedesId: null, contract: "9250.00", capCheck: "not_checked_mny7_unset", depositRule: null, settingsVersion: "v1", createdAt: "2026-12-01T16:00:00Z",
  installments: [inst("deposit", "3000.00"), inst("progress", "3000.00"), inst("final", "3250.00")] };
const per = (amount: string) => ({ amount: maybe(amount), paid: "0.00", credited: "0.00", isPaid: maybe(false) });
const summary = { contract: "9250.00", collected: "0.00", pending: "0.00", failed: "0.00", heldByMortgagee: "0.00", refunded: "0.00", reversed: "0.00", simulated: "0.00", invoiced: "0.00", credited: "0.00", receivable: "0.00", outstanding: "0.00", overpaid: "0.00",
  remainingNotInvoiced: maybe("0.00"), payout: { known: false, reason: "manual ledger: no payout" }, perInstallment: { deposit: per("3000.00"), progress: per("3000.00"), final: per("3250.00") } };
const doc = (n: number, installment: string, over: Record<string, unknown> = {}) => ({ id: id(n), kind: "invoice", schema: "x", installment, issuedOn: "2026-12-03", contract: "9250.00", paidToDate: null, dueNow: "3000.00", amount: "3000.00", credited: null,
  number: null, numberUnknownReason: "x", paymentEventId: null, correctsDocumentId: null, sha256: "ab12cd34" + "0".repeat(56), byteSize: 10, createdAt: `2026-12-03T10:00:0${n % 10}Z`, pdfUrl: `/api/payment-documents/${id(n)}/pdf`, ...over });
const lien = { workDays: [], lastWorkDay: { known: false, reason: "no work day" }, lienDeadline: { known: false, reason: "no work day" }, lienDeadlineLabel: "Lien deadline (provisional)" };
const who = { projectContactId: id(60), contactPointId: id(61), name: "Payments Example" };
const who2 = { projectContactId: id(62), contactPointId: id(63), name: "Second Example" };
const body = (documents: unknown[]): Body => ({
  agreement: { id: AG, state: "executed", executedAt: "2026-12-01T16:00:00Z", refundDueBy: null }, can: { manage: true }, capNotice: null, schedule, summary, events: [], waiting: [], conflicts: [],
  documents, refund: { owed: maybe("0.00"), dueBy: { known: false, reason: "not cancelled" } }, lien, reminder: { nextDay: { known: false, reason: "x" } },
}) as never;
const data = (payments: Body): PageData => ({ head, overview: "denied", payments, agreement: { project: { id: JOB }, can: { manage: true }, contacts: [] }, deliveries: { deliveries: [] }, balance: "skipped", commission: "skipped", levels: LEVELS } as never);
const input = (d: PageData, over: Partial<PaymentsInput> = {}): PaymentsInput => ({ jobId: JOB, role: "owner_admin", data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over });
type Row = { send: boolean; sendMail: string; sendText: string; email: () => void; text: () => void };
const rows = (b: Record<string, unknown>) => b.pgDocRows as Row[];

describe("the send controls on a paper row", () => {
  it("show only where the server's send entry is, and not at all with no entry (do-not-contact)", () => {
    const b = paymentsBag(input(data(body([
      doc(10, "deposit", { send: { email: { recipients: [who] }, text: { recipients: [who] } } }),
      doc(11, "progress"),
      doc(12, "final", { kind: "receipt", send: { email: { recipients: [who] } } }),
    ]))));
    expect(rows(b).map((r) => r.send)).toEqual([true, false, true]);
    expect(rows(b)[0]!.sendMail).toBe("Send the deposit invoice by email");
    expect(rows(b)[0]!.sendText).toBe("Send the deposit invoice by text");
  });

  it("start the send for the channel that was clicked, and for a channel the server did not offer say so and send nothing", () => {
    const send = vi.fn();
    const notice = vi.fn();
    const b = paymentsBag(input(data(body([doc(10, "deposit", { send: { email: { recipients: [who] } } })])), { act: { ...NO_ACTIONS, send, notice } }));
    const r = rows(b)[0]!;
    r.email();
    expect(send).toHaveBeenCalledWith(id(10), "email");
    r.text();
    expect(send).toHaveBeenCalledTimes(1);
    expect(notice).toHaveBeenCalledWith("Send by text is not offered for this customer.");
  });
});

const res = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const drow = (n: number, status: string, name = "Payments Example") => ({ id: id(n), status, contactName: name });

describe("the send request sequence", () => {
  it("queues one row per recipient with the money purpose and channel, approves, hands off, and returns the links without opening anything", async () => {
    const calls: Array<{ url: string; method: string; body: any }> = [];
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      const b = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method: String(init?.method), body: b });
      if (url === "/api/deliveries") return res(201, { deliveries: [drow(80, "draft"), drow(81, "draft", "Second Example")] });
      if (url.endsWith("/approve")) return res(200, { delivery: {} });
      const n = url.includes(id(80)) ? 80 : 81;
      return res(200, { status: "handed", message: "m", uri: `mailto:p${n}@example.com?subject=S&body=B`, delivery: {} });
    });
    const out = await runSend(f, { id: id(10), kind: "invoice" }, "email", [who, who2], "key-1", "2026-12-20");
    expect(calls[0]).toEqual({ url: "/api/deliveries", method: "POST", body: sendBody({ id: id(10), kind: "invoice" }, "email", [who, who2], "key-1", "2026-12-20") });
    expect(calls[0]!.body).toEqual({
      idempotencyKey: "key-1", mode: "manual", linkExpiresOn: "2026-12-20", purpose: "invoice", paymentDocumentId: id(10),
      recipients: [
        { projectContactId: id(60), channel: "email_carson_mailbox", contactPointId: id(61) },
        { projectContactId: id(62), channel: "email_carson_mailbox", contactPointId: id(63) },
      ],
    });
    expect(calls.slice(1).map((c) => `${c.method} ${c.url}`)).toEqual([
      `POST /api/deliveries/${id(80)}/approve`, `POST /api/deliveries/${id(80)}/handoff`, `POST /api/deliveries/${id(81)}/approve`, `POST /api/deliveries/${id(81)}/handoff`,
    ]);
    expect(out.done).toBe(true);
    expect(out.links).toEqual([
      { name: "Payments Example", uri: "mailto:p80@example.com?subject=S&body=B", label: "Open in Mail" },
      { name: "Second Example", uri: "mailto:p81@example.com?subject=S&body=B", label: "Open in Mail" },
    ]);
    // Nothing but the server's own routes is called: no mail or text service, and no other address.
    expect(calls.every((c) => c.url.startsWith("/api/deliveries"))).toBe(true);
  });

  it("uses the receipt and credit memo purposes and the text channel", () => {
    expect(sendBody({ id: id(1), kind: "receipt" }, "text", [who], "k", "2026-12-20").purpose).toBe("receipt");
    const cm = sendBody({ id: id(1), kind: "credit_memo" }, "text", [who], "k", "2026-12-20");
    expect(cm.purpose).toBe("credit_memo");
    expect(cm.recipients[0]!.channel).toBe("sms_carson_phone");
  });

  it("shows the server's own sentence for a refusal, with no link", async () => {
    const sentence = "This address or number has a character that cannot go safely into a link. Correct the contact, then queue the send again.";
    const f = async (url: string) => (url === "/api/deliveries" ? res(201, { deliveries: [drow(80, "draft")] }) : url.endsWith("/approve") ? res(200, {}) : res(409, { error: "unsafe_recipient", message: sentence }));
    const out = await runSend(f, { id: id(10), kind: "invoice" }, "email", [who], "k", "2026-12-20");
    expect(out).toMatchObject({ done: false, msg: sentence, links: [], reload: true });
  });

  it("shows the server's sentence when the queue itself is refused (consent changed)", async () => {
    const out = await runSend(async () => res(409, { error: "suppressed", message: "No consent to email on file." }), { id: id(10), kind: "invoice" }, "email", [who], "k", "2026-12-20");
    expect(out).toMatchObject({ done: false, msg: "No consent to email on file.", links: [] });
  });

  it("says a lost reply may or may not have moved, and keeps no link", async () => {
    const f = async (url: string) => {
      if (url === "/api/deliveries") return res(201, { deliveries: [drow(80, "draft")] });
      throw new Error("offline");
    };
    const out = await runSend(f, { id: id(10), kind: "invoice" }, "text", [who], "k", "2026-12-20");
    expect(out.done).toBe(false);
    expect(out.msg).toBe("The connection dropped, so the hand-over may or may not have moved. The page reloads to show where it stands.");
    expect(out.links).toEqual([]);
  });

  it("a pre-send check that suppressed the row gives no link", async () => {
    const f = async (url: string) => (url === "/api/deliveries" ? res(201, { deliveries: [drow(80, "queued")] }) : res(200, { status: "suppressed", reason: "stopped", delivery: {} }));
    const out = await runSend(f, { id: id(10), kind: "invoice" }, "text", [who], "k", "2026-12-20");
    expect(out.done).toBe(false);
    expect(out.links).toEqual([]);
    // The server's reason is shown, naming the person; a code the page has no words for reads as the check having stopped it, never as the raw code.
    expect(out.msg).toBe("Not handed over to Payments Example: the pre-send check stopped it.");
    expect(out.msg).not.toContain("stopped.");
    const known = await runSend(async (url: string) => (url === "/api/deliveries" ? res(201, { deliveries: [drow(80, "queued")] }) : res(200, { status: "suppressed", reason: "no_channel_consent", delivery: {} })), { id: id(10), kind: "invoice" }, "text", [who], "k", "2026-12-20");
    expect(known.msg).toBe("Not handed over to Payments Example: there is no consent for this channel.");
    expect(known.lost).toBeUndefined();
  });

  it("a replay with mixed statuses hands over only the queued row and reports each one accurately", async () => {
    const calls: string[] = [];
    const f = async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method} ${url}`);
      if (url === "/api/deliveries") {
        return res(200, { deliveries: [drow(80, "handed"), { ...drow(81, "suppressed", "Second Example"), suppressedReason: "opted_out" }, drow(82, "queued", "Third Example"), drow(83, "sent", "Fourth Example")] });
      }
      return res(200, { status: "handed", message: "m", uri: "sms:+16055550100?body=B", delivery: {} });
    };
    const out = await runSend(f, { id: id(10), kind: "invoice" }, "text", [who, who2], "k", "2026-12-20");
    expect(calls).toEqual(["POST /api/deliveries", `POST /api/deliveries/${id(82)}/handoff`]);
    expect(out.links).toEqual([{ name: "Third Example", uri: "sms:+16055550100?body=B", label: "Open in Messages" }]);
    expect(out.done).toBe(false);
    expect(out.lost).toBeUndefined();
    // It names who was handed (now, and on an earlier try), who was not and why, and says the next send goes only to the rest.
    expect(out.msg).toBe("Handed over to Third Example. Open the link to send it from your own app. Not handed over to Second Example: the customer opted out. Already handed to Payments Example, Fourth Example. That link cannot be shown again. Check the hand-overs list. The next send goes only to the people not yet handed this paper.");
    // The already-handed sentence is said once however many rows were handed before.
    expect(out.msg.match(/cannot be shown again/g)).toHaveLength(1);
  });

  it("a replay where every row was handed says so once and shows no link", async () => {
    const f = async (url: string) => res(200, { deliveries: [drow(80, "handed"), drow(81, "sent", "Second Example")] });
    const out = await runSend(f, { id: id(10), kind: "invoice" }, "email", [who, who2], "k", "2026-12-20");
    expect(out).toMatchObject({ done: true, links: [], msg: "Already handed to Payments Example, Second Example. That link cannot be shown again. Check the hand-overs list.", reload: true });
  });

  it("marks only a lost reply as lost, so the page keeps the key for it and for nothing else", async () => {
    const doc = { id: id(10), kind: "invoice" as const };
    const drop = async () => { throw new Error("offline"); };
    expect((await runSend(drop, doc, "email", [who], "k", "2026-12-20")).lost).toBe(true);
    expect((await runSend(async () => new Response("<html>", { status: 200 }), doc, "email", [who], "k", "2026-12-20")).lost).toBe(true);
    expect((await runSend(async () => res(409, { error: "suppressed", message: "No consent to email on file." }), doc, "email", [who], "k", "2026-12-20")).lost).toBeUndefined();
    const lostOnApprove = async (url: string) => { if (url === "/api/deliveries") return res(201, { deliveries: [drow(80, "draft")] }); throw new Error("offline"); };
    expect((await runSend(lostOnApprove, doc, "email", [who], "k", "2026-12-20")).lost).toBe(true);
    const refusedOnHandoff = async (url: string) => (url === "/api/deliveries" ? res(201, { deliveries: [drow(80, "queued")] }) : res(409, { error: "unsafe_recipient", message: "x" }));
    expect((await runSend(refusedOnHandoff, doc, "email", [who], "k", "2026-12-20")).lost).toBeUndefined();
    const ok = async (url: string) => (url === "/api/deliveries" ? res(201, { deliveries: [drow(80, "queued")] }) : res(200, { status: "handed", uri: "mailto:a@example.com?subject=S", delivery: {} }));
    expect((await runSend(ok, doc, "email", [who], "k", "2026-12-20")).lost).toBeUndefined();
  });

  it("gives a changed recipient set a different page key, whatever order the server lists it in", () => {
    const a = sendKeyOf(id(10), "email", "2026-12-20", [who, who2]);
    expect(sendKeyOf(id(10), "email", "2026-12-20", [who2, who])).toBe(a);
    expect(sendKeyOf(id(10), "email", "2026-12-20", [who])).not.toBe(a);
    expect(sendKeyOf(id(10), "text", "2026-12-20", [who, who2])).not.toBe(a);
    expect(sendKeyOf(id(10), "email", "2026-12-21", [who, who2])).not.toBe(a);
  });
});

describe("the page opens the link only by the person's click", () => {
  it("holds no automatic navigation to a handed-over address", async () => {
    const { readFileSync } = await import("node:fs");
    const src = ["Payments.tsx", "save.ts", "bag.ts"].map((f) => readFileSync(`app/pages/project/payments/${f}`, "utf8")).join("\n");
    expect(src).not.toMatch(/window\.location|window\.open|location\.href|location\.assign/);
    expect(readFileSync("app/pages/project/payments/Payments.tsx", "utf8")).toMatch(/<a[^>]*href=\{l\.uri\}/);
  });

  it("keeps the links until the person dismisses them: starting or cancelling another send does not clear them, and there is a dismiss control", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("app/pages/project/payments/Payments.tsx", "utf8");
    const send = src.slice(src.indexOf("send: (documentId, channel)"), src.indexOf("notice: say"));
    expect(send).not.toContain("setLinks");
    const cancel = src.slice(src.indexOf('<button type="button" className="kit-act sv-f" onClick={() => setAsk(null)}>'), src.indexOf("</form>"));
    expect(cancel).not.toContain("setLinks");
    expect(src).toMatch(/onClick=\{\(\) => setLinks\(null\)\}>\s*\{t\("Dismiss"\)\}/);
    // Cleared only by the dismiss control and by another job.
    expect([...src.matchAll(/setLinks\(null\)/g)]).toHaveLength(2);
  });

  it("says so when the paper's send is gone between the click and the submit, and drops the key unless the reply was lost", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("app/pages/project/payments/Payments.tsx", "utf8");
    expect(src).toMatch(/say\(t\("Send is no longer offered for this paper\."\)\);\s*return setAsk\(null\)/);
    // The key is kept only for a lost reply: who was handed is read from the deliveries, so the next send is another set with another key.
    expect(src).toContain("if (!o.lost) delete sendKeys.current[k];");
    expect(src).not.toContain("o.partial");
    expect(src).toContain("planAsk({ docId: ask.doc, channel: ask.channel, offered: entry.recipients");
  });

  it("marks a send partial when some people were handed and others were not, and names both groups and what the next send does", async () => {
    const doc = { id: id(10), kind: "invoice" as const };
    const mixed = async (url: string) =>
      url === "/api/deliveries"
        ? res(201, { deliveries: [drow(80, "queued"), { ...drow(81, "suppressed", "Second Example"), suppressedReason: "opted_out" }] })
        : res(200, { status: "handed", uri: "mailto:a@example.com?subject=S", delivery: {} });
    const m = await runSend(mixed, doc, "email", [who, who2], "k", "2026-12-20");
    expect(m.partial).toBe(true);
    expect(m.msg).toBe("Handed over to Payments Example. Open the link to send it from your own app. Not handed over to Second Example: the customer opted out. The next send goes only to the people not yet handed this paper.");
    // A refusal part-way names the person handed and the ones not reached.
    const refused = async (url: string) =>
      url === "/api/deliveries" ? res(201, { deliveries: [drow(80, "queued"), drow(81, "queued", "Second Example"), drow(82, "queued", "Third Example")] })
        : url.includes(id(80)) ? res(200, { status: "handed", uri: "mailto:a@example.com?subject=S", delivery: {} }) : res(409, { error: "unsafe_recipient", message: "The address cannot go into a link." });
    const r = await runSend(refused, doc, "email", [who, who2], "k", "2026-12-20");
    expect(r).toMatchObject({ done: false, partial: true, reload: true });
    expect(r.msg).toBe("The address cannot go into a link. Handed over to Payments Example. Open the link to send it from your own app. Not handed over to Second Example, Third Example. The next send goes only to the people not yet handed this paper.");
    // A send that handed no one is not partial and says nothing of a next send.
    const noneHanded = async () => res(201, { deliveries: [{ ...drow(80, "suppressed"), suppressedReason: "opted_out" }] });
    const n = await runSend(noneHanded, doc, "email", [who], "k", "2026-12-20");
    expect(n.partial).toBeUndefined();
    expect(n.msg).not.toContain("next send");
    const all = async (url: string) => (url === "/api/deliveries" ? res(201, { deliveries: [drow(80, "queued")] }) : res(200, { status: "handed", uri: "mailto:a@example.com?subject=S", delivery: {} }));
    expect((await runSend(all, doc, "email", [who], "k", "2026-12-20")).partial).toBeUndefined();
  });
});

// The deliveries read is the source of truth for who was already handed a paper (it survives a reload; the page's in-memory key does not).
const INVOICE = { id: id(10), kind: "invoice" };
const dv = (contact: string, status: string, over: Record<string, unknown> = {}) => ({ id: id(90), purpose: "invoice", channel: "email_carson_mailbox", projectContactId: contact, contactName: "x", paymentDocumentId: id(10), status, suppressedReason: null, created: null, approved: null, handed: null, sentAt: null, ...over }) as never;
const offered = [who2, who];

describe("who was already handed this paper", () => {
  it("counts a handed or sent row of this paper, this purpose and this channel, and nothing else", () => {
    const rows = [
      dv(id(60), "handed"), dv(id(62), "sent"),
      dv(id(64), "draft"), dv(id(65), "queued"), dv(id(66), "failed"), dv(id(67), "suppressed"),
      dv(id(68), "handed", { channel: "sms_carson_phone" }), dv(id(69), "handed", { channel: "in_person" }),
      dv(id(70), "handed", { paymentDocumentId: id(11) }), dv(id(71), "handed", { purpose: "payment_reminder" }),
    ];
    expect([...handedTo(rows, INVOICE, "email")].sort()).toEqual([id(60), id(62)]);
    expect([...handedTo(rows, INVOICE, "text")]).toEqual([id(68)]);
  });

  it("leaves out the people already handed by default, lists them, and sends the rest in the key's sorted order", () => {
    const handed = new Set([id(60)]);
    const { send, held } = splitSend(offered, handed, {});
    expect(send).toEqual([who2]);
    expect(held).toEqual([who]);
    expect(splitSend(offered, new Set(), {}).send.map((r) => r.contactPointId)).toEqual([id(61), id(63)]);
  });

  it("includes a person again only when Hand again is ticked for them", () => {
    const handed = new Set([id(60)]);
    const { send, held } = splitSend(offered, handed, { [id(60)]: true });
    expect(send.map((r) => r.contactPointId)).toEqual([id(61), id(63)]);
    expect(held).toEqual([]);
    expect(splitSend(offered, handed, { [id(60)]: false }).send).toEqual([who2]);
  });

  it("with no one left and no one ticked says so and makes no request; with the day wrong or the read missing it also makes none", () => {
    const base = { docId: id(10), channel: "email" as const, offered, again: {}, dayText: "Dec 20", today: "2026-12-10" };
    const all = new Set([id(60), id(62)]);
    expect(planAsk({ ...base, handed: all })).toEqual({ go: false, err: "Everyone offered was already handed this paper by email. Tick Hand again to send again." });
    expect(planAsk({ ...base, channel: "text", handed: all })).toEqual({ go: false, err: "Everyone offered was already handed this paper by text. Tick Hand again to send again." });
    expect(nothingLeft("email")).toContain("Tick Hand again");
    expect(planAsk({ ...base, handed: null })).toMatchObject({ go: false, err: expect.stringContaining("Nothing was sent") });
    expect(planAsk({ ...base, handed: new Set(), dayText: "soon" })).toMatchObject({ go: false, dayOnly: true });
    // Ticked, the same people are sent.
    expect(planAsk({ ...base, handed: all, again: { [id(60)]: true } })).toMatchObject({ go: true, day: "2026-12-20", send: [who] });
  });

  it("gives the sent set its own key, so a changed set never replays an old request, and the request holds the recipients in the key's order", async () => {
    const base = { docId: id(10), channel: "email" as const, offered, again: {}, dayText: "Dec 20", today: "2026-12-10" };
    const none = planAsk({ ...base, handed: new Set() });
    const one = planAsk({ ...base, handed: new Set([id(60)]) });
    if (!none.go || !one.go) throw new Error("expected both to go");
    expect(none.key).toBe(sendKeyOf(id(10), "email", "2026-12-20", [who, who2]));
    expect(one.key).not.toBe(none.key);
    expect(one.send).toEqual([who2]);
    // The body is in the sorted order whatever order the server offered them in, so the server's hash of the request is the same each time.
    expect(sortedRecipients([who2, who])).toEqual([who, who2]);
    expect(sendBody({ id: id(10), kind: "invoice" }, "email", [who2, who], "k", "2026-12-20").recipients.map((r) => r.contactPointId)).toEqual([id(61), id(63)]);
    expect(sendBody({ id: id(10), kind: "invoice" }, "email", [who, who2], "k", "2026-12-20")).toEqual(sendBody({ id: id(10), kind: "invoice" }, "email", [who2, who], "k", "2026-12-20"));
  });

  it("shows the already-handed people with an unticked Hand again box in the link-day form", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("app/pages/project/payments/Payments.tsx", "utf8");
    expect(src).toContain('tp("Already handed to {1}", r.name)');
    expect(src).toMatch(/type="checkbox" checked=\{!!ask\.again\[r\.projectContactId\]\}/);
    expect(src).toContain(`{ doc: documentId, channel, day: "", err: "", again: {} }`);
  });
});

describe("the words for a hand-over's state", () => {
  it("reads every reason code in the page's words and an unknown code as the check having stopped it, never the raw code", () => {
    for (const code of Object.keys(SUPPRESS_TEXT)) expect(suppressWhy(code)).toBe((SUPPRESS_TEXT as Record<string, string>)[code]);
    expect(suppressWhy("something_new")).toBe("the pre-send check stopped it");
    expect(suppressWhy(null)).toBe("the pre-send check stopped it");
    expect(statusText({ status: "suppressed", suppressedReason: "opted_out" })).toBe("Suppressed: the customer opted out");
    expect(statusText({ status: "suppressed", suppressedReason: "brand_new_code" as never })).toBe("Suppressed: the pre-send check stopped it");
    expect(statusText({ status: "suppressed", suppressedReason: null })).toBe("Suppressed: no reason recorded");
    expect(statusText({ status: "handed", suppressedReason: null })).toBe("Handed - awaiting confirmation");
  });

  it("takes nothing from the old agreement screen", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    for (const f of readdirSync("app/pages/project/payments")) expect(readFileSync(`app/pages/project/payments/${f}`, "utf8"), f).not.toMatch(/components\/agreement/);
  });
});
