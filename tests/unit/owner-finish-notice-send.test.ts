import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { agreementBag, type AgreementInput, NO_ACTIONS, NO_UI } from "../../app/pages/project/agreement/bag";
import type { AgreementPage, PageData } from "../../app/pages/project/agreement/data";
import { planSend, type SendForm } from "../../app/pages/project/agreement/save";
import { Page } from "../../app/ui/generated/_pages/Project-Agreement";

// Owner-finish: the stored notice of cancellation sent on its own, from the Agreement tab's document list. The notice row alone gets "Send…", for the
// Owner or an Admin, on an executed agreement with a stored notice; the send panel then queues purpose cancellation_notice. Synthetic data only.
const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SHA = "ab12cd34" + "0".repeat(56);
const NSHA = "cd34ef56" + "0".repeat(56);
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const overview = { step: { id: "agreement", label: "Agreement", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Collect", on: "2026-12-20" } }, sections: [], funding: "cash" } as never;
const LEVELS: Record<string, string> = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full", pipeline: "full", settings: "full" };
const company = { companyPhone: "605-555-0100", legalName: "Dash Test Roofing LLC", legalAddress: "1 Test Way, Sioux Falls, SD", cityLicenseNo: "CL-1", exciseLicenseNo: "EX-1", notSet: [], timeZone: "America/Chicago", timeZoneMatches: true };
const contact = (n: number, name: string) => ({ projectContactId: id(60 + n), contactId: id(70 + n), role: "owner", name, eRecords: { sms: null, email: null }, points: [{ id: id(80 + n), kind: "email", masked: "w***@dash.test", consent: true }] });
const signer = (n: number) => ({ projectContactId: id(60 + n), contactId: id(70 + n), name: n === 1 ? "Wren Example" : "Sam Example", relationship: "owner", position: n, delivered: true, signed: true, simulatedOnly: false, acknowledged: true, executedCopy: null, executedCopyDelivered: false });
const DOCS = [
  { kind: "contract", sha256: SHA, short: "ab12cd34", url: `/api/agreements/${AG}/documents/contract.pdf` },
  { kind: "notice", sha256: NSHA, short: "cd34ef56", url: `/api/agreements/${AG}/documents/notice.pdf` },
];
const agreement = (o: Record<string, unknown> = {}) => ({
  id: AG, versionId: id(40), versionNumber: 2, version: { id: id(40), number: 2, total: { known: true, value: "9250.00" }, validUntil: { known: true, value: "2026-12-30" } }, state: "executed", shown: "executed", revision: 4,
  paperOfRecord: "rooftec_pdf", ownerCheck: null, stormAnswer: "no", insuranceAnswer: "no", warnings: [],
  rulesPack: { version: "synthetic-1", counsel: "pending", sha256: SHA, current: true, line: "Rules pack vsynthetic-1 - pending counsel" }, timeZone: "America/Chicago", hashes: { quote: SHA, contract: SHA, notice: NSHA },
  documents: DOCS, approved: { by: "u1", name: "Wren Tester", at: "Thu Dec 3, 4:05 pm" }, signers: [signer(1), signer(2)], signatures: [],
  oralNotice: null, executed: { at: "Fri Dec 4, 2:10 pm", by: "u1", name: "Wren Tester" }, clocks: { started: false, note: "x" }, hold: { status: "held", reasons: [], reasonText: [], canOverride: false, released: null },
  executeCheck: { ok: true }, gate: { practice: false }, notices: { kinds: ["door_to_door_notice"], stormBecause: null }, salesLanguage: "en", paper: [], refund: null, cancellation: null, voided: null, ...o,
});
const read = (can: Record<string, boolean>, ag: Record<string, unknown>): AgreementPage =>
  ({
    project: { id: JOB, addressLine: "700 Dash Test Ave", unit: null, city: "Sioux Falls" }, can: { manage: true, send: true, payment: true, attach: true, ...can }, salesLanguage: "en", rulesPack: { version: "synthetic-1", counsel: "pending", line: "x", sha256: SHA },
    company, eligibleVersions: [], contacts: [contact(1, "Wren Example"), contact(2, "Sam Example")], members: [{ userId: "u1", name: "Wren Tester" }], today: "2026-12-10", agreement: ag, history: [], orderGate: { allowed: false, releaseAt: "x", reasons: [] }, payments: null,
  }) as never;
const delivery = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(200 + n), purpose: "cancellation_notice", channel: "email_carson_mailbox", channelText: "Email from Carson's mailbox", mode: "manual", simulated: false, projectContactId: id(61), contactName: "Wren Example", recipient: "w***@dash.test",
  versionId: id(40), agreementId: AG, files: [{ kind: "notice", sha256: NSHA }], status: "queued", suppressedReason: null, failedReason: null, message: null, link: null,
  created: { userId: "u1", name: "Wren Tester", at: "2026-12-10T10:00:00Z" }, approved: null, handed: null, sentAt: null, outcome: null, revision: 2, ...over,
});
const data = (p: AgreementPage, dels: unknown[] = []): PageData => ({ head, overview, agreement: p, company: "skipped", deliveries: { deliveries: dels }, levels: LEVELS } as never);
const bagOf = (d: PageData, over: Partial<AgreementInput> = {}) => agreementBag({ jobId: JOB, role: "owner_admin", data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over });
type Row = { label: string; sendOn: boolean; send: () => void; sendAria: string; sent: string };
const rows = (b: Record<string, unknown>) => b.pgDocs as Row[];
const GC = { manage: false, send: false, payment: false, attach: false };

describe("the notice row's Send", () => {
  it("is on for the notice row only, for the Owner or an Admin, on an executed agreement, and opens the panel for the notice", () => {
    const openSend = vi.fn();
    const r = rows(bagOf(data(read({}, agreement())), { act: { ...NO_ACTIONS, openSend } }));
    expect(r.map((x) => [x.label, x.sendOn])).toEqual([["Contract", false], ["Notice of cancellation (two copies)", true]]);
    expect(r[1]!.sendAria).toBe("Send the door-to-door notice of cancellation");
    r[1]!.send();
    expect(openSend).toHaveBeenCalledWith("cancellation_notice");
  });

  it("draws one Send button, on the notice row, in the generated board", () => {
    const out = renderToStaticMarkup(Page(bagOf(data(read({}, agreement()))) as never));
    expect(out.match(/aria-label="Send the door-to-door notice of cancellation"/g)).toHaveLength(1);
  });

  it("is off before signing, once cancelled or voided, with no stored notice, and for a role that does not send", () => {
    for (const state of ["approved", "cancelled", "voided"]) expect(rows(bagOf(data(read({}, agreement({ state, shown: state })))))?.some((x) => x.sendOn) ?? false).toBe(false);
    expect(rows(bagOf(data(read({}, agreement({ documents: [DOCS[0]] })))))?.some((x) => x.sendOn)).toBe(false);
    expect(rows(bagOf(data(read(GC, agreement())), { role: "estimator" })).some((x) => x.sendOn)).toBe(false);
    expect(rows(bagOf(data(read(GC, agreement())), { role: "general_contractor" })).some((x) => x.sendOn)).toBe(false);
    expect(rows(bagOf(data(read({ send: false, handover: true }, agreement())), { role: "project_manager" })).some((x) => x.sendOn)).toBe(false);
  });

  it("says how the latest send of the notice stands", () => {
    const r = rows(bagOf(data(read({}, agreement()), [delivery(1, { status: "sent" }), delivery(2, { status: "suppressed", created: { userId: "u1", name: "Wren Tester", at: "2026-12-11T10:00:00Z" } })])));
    expect(r[1]!.sent).toBe("Notice send to Wren Example: suppressed: no reason recorded");
    expect(r[0]!.sent).toBe("");
    // Only a send that happened says "sent".
    const sent = rows(bagOf(data(read({}, agreement()), [delivery(1, { status: "sent" })])));
    expect(sent[1]!.sent).toBe("Notice sent on its own to Wren Example");
    expect(rows(bagOf(data(read({}, agreement()), [delivery(1, { status: "queued" })])))[1]!.sent).not.toMatch(/sent/i);
  });

  it("lists the notice delivery in the log with its own name", () => {
    const b = bagOf(data(read({}, agreement()), [delivery(1)]));
    expect((b.pgDels as Array<{ label: string }>)[0]!.label).toBe("Notice of cancellation to Wren Example");
  });
});

describe("the Send panel's plan for the notice", () => {
  const form = (over: Partial<SendForm> = {}): SendForm => ({ purpose: "cancellation_notice", channels: { [id(61)]: "in_person", [id(62)]: "none" }, points: {}, mode: "manual", day: "", ...over });
  const plan = (f: SendForm, state = "executed") => planSend({ form: f, page: read({}, agreement({ state })), today: "2026-12-10", key: "k-1" });

  it("queues the notice on an executed agreement, bound to the agreement and its version", () => {
    expect(plan(form())).toMatchObject({ ok: true, request: { path: "/api/deliveries", body: { idempotencyKey: "k-1", purpose: "cancellation_notice", versionId: id(40), agreementId: AG, mode: "manual", recipients: [{ projectContactId: id(61), channel: "in_person" }] } } });
  });

  it("an electronic send needs the typed day, and the quote's valid-until day caps nothing", () => {
    const f = form({ channels: { [id(61)]: "email_carson_mailbox", [id(62)]: "none" } });
    expect(plan(f)).toMatchObject({ ok: false, err: { day: expect.any(String) } });
    expect(plan({ ...f, day: "Dec 31" })).toMatchObject({ ok: true, request: { body: { linkExpiresOn: "2026-12-31" } } });
  });

  it("is refused before signing and is never a practice send", () => {
    expect(plan(form(), "approved")).toMatchObject({ ok: false });
    expect(plan(form({ mode: "simulated" }))).toMatchObject({ ok: false });
    // The agreement send is unchanged: an executed agreement is not sent for signing.
    expect(plan(form({ purpose: "agreement" }))).toMatchObject({ ok: false });
  });
});
