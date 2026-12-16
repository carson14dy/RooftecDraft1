import { describe, expect, it, vi } from "vitest";

import { type ContactEditUi, leadBag, NO_ACTIONS, NO_UI, type LeadHead, type MayV } from "../../app/pages/project/lead/bag";
import * as W from "../../app/pages/project/lead/writes";

// Owner reach: the Lead page edits the primary contact (name, phone, email). A request carries only what changed, each with the revision read; a changed or added
// phone or email starts with no consent (the server's rule, tests/integration/owner-reach-lead-contact.test.ts). Synthetic data only.
type Call = { method: string; path: string; body: any };
function fake(...answers: Array<{ status?: number; body?: unknown } | "offline">) {
  const calls: Call[] = [];
  let n = 0;
  const f = (async (path: string, init: RequestInit) => {
    calls.push({ method: init.method ?? "GET", path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const a = answers[Math.min(n++, answers.length - 1)] ?? { status: 200, body: {} };
    if (a === "offline") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const ALL: MayV = { manage: true, consent: true, leadType: true, language: true, historyConfirm: true, movePin: true, dnc: true, logCall: true, bookVisit: true };
const NONE: MayV = { manage: false, consent: false, leadType: false, language: false, historyConfirm: false, movePin: false, dnc: false, logCall: false, bookVisit: false };
const owner: W.Gate = { may: ALL, viewing: false, role: "owner_admin" };
const JOB = "22222222-2222-2222-2222-222222222222";
const cur = { name: "Mara Quill", revision: 4, phone: { revision: 2 }, email: { revision: 3 }, phoneValue: "(605) 555-0100", emailValue: "mara@example.com" };
const same = { name: "Mara Quill", phone: "(605) 555-0100", email: "mara@example.com" };

describe("editContact", () => {
  it("sends nothing while viewing as someone else, or to a role without the consent right", async () => {
    const { f, calls } = fake();
    expect((await W.editContact(f, { ...owner, viewing: true }, JOB, cur, { ...same, name: "New Name" })).ok).toBe(false);
    expect((await W.editContact(f, { may: NONE, viewing: false, role: "estimator" }, JOB, cur, { ...same, name: "New Name" })).ok).toBe(false);
    expect(calls).toEqual([]);
  });
  it("sends only what changed, with the revision of each row read", async () => {
    const { f, calls } = fake({ body: { consentReset: ["phone"] } });
    const r = await W.editContact(f, owner, JOB, cur, { name: "Mara Quill-Hale", phone: "605-555-0199", email: "MARA@example.com" });
    expect(r.ok).toBe(true);
    expect(calls).toEqual([{ method: "POST", path: `/api/projects/${JOB}/contact`, body: { name: "Mara Quill-Hale", revision: 4, phone: "605-555-0199", phoneRevision: 2, email: "MARA@example.com", emailRevision: 3 } }]);
    const only = fake({ body: { consentReset: [] } });
    await W.editContact(only.f, owner, JOB, cur, { ...same, name: "Only Name" });
    expect(only.calls[0]!.body).toEqual({ name: "Only Name", revision: 4 });
  });
  it("adds a missing email without a revision, and sends nothing when nothing changed", async () => {
    const { f, calls } = fake({ body: { consentReset: ["email"] } });
    await W.editContact(f, owner, JOB, { ...cur, email: null, emailValue: "" }, { ...same, email: "new@example.com" });
    expect(calls[0]!.body).toEqual({ email: "new@example.com" });
    const none = fake();
    const r = await W.editContact(none.f, owner, JOB, cur, same);
    expect(r).toEqual({ ok: true, body: { consentReset: [] } });
    expect(none.calls).toEqual([]);
  });
  it("refuses an empty name and a bad phone or email before sending; clearing one that is on file is allowed (Gates 3: the server warns)", async () => {
    const { f, calls } = fake();
    expect(W.contactProblems({ ...same, name: " " }, { phone: true, email: true })).toEqual({ name: "Enter the name." });
    expect(Object.keys(W.contactProblems({ ...same, phone: "12345", email: "nope" }, { phone: true, email: true })).sort()).toEqual(["email", "phone"]);
    expect(W.contactProblems({ ...same, phone: "", email: "" }, { phone: true, email: true })).toEqual({});
    expect((await W.editContact(f, owner, JOB, cur, { ...same, phone: "12345" })).ok).toBe(false);
    expect(calls).toEqual([]);
  });
  it("sends an emptied phone as an empty string with its revision, carries the server's warning to the page, and resends with the fingerprint", async () => {
    const warning = { key: "contact.clear_value", text: "Clearing the phone number also clears its consent.", values: {}, fingerprint: "a".repeat(64), acknowledged: null };
    const ask = fake({ status: 409, body: { error: "acknowledge_required", message: warning.text, warnings: [warning] } });
    const r = await W.editContact(ask.f, owner, JOB, cur, { ...same, phone: "" });
    expect(ask.calls[0]!.body).toEqual({ phone: "", phoneRevision: 2 });
    expect(r).toMatchObject({ ok: false, status: 409, code: "acknowledge_required", warnings: [{ key: "contact.clear_value", fingerprint: warning.fingerprint }] });
    expect(W.isStale(r)).toBe(false);
    const again = fake({ body: { consentReset: ["phone"] } });
    expect((await W.editContact(again.f, owner, JOB, cur, { ...same, phone: "" }, [warning.fingerprint])).ok).toBe(true);
    expect(again.calls[0]!.body).toEqual({ phone: "", phoneRevision: 2, acknowledge: [warning.fingerprint] });
    // nothing on file and nothing typed: nothing to send
    const none = fake();
    await W.editContact(none.f, owner, JOB, { ...cur, phone: null, phoneValue: "" }, { ...same, phone: "" });
    expect(none.calls).toEqual([]);
  });
  it("reads a 409 stale_revision as the stale alert and a refusal as the server's sentence", async () => {
    const stale = await W.editContact(fake({ status: 409, body: { error: "stale_revision", message: "x" } }).f, owner, JOB, cur, { ...same, name: "N" });
    expect(W.isStale(stale)).toBe(true);
    const no = await W.editContact(fake({ status: 409, body: { error: "no_contact", message: "This lead has no customer on file to edit." } }).f, owner, JOB, cur, { ...same, name: "N" });
    expect(no).toMatchObject({ ok: false, message: "This lead has no customer on file to edit." });
    expect(W.isStale(no)).toBe(false);
    expect(await W.editContact(fake("offline").f, owner, JOB, cur, { ...same, name: "N" })).toMatchObject({ ok: false, code: "offline" });
  });
});

describe("the customer block's edit form in the bag", () => {
  const head = (may: MayV): LeadHead =>
    ({
      id: JOB, jobNumber: "P-1001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls",
      sales_language: "en", inquiry_received_at: "2026-12-01T16:00:00.000Z", first_contact_at: null, retirement_reason: null, may, mayText: true,
      contacts: [{ id: "c1", name: "Mara Quill", role: null, is_primary: true, revision: 4, points: [{ id: "p1", kind: "phone", value: "(605) 555-0100", call: false, text: false, email: false, mayText: false, consentRecordedAt: null, revision: 2 }] }],
      calls: [], appointments: [], salesLanguageHistory: [],
    }) as unknown as LeadHead;
  const ui = (over: Partial<ContactEditUi> = {}): ContactEditUi => ({ open: false, F: { name: "", phone: "", email: "" }, E: {}, staleText: "", setField: vi.fn(), go: vi.fn(), cancel: vi.fn(), save: vi.fn(), reload: vi.fn(), keep: vi.fn(), ...over });
  const bag = (may: MayV, role: "owner_admin" | "project_manager", edit?: ContactEditUi, offline = false) =>
    leadBag({ jobId: JOB, role, data: { head: head(may), step: { id: "leads", label: "Leads" }, levels: null, assignedToMe: null }, now: new Date("2026-12-10T16:00:00Z"), offline, ui: NO_UI, act: NO_ACTIONS, edit }) as any;

  it("offers Edit to the Owner and a true read-only line to everyone else", () => {
    expect(bag(ALL, "owner_admin", ui()).pgCu).toMatchObject({ canEdit: true, editing: false, readOnly: false });
    const pm = bag(NONE, "project_manager", ui());
    expect(pm.pgCu).toMatchObject({ canEdit: false, editing: false, readOnly: true, readT: "The Owner changes these." });
    expect(JSON.stringify(pm.pgCu)).not.toContain("not built yet");
  });
  it("opens the form with what is typed, shows its errors, and presses Save only when online", () => {
    const edit = ui({ open: true, F: { name: "Mara Quill", phone: "", email: "" }, E: { phone: "Enter a 10-digit phone, like (605) 555-0129." } });
    const b = bag(ALL, "owner_admin", edit);
    expect(b.pgCu).toMatchObject({ canEdit: false, editing: true });
    expect(b.pgEf).toEqual(edit.F);
    expect(b.pgEfBad).toEqual({ name: "false", phone: "true", email: "false" });
    b.pgEfIn.phone({ target: { value: "605" } });
    expect(edit.setField).toHaveBeenCalledWith("phone", "605");
    b.pgEditSave();
    expect(edit.save).toHaveBeenCalledTimes(1);
    const off = ui({ open: true });
    const o = bag(ALL, "owner_admin", off, true);
    o.pgEditSave();
    expect(off.save).not.toHaveBeenCalled();
    expect(o.pgEdOffOn).toBe(true);
  });
  it("shows the stale alert with its sentence, and never opens for a role without the right", () => {
    expect(bag(ALL, "owner_admin", ui({ open: true, staleText: "This changed since you opened it." })).pgEdStale).toBe(true);
    const e = ui({ open: true });
    expect(bag(NONE, "project_manager", e).pgCu).toMatchObject({ editing: false, canEdit: false });
    bag(NONE, "project_manager", e).pgEditGo();
    expect(e.go).not.toHaveBeenCalled();
  });
});
