import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PaymentsData as Body } from "../../app/components/payments/payments-view";
import { followUps, NO_ACTIONS, NO_UI, paymentsBag } from "../../app/pages/project/payments/bag";
import { LOADING, type DeliveryView, type PageData } from "../../app/pages/project/payments/data";
import { handOffQueued, planSheet, runFollowStep, runResume, zonedToIso, type Env } from "../../app/pages/project/payments/save";

// A34d2 review round 1: the hand-over follow-ups the old Payments page offered (Mark sent now, It was sent earlier, Mark failed, Revoke the link), the optional
// tender, the page's loading and unavailable states, the Resume panel, and Resume's unreadable 2xx. Synthetic data only.
const state = vi.hoisted(() => ({ data: null as unknown, online: true }));
vi.mock("../../app/pages/project/payments/data", async (orig) => ({ ...(await orig<typeof import("../../app/pages/project/payments/data")>()), usePaymentsData: () => ({ data: state.data, reload: () => {} }) }));
vi.mock("../../app/shell/hooks", async (orig) => ({ ...(await orig<typeof import("../../app/shell/hooks")>()), useOnline: () => state.online }));

const { Payments } = await import("../../app/pages/project/payments/Payments");

const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const maybe = <T>(v: T) => ({ known: true as const, value: v });
const inst = (kind: string, amount: string) => ({ kind, amount, dueUpon: "x", dueOn: null, lienWaiver: "none", paid: "0.00", isPaid: maybe(false) });
const schedule = { known: true, id: id(40), number: 1, supersedesId: null, contract: "9250.00", capCheck: "not_checked_mny7_unset", depositRule: null, settingsVersion: "v1", createdAt: "2026-12-01T16:00:00Z", installments: [inst("deposit", "3000.00"), inst("progress", "3000.00"), inst("final", "3250.00")] };
const per = { amount: maybe("3000.00"), paid: "0.00", credited: "0.00", isPaid: maybe(false) };
const summary = { contract: "9250.00", collected: "0.00", pending: "0.00", failed: "0.00", heldByMortgagee: "0.00", refunded: "0.00", reversed: "0.00", simulated: "0.00", invoiced: "0.00", credited: "0.00", receivable: "0.00", outstanding: "9250.00", overpaid: "0.00",
  remainingNotInvoiced: maybe("9250.00"), payout: { known: false, reason: "manual ledger: no payout" }, perInstallment: { deposit: per, progress: per, final: per } };
const invoice = { id: id(10), kind: "invoice", schema: "x", installment: "progress", issuedOn: "2026-12-03", contract: "9250.00", paidToDate: "0.00", dueNow: "3000.00", amount: null, credited: null, number: null, numberUnknownReason: "x", paymentEventId: null, correctsDocumentId: null,
  sha256: "ab".repeat(32), byteSize: 10, createdAt: "2026-12-03T10:00:00Z", pdfUrl: `/api/payment-documents/${id(10)}/pdf` };
const lien = { workDays: [], lastWorkDay: { known: false, reason: "no work day" }, lienDeadline: { known: false, reason: "no work day" }, lienDeadlineLabel: "Lien deadline (provisional)" };
const full = (o: Record<string, unknown> = {}): Body => ({ agreement: { id: AG, state: "executed", executedAt: "2026-12-01T16:00:00Z", refundDueBy: null }, can: { manage: true }, capNotice: "x", schedule, summary,
  events: [], waiting: [], conflicts: [], documents: [invoice], refund: { owed: maybe("0.00"), dueBy: { known: false, reason: "not cancelled" } }, lien, ...o }) as never;
const waitRow = (o: Record<string, unknown> = {}) => ({ inboundId: "in-1", source: "manual", eventId: "e1", mode: "manual", kind: "settled", amount: "2775.00", receivedAt: "2026-11-08T04:58:49.353Z", receivedBy: "u1", conflictsWith: null, reason: "no_schedule", detail: null, ...o });
const who = { userId: "u1", name: "Wren Tester", at: "2026-12-05T18:00:00Z" };
const del = (n: number, o: Partial<DeliveryView> = {}): DeliveryView => ({ id: id(n), purpose: "invoice", channel: "email_carson_mailbox", channelText: "Email, from Carson's mailbox", projectContactId: id(70), contactName: "Pat Example", paymentDocumentId: id(10), status: "handed",
  suppressedReason: null, created: who, approved: who, handed: who, sentAt: null, revision: 4, link: { linkId: id(90), expiresOn: "2026-12-30", revoked: false }, ...o });
const pageData = (payments: unknown, deliveries: DeliveryView[] | string = []): PageData => ({ head, overview: "denied", payments, agreement: { project: { id: JOB }, can: { manage: true }, contacts: [] }, deliveries: typeof deliveries === "string" ? deliveries : { deliveries }, balance: "skipped", levels: null }) as never;
const handRows = (deliveries: DeliveryView[]) => (paymentsBag({ jobId: JOB, role: "owner_admin", data: pageData(full(), deliveries), now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS }) as { pgHandRows: Array<{ what: string; to: string; state: string; line: string; acts: Array<{ label: string }> }> }).pgHandRows.slice(-deliveries.length);
const res = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const page = (data: PageData, role = "owner_admin") => renderToString(createElement(StaticRouter, { location: `/projects/${JOB}/payments` }, createElement(Payments, { office: {}, jobId: JOB, role: role as never, timeZone: "America/Chicago" })));

beforeEach(() => {
  state.online = true;
});

describe("hand-over follow-ups on an electronic hand-over (was DeliveriesLog's Mark sent now, It was sent earlier, Mark failed and Revoke the link)", () => {
  it("are offered to the person who can manage, on an electronic hand-over of a money paper still handed (and Revoke on a live link), and on nothing else", () => {
    const rows = [
      del(1),
      del(2, { channel: "sms_carson_phone", link: null }),
      del(3, { channel: "in_person", link: null }),
      del(4, { status: "sent", sentAt: "2026-12-05T19:00:00Z" }),
      del(5, { status: "sent", link: { linkId: id(91), expiresOn: null, revoked: true } }),
      del(6, { purpose: "executed_copy" as never }),
      del(7, { status: "draft", link: null }),
    ];
    expect(followUps(rows, true).map((x) => [x.d.id, x.outcome, x.revoke])).toEqual([[id(1), true, true], [id(2), true, false], [id(4), false, true]]);
    expect(followUps(rows, false)).toEqual([]);
  });

  it("send the old page's bodies to the same routes: sent now leaves the time to the server, a typed time is sent as given, failed and revoke carry their reason", async () => {
    const calls: Array<[string, unknown]> = [];
    const f = (async (url: string, init: RequestInit) => (calls.push([`${init.method} ${url}`, JSON.parse(String(init.body))]), res(200, { delivery: {} }))) as unknown as typeof fetch;
    const d = del(1);
    expect(await runFollowStep(f, d, { step: "sent" })).toMatchObject({ done: true, notice: "Marked sent." });
    await runFollowStep(f, d, { step: "sent", sentAt: "2026-12-05T19:30:00.000Z" });
    expect(await runFollowStep(f, d, { step: "failed", reason: "bounced" })).toMatchObject({ done: true, notice: "Marked failed." });
    expect(await runFollowStep(f, d, { step: "revoke", reason: "wrong person" })).toMatchObject({ done: true, notice: "Link revoked" });
    expect(calls).toEqual([
      [`POST /api/deliveries/${id(1)}/outcome`, { outcome: "sent", revision: 4 }],
      [`POST /api/deliveries/${id(1)}/outcome`, { outcome: "sent", sentAt: "2026-12-05T19:30:00.000Z", revision: 4 }],
      [`POST /api/deliveries/${id(1)}/outcome`, { outcome: "failed", reason: "bounced", revision: 4 }],
      [`POST /api/links/${id(90)}/revoke`, { reason: "wrong person" }],
    ]);
  });

  it("read a typed sending time in Central time, and refuse one that does not exist or happens twice", () => {
    expect(zonedToIso("2026-12-05T13:30", "America/Chicago")).toBe("2026-12-05T19:30:00.000Z");
    expect(zonedToIso("2026-07-05T13:30:15", "America/Chicago")).toBe("2026-07-05T18:30:15.000Z");
    expect(() => zonedToIso("2026-03-08T02:30", "America/Chicago")).toThrow("does not exist");
    expect(() => zonedToIso("2026-11-01T01:30", "America/Chicago")).toThrow("happens twice");
    expect(() => zonedToIso("", "America/Chicago")).toThrow("Enter the day and time.");
  });

  it("show the server's own words for a refusal, say a lost or unreadable reply may or may not have been saved, and ask for a re-read", async () => {
    const refused = await runFollowStep((async () => res(409, { error: "stale_revision", message: "This record changed since you read it; it is now at revision 5." })) as unknown as typeof fetch, del(1), { step: "sent" });
    expect(refused).toMatchObject({ done: false, msg: "This record changed since you read it; it is now at revision 5.", reload: true });
    const lost = await runFollowStep((async () => { throw new TypeError("network"); }) as unknown as typeof fetch, del(1), { step: "sent" });
    expect(lost).toMatchObject({ done: false, msg: "The connection dropped, so it may or may not have been saved. Try again: it will not be recorded twice.", reload: true });
    const unreadable = await runFollowStep((async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch, del(1), { step: "revoke", reason: "x" });
    expect(unreadable).toMatchObject({ done: false, msg: expect.stringContaining("may or may not have been saved"), reload: true });
  });

  it("the row's line says Handed (with who and when) for an electronic hand-over and Handed in person only for an in-person one; Approve stays, and Mark handed stays for an in-person row only (round 2)", () => {
    const [mail, person, draft, queued] = handRows([del(1), del(2, { channel: "in_person", link: null, sentAt: "2026-12-05T18:00:00Z" }), del(3, { status: "draft", handed: null }), del(4, { status: "queued", handed: null })]);
    expect(mail!.line).toMatch(/^Handed over by Wren Tester, \S/);
    expect(mail!.line).not.toContain("in person");
    expect(person!.line).toMatch(/^Handed in person by Wren Tester, \S/);
    expect([mail!.state, person!.state]).toEqual(["Handed", "Handed"]);
    expect(mail!.acts).toEqual([]);
    expect(draft!.acts.map((a) => a.label)).toEqual(["Approve"]);
    expect(queued!.acts.map((a) => a.label)).toEqual(["Hand off"]);
  });

  it("round 2: a sent electronic row reads Sent <time> (and who confirmed), a handed one awaits confirmation, a failed one gives its reason, and a queued electronic one points to Send by email or text instead of Mark handed", () => {
    const [sent, confirmed, handed, failed, failedNone, qMail, qPerson] = handRows([
      del(1, { status: "sent", sentAt: "2026-12-06T18:00:00Z" }), del(2, { status: "sent", sentAt: "2026-12-06T18:00:00Z", outcome: { userId: "u2", name: "Sam Admin", at: "2026-12-06T19:00:00Z" } }), del(3),
      del(4, { status: "failed", failedReason: "mailbox full" }), del(5, { status: "failed" }),
      del(6, { status: "queued", handed: null }), del(7, { status: "queued", handed: null, channel: "in_person", link: null }),
    ]);
    expect(sent!.line).toMatch(/^Sent to the customer, \S/);
    expect(sent!.line).not.toContain("confirmed by");
    expect(confirmed!.line).toMatch(/^Sent to the customer, .+, confirmed by Sam Admin\. Link works until the end of Dec 30, 2026$/);
    expect(handed!.line).toMatch(/^Handed over by Wren Tester, .+\. Awaiting your confirmation\. Link works until the end of Dec 30, 2026$/);
    expect(failed!.line).toBe("Failed to send: mailbox full. Link works until the end of Dec 30, 2026");
    expect(failedNone!.line).toBe("Failed to send: unknown. Link works until the end of Dec 30, 2026");
    expect(qMail!.acts.map((a) => a.label)).toEqual(["Hand off"]);
    expect(qMail!.line).toMatch(/^Approved by Wren Tester, .+\. Link works until the end of Dec 30, 2026$/);
    expect(qMail!.line).not.toContain("Send by email");
    expect(qPerson!.acts.map((a) => a.label)).toEqual(["Mark handed"]);
    expect(qPerson!.line).not.toContain("Send by email");
  });

  it("round 3: a hand-over with a link says the link's state (live until the end of its day, or revoked), one with no link says nothing about one, and a missing time never leaves an empty slot", () => {
    const [live, revoked, none, person, noTime, noTimeBy, queuedNoLink] = handRows([
      del(1, { status: "sent", sentAt: "2026-12-06T18:00:00Z" }), del(2, { status: "sent", sentAt: "2026-12-06T18:00:00Z", link: { linkId: id(91), expiresOn: null, revoked: true } }),
      del(3, { status: "sent", sentAt: "2026-12-06T18:00:00Z", link: null }),
      del(4, { channel: "in_person", status: "sent", sentAt: "2026-12-05T18:00:00Z" }),
      del(5, { status: "sent", sentAt: null, handed: null }), del(6, { status: "sent", sentAt: null, handed: null, outcome: { userId: "u2", name: "Sam Admin", at: "2026-12-06T19:00:00Z" } }),
      del(7, { status: "queued", handed: null, link: null }),
    ]);
    expect(live!.line).toMatch(/\. Link works until the end of Dec 30, 2026$/);
    expect(revoked!.line).toMatch(/\. Link revoked$/);
    expect(revoked!.line).not.toContain("Link works");
    expect(none!.line).not.toContain("Link");
    expect(person!.line).toMatch(/^Handed in person by Wren Tester, .+\. Link works until the end of Dec 30, 2026$/);
    expect(noTime!.line).toBe("Sent to the customer, time not recorded. Link works until the end of Dec 30, 2026");
    expect(noTimeBy!.line).toBe("Sent to the customer, time not recorded, confirmed by Sam Admin. Link works until the end of Dec 30, 2026");
    expect([noTime!.line, noTimeBy!.line].join("|")).not.toContain(", ,");
    expect(queuedNoLink!.line).toMatch(/^Approved by Wren Tester, [^.]+$/);
    expect(queuedNoLink!.line).not.toContain("Send by email");
  });

  it("review: a link whose last day is before today says it expired, never that it works; today and a later day say it works until the end of that day; revoked stays revoked", () => {
    // The helper's clock is 2026-12-10 16:00Z (Dec 10 in Sioux Falls).
    const link = (expiresOn: string, revoked = false) => ({ linkId: id(91), expiresOn, revoked });
    const [past, today, future, revoked] = handRows([
      del(1, { status: "sent", sentAt: "2026-12-06T18:00:00Z", link: link("2026-12-09") }), del(2, { status: "sent", sentAt: "2026-12-06T18:00:00Z", link: link("2026-12-10") }),
      del(3, { status: "sent", sentAt: "2026-12-06T18:00:00Z", link: link("2026-12-11") }), del(4, { status: "sent", sentAt: "2026-12-06T18:00:00Z", link: link("2026-12-09", true) }),
    ]);
    expect(past!.line).toMatch(/\. Link expired at the end of Dec 9, 2026$/);
    expect(past!.line).not.toContain("works");
    expect(today!.line).toMatch(/\. Link works until the end of Dec 10, 2026$/);
    expect(future!.line).toMatch(/\. Link works until the end of Dec 11, 2026$/);
    expect(revoked!.line).toMatch(/\. Link revoked$/);
    expect(revoked!.line).not.toContain("expired");
  });

  it("the page draws them (page-owned) for the Owner or an Admin on a handed email hand-over, and none for a hand-over in person, a manager who cannot manage or a sent one with no live link", () => {
    state.data = pageData(full(), [del(1)]);
    const html = page(state.data as PageData);
    expect(html).toContain('data-testid="delivery-followups"');
    for (const w of ["Mark sent now", "It was sent earlier", "Mark failed", "Revoke the link"]) expect(html, w).toContain(w);
    expect(html).toContain("Progress invoice · Pat Example");
    state.data = pageData(full(), [del(2, { channel: "in_person", link: null }), del(3, { status: "sent", link: { linkId: id(91), expiresOn: null, revoked: true } })]);
    expect(page(state.data as PageData)).not.toContain("delivery-followups");
    state.data = pageData(full({ can: { manage: false } }), [del(1)]);
    expect(page(state.data as PageData)).not.toContain("delivery-followups");
    state.data = pageData(full(), [del(4, { status: "sent", sentAt: "2026-12-05T19:00:00Z" })]);
    const sent = page(state.data as PageData);
    expect(sent).not.toContain("Mark sent now");
    expect(sent).toContain("Revoke the link");
  });
});

describe("the Record-payment tender is optional (the server and the old form take it so)", () => {
  const env = (f: Record<string, string>): Env => ({ ui: { sheet: "pay", f, creditFor: "" } as never, p: full() as never, a: { project: { id: JOB }, can: { manage: true }, contacts: [] } as never, deliveries: [], today: "2026-12-10", key: "k1" });
  const base = { what: "settled", inst: "Deposit", amt: "100.00", payer: "Homeowner", date: "2026-12-09" };
  it("plans with no tender (none sent) and with one (trimmed)", () => {
    const none = planSheet(env(base));
    expect(none).toMatchObject({ ok: true, path: `/api/agreements/${AG}/payments` });
    expect(none.ok && "tender" in none.body).toBe(false);
    expect(planSheet(env({ ...base, tender: " check " }))).toMatchObject({ ok: true, body: { tender: "check" } });
  });
});

describe("the page's loading and unavailable states", () => {
  it("while the payments are read the page says so and shows no alert", () => {
    state.data = { ...LOADING, head };
    const html = page(state.data as PageData);
    expect(html).toContain("Loading the payments…");
    expect(html).not.toContain("cannot be shown right now");
  });
  it("a read that failed says the payments cannot be shown (not that there are none) and offers Retry; a loaded page says neither", () => {
    for (const bad of [pageData("unavailable"), { ...pageData(full()), deliveries: "unavailable" }]) {
      state.data = bad;
      const html = page(state.data as PageData);
      expect(html).toContain("The payments cannot be shown right now. That is not the same as none.");
      expect(html).toMatch(/<button[^>]*>Retry<\/button>/);
      expect(html).not.toContain("Loading the payments");
    }
    state.data = pageData(full());
    const ok = page(state.data as PageData);
    expect(ok).not.toContain("cannot be shown right now");
    expect(ok).not.toContain("Loading the payments");
  });
});

describe("the Resume panel", () => {
  const panel = (payments: unknown, role = "owner_admin") => {
    state.data = role === "owner_admin" ? pageData(payments) : { ...pageData("skipped"), agreement: "skipped", deliveries: "skipped", balance: "denied" };
    return page(state.data as PageData, role);
  };
  it("is drawn for the Owner or an Admin with a waiting entry that can still move, with its button", () => {
    const html = panel(full({ waiting: [waitRow()] }));
    expect(html).toContain('data-testid="resume-panel"');
    expect(html).toMatch(/<button[^>]*>Try the waiting entries again<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Try the waiting entries again/);
  });
  it("is held while offline", () => {
    state.online = false;
    expect(panel(full({ waiting: [waitRow()] }))).toMatch(/<button[^>]*disabled=""[^>]*>Try the waiting entries again<\/button>/);
  });
  it("is absent for a refused-only entry, for a person who cannot manage and for any other role", () => {
    expect(panel(full({ waiting: [waitRow({ reason: "exceeds_settled" })] }))).not.toContain("resume-panel");
    expect(panel(full({ waiting: [waitRow()], can: { manage: false } }))).not.toContain("resume-panel");
    expect(panel(full({ waiting: [waitRow()] }), "project_manager")).not.toContain("resume-panel");
    expect(panel(full())).not.toContain("resume-panel");
  });
  it("says a 2xx with no readable body is unknown (may or may not have been saved), never Applied", async () => {
    const rows = [{ inboundId: "in-1", label: "Payment · $3,000.00" }];
    for (const body of ["", "null", "<html>"]) {
      const lines = await runResume((async () => new Response(body, { status: 200 })) as unknown as typeof fetch, rows);
      expect(lines, body).toEqual(["Payment · $3,000.00 · The server did not give a readable answer, so it may or may not have been saved. Try again: it will not be recorded twice."]);
    }
    expect(await runResume((async () => res(200, { status: "applied" })) as unknown as typeof fetch, rows)).toEqual(["Payment · $3,000.00 · Applied"]);
  });
});

describe("Hand off on a queued electronic hand-over (A34d2 done gate: the stuck row)", () => {
  const calls: string[] = [];
  const f = (r: Response | Error) => async (u: string, init?: RequestInit) => {
    calls.push(`${init?.method} ${u}`);
    if (r instanceof Error) throw r;
    return r.clone();
  };
  const row = { id: id(1), contactName: "Pat Example" };

  it("a queued electronic row offers Hand off to the person who can manage, and no one else; an in-person queued row keeps Mark handed", () => {
    const rows = handRows([del(1, { status: "queued", handed: null, link: null }), del(2, { status: "queued", channel: "sms_carson_phone", handed: null, link: null }), del(3, { status: "queued", channel: "in_person", handed: null, link: null })]).filter((r) => r.state === "Approved");
    expect(rows.map((r) => r.acts.map((a) => a.label))).toEqual([["Hand off"], ["Hand off"], ["Mark handed"]]);
    for (const r of rows) expect(r.line).not.toContain("Send by email");
    const calls2: string[] = [];
    const bag = paymentsBag({ jobId: JOB, role: "owner_admin", data: pageData(full(), [del(1, { status: "queued", handed: null, link: null })]), now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: { ...NO_ACTIONS, handOff: (d) => calls2.push(d) } }) as { pgHandRows: Array<{ state: string; acts: Array<{ go: () => void }> }> };
    bag.pgHandRows.find((r) => r.state === "Approved")!.acts[0]!.go();
    expect(calls2).toEqual([id(1)]);
    const none = paymentsBag({ jobId: JOB, role: "owner_admin", data: { ...pageData(full(), [del(1, { status: "queued", handed: null, link: null })]), payments: full({ can: { manage: false } }) }, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS }) as { pgHandRows: Array<{ state: string; acts: unknown[] }> };
    expect(none.pgHandRows.filter((r) => r.state === "Approved").map((r) => r.acts)).toEqual([[]]);
  });

  it("a handed row returns its address once, for the links panel; the call is the one handoff route", async () => {
    calls.length = 0;
    const o = await handOffQueued(f(res(200, { status: "handed", uri: "mailto:pat@example.test?subject=x", message: "m" })), row);
    expect(calls).toEqual([`POST /api/deliveries/${id(1)}/handoff`]);
    expect(o.done).toBe(true);
    expect(o.link).toMatchObject({ name: "Pat Example", uri: "mailto:pat@example.test?subject=x" });
    expect(o.notice).toBe("Handed over to Pat Example. Open the link to send it from your own app.");
  });

  it("a suppressed row says the server's reason in the page's words, and a reason it has no words for reads as the check stopping it, never the code", async () => {
    const a = await handOffQueued(f(res(200, { status: "suppressed", reason: "opted_out" })), row);
    expect(a).toMatchObject({ done: false, reload: true, msg: "Not handed over to Pat Example: the customer opted out." });
    expect(a.link).toBeUndefined();
    const b = await handOffQueued(f(res(200, { status: "suppressed", reason: "brand_new_code" })), row);
    expect(b.msg).toBe("Not handed over to Pat Example: the pre-send check stopped it.");
    expect(b.msg).not.toContain("brand_new_code");
  });

  it("a lost or unreadable reply says A34c's sentence and reloads; a refusal shows the server's sentence; a 2xx with no address is a failed send", async () => {
    const lost = "The connection dropped, so the hand-over may or may not have moved. The page reloads to show where it stands.";
    expect(await handOffQueued(f(new Error("offline")), row)).toMatchObject({ done: false, reload: true, msg: lost });
    expect(await handOffQueued(f(new Response("<html>", { status: 502 })), row)).toMatchObject({ done: false, reload: true, msg: lost });
    expect(await handOffQueued(f(res(409, { message: "Revision moved." })), row)).toMatchObject({ done: false, reload: true, msg: "Revision moved." });
    const none = await handOffQueued(f(res(200, { status: "handed" })), row);
    expect(none).toMatchObject({ done: false, reload: true });
    expect(none.link).toBeUndefined();
    expect(none.msg).toBe("Not handed over to Pat Example: the send failed. Open the hand-over to see why.");
  });
});
