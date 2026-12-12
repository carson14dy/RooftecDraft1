import { describe, expect, it, vi } from "vitest";

import type { PaymentsData as Body } from "../../app/components/payments/payments-view";
import { NO_ACTIONS, NO_UI, paymentsBag, type PaymentsInput } from "../../app/pages/project/payments/bag";
import type { PageData } from "../../app/pages/project/payments/data";
import { runSend, sendBody, sendKeyOf } from "../../app/pages/project/payments/save";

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
    // The server's reason is shown, naming the person; the code it cannot read stays as the server wrote it.
    expect(out.msg).toBe("Not handed over to Payments Example: stopped.");
    const known = await runSend(async (url: string) => (url === "/api/deliveries" ? res(201, { deliveries: [drow(80, "queued")] }) : res(200, { status: "suppressed", reason: "no_channel_consent", delivery: {} })), { id: id(10), kind: "invoice" }, "text", [who], "k", "2026-12-20");
    expect(known.msg).toBe("Not handed over to Payments Example: no consent for this channel.");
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
    expect(out.msg).toBe("Handed over. Open the link to send it from your own app. Not handed over to Second Example: the customer opted out. A link already handed over cannot be shown again. Check the hand-overs list.");
    // The already-handed sentence is said once however many rows were handed before, and never for a row that was not.
    expect(out.msg.match(/cannot be shown again/g)).toHaveLength(1);
    expect(out.msg).not.toContain("Fourth Example");
  });

  it("a replay where every row was handed says so once and shows no link", async () => {
    const f = async (url: string) => res(200, { deliveries: [drow(80, "handed"), drow(81, "sent", "Second Example")] });
    const out = await runSend(f, { id: id(10), kind: "invoice" }, "email", [who, who2], "k", "2026-12-20");
    expect(out).toMatchObject({ done: true, links: [], msg: "A link already handed over cannot be shown again. Check the hand-overs list.", reload: true });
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

  it("says so when the paper's send is gone between the click and the submit, and drops the key only for a definitive outcome", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("app/pages/project/payments/Payments.tsx", "utf8");
    expect(src).toMatch(/say\(t\("Send is no longer offered for this paper\."\)\);\s*return setAsk\(null\)/);
    expect(src).toContain("if (!o.lost && !o.partial) delete sendKeys.current[k]");
    expect(src).toContain("sendKeyOf(ask.doc, ask.channel, day, entry.recipients)");
  });

  it("a partial send (one handed, one stopped) is marked partial so the page keeps the key and a retry skips the handed row; a send that handed no one is not", async () => {
    const doc = { id: id(10), kind: "invoice" as const };
    const mixed = async (url: string) =>
      url === "/api/deliveries"
        ? res(201, { deliveries: [drow(80, "queued"), { ...drow(81, "suppressed", "Second Example"), suppressedReason: "opted_out" }] })
        : res(200, { status: "handed", uri: "mailto:a@example.com?subject=S", delivery: {} });
    expect((await runSend(mixed, doc, "email", [who, who2], "k", "2026-12-20")).partial).toBe(true);
    const replay = async (url: string) => (url === "/api/deliveries" ? res(200, { deliveries: [drow(80, "handed"), drow(81, "queued", "Second Example")] }) : res(409, { error: "unsafe_recipient", message: "x" }));
    expect((await runSend(replay, doc, "email", [who, who2], "k", "2026-12-20")).partial).toBe(true);
    const noneHanded = async () => res(201, { deliveries: [{ ...drow(80, "suppressed"), suppressedReason: "opted_out" }] });
    expect((await runSend(noneHanded, doc, "email", [who], "k", "2026-12-20")).partial).toBeUndefined();
    const all = async (url: string) => (url === "/api/deliveries" ? res(201, { deliveries: [drow(80, "queued")] }) : res(200, { status: "handed", uri: "mailto:a@example.com?subject=S", delivery: {} }));
    expect((await runSend(all, doc, "email", [who], "k", "2026-12-20")).partial).toBeUndefined();
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("app/pages/project/payments/Payments.tsx", "utf8")).toContain("if (!o.lost && !o.partial) delete sendKeys.current[k];");
  });
});
