import { describe, expect, it } from "vitest";

import type { AgreementPage, CompanyBody } from "../../app/pages/project/agreement/data";
import { type Env, type FileLike, parseWhen, planSheet, runPreview, runSheet } from "../../app/pages/project/agreement/save";

// A33c2: the sheets' bodies, by the routes the old screen used. Synthetic data only. `fetch` is injected, so nothing here touches a network.
const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SHA_C = "c".repeat(64);
const SHA_N = "d".repeat(64);
const contact = (n: number, name: string, role = "owner") => ({
  projectContactId: id(60 + n), contactId: id(70 + n), role, name, eRecords: { sms: null, email: null },
  points: [{ id: id(80 + n), kind: "email", masked: "x", consent: true }, { id: id(90 + n), kind: "phone", masked: "y", consent: false }],
});
const signer = (n: number, name: string) => ({ projectContactId: id(60 + n), contactId: id(70 + n), name, relationship: "owner", position: n, delivered: true, signed: false, simulatedOnly: false, acknowledged: false });
const agreement = { id: AG, revision: 7, timeZone: "America/Chicago", hashes: { quote: SHA_C, contract: SHA_C, notice: SHA_N }, signers: [signer(1, "Wren Example"), signer(2, "Sam Example")], signatures: [{ id: id(101), projectContactId: id(61), counts: true, acknowledgedAt: null }], state: "approved" };
const page = (ag: unknown = agreement): AgreementPage =>
  ({ project: { id: JOB }, can: { manage: true, send: true, payment: false, attach: true }, salesLanguage: "en", company: { timeZone: "America/Chicago", companyPhone: "605-555-0100" }, eligibleVersions: [{ id: id(40), number: 2, state: "approved" }],
    contacts: [contact(1, "Wren Example"), contact(2, "Sam Example", "signer"), contact(3, "Third Person", "signer")], members: [{ userId: "u1", name: "Wren Tester" }], agreement: ag }) as never;
const company: CompanyBody = { name: "Dash Test Roofing", legal_name: "Dash Test Roofing LLC", legal_address: "1 Test Way", city_license_no: null, excise_license_no: null, revision: 5 };
const file = (over: Partial<FileLike> = {}): FileLike => ({ name: "signed.pdf", type: "application/pdf", size: 5, arrayBuffer: async () => new TextEncoder().encode("%PDF-").buffer as ArrayBuffer, ...over });
const env = (sheet: Env["ui"]["sheet"], f: Record<string, string>, over: Partial<Env> = {}, ui: Partial<Env["ui"]> = {}): Env => ({ ui: { sheet, f, signer: id(62), sigId: id(101), ...ui }, page: page(), company, file: null, today: "2026-12-10", key: "key-1", ...over });
const ok = <T extends { ok: boolean }>(p: T) => {
  expect(p.ok, JSON.stringify(p)).toBe(true);
  return p as Extract<T, { ok: true }>;
};

const P50 = { rel0: "Owner", rel1: "", name1: "", paper: "The Rooftec contract PDF", ownHow: "Not recorded", ownDay: "", storm: "Unknown", ins: "Unknown" };

describe("typed times", () => {
  it("reads a day and a time in the agreement's zone, never the browser's", () => {
    expect(parseWhen("Dec 9, 1:55 pm", "2026-12-10", "America/Chicago")).toBe("2026-12-09T19:55:00.000Z");
    expect(parseWhen("2026-12-09 13:55", "2026-12-10", "America/Chicago")).toBe("2026-12-09T19:55:00.000Z");
    expect(parseWhen("2026-12-09T13:55", "2026-12-10", "America/Chicago")).toBe("2026-12-09T19:55:00.000Z");
    expect(parseWhen("12/9 12:05 am", "2026-12-10", "America/Chicago")).toBe("2026-12-09T06:05:00.000Z");
    // A day with no time, a time with no day and nonsense are not times.
    for (const bad of ["Dec 9", "1:55 pm", "soon", "", "Dec 9, 25:00", "Dec 9, 13:00 pm"]) expect(parseWhen(bad, "2026-12-10", "America/Chicago"), bad).toBeNull();
    // A wall time that does not exist (spring forward) throws in words.
    expect(() => parseWhen("2027-03-14 02:30", "2027-03-20", "America/Chicago")).toThrow(/does not exist/);
  });
});

describe("Prepare (PG-50): the body, the answers and the preview", () => {
  it("sends the signers, the paper, the ownership check and both answers; Unknown is the default and is sent as unknown", () => {
    const p = ok(planSheet(env("p50", P50)));
    expect(p.kind).toBe("p50");
    expect(p.request).toEqual({
      method: "POST", path: `/api/quote-versions/${id(40)}/agreements`,
      body: { idempotencyKey: "key-1", signers: [{ projectContactId: id(61), relationship: "owner" }], paperOfRecord: "rooftec_pdf", ownerCheck: null, stormAnswer: "unknown", insuranceAnswer: "unknown" },
    });
  });

  it("each answer goes as yes, no or unknown, and the ownership check as its source and day", () => {
    for (const [storm, ins, s, i] of [["Yes", "No", "yes", "no"], ["No", "Yes", "no", "yes"], ["Unknown", "Yes", "unknown", "yes"], ["No", "No", "no", "no"]] as const) {
      const body = ok(planSheet(env("p50", { ...P50, storm, ins, ownHow: "Deed", ownDay: "Dec 1" }))).request!.body;
      expect(body).toMatchObject({ stormAnswer: s, insuranceAnswer: i, ownerCheck: { source: "deed", on: "2026-12-01" } });
    }
  });

  it("the preview is the same body with no key, on the preview route", () => {
    const p = ok(planSheet(env("p50", { ...P50, storm: "Yes" }), "preview"));
    expect(p.kind).toBe("preview");
    expect(p.request!.path).toBe(`/api/quote-versions/${id(40)}/agreements/preview`);
    expect(p.request!.body).not.toHaveProperty("idempotencyKey");
    expect(p.request!.body).toMatchObject({ stormAnswer: "yes", insuranceAnswer: "unknown" });
  });

  it("a second signer is a contact already on the job, matched by name; a name that is not on the job is refused, never made up", () => {
    const two = ok(planSheet(env("p50", { ...P50, name1: "sam example", rel1: "Co-owner" })));
    expect(two.request!.body.signers).toEqual([{ projectContactId: id(61), relationship: "owner" }, { projectContactId: id(62), relationship: "co_owner" }]);
    const none = planSheet(env("p50", { ...P50, name1: "Nobody Atall", rel1: "Owner" }));
    expect(none).toMatchObject({ ok: false, err: { name1: expect.stringContaining("Nobody Atall") } });
    // The first contact is not "another" signer; the relationship is needed.
    expect(planSheet(env("p50", { ...P50, name1: "Wren Example", rel1: "Owner" }))).toMatchObject({ ok: false });
    expect(planSheet(env("p50", { ...P50, name1: "Sam Example", rel1: "" }))).toMatchObject({ ok: false, err: { rel1: expect.any(String) } });
  });

  it("holds an ownership check with no day, a day in the future, no paper and no version or contact, each in words", () => {
    expect(planSheet(env("p50", { ...P50, ownHow: "Deed", ownDay: "" }))).toMatchObject({ ok: false, err: { ownDay: expect.any(String) } });
    expect(planSheet(env("p50", { ...P50, ownHow: "Deed", ownDay: "Dec 30" }))).toMatchObject({ ok: false, err: { ownDay: expect.stringContaining("not come") } });
    expect(planSheet(env("p50", { ...P50, paper: "" }))).toMatchObject({ ok: false, err: { paper: expect.any(String) } });
    expect(planSheet(env("p50", P50, { page: { ...page(), eligibleVersions: [] } as never }))).toMatchObject({ ok: false, msg: "Approve a version on the Quote tab first." });
    expect(planSheet(env("p50", P50, { page: { ...page(), contacts: [] } as never }))).toMatchObject({ ok: false, msg: "No owner or signer contact on this job." });
  });
});

describe("signatures, the acknowledgment and the attached copy", () => {
  it("a signed return stores the file first, then posts the signature bound to the contract and notice hashes", async () => {
    const p = ok(planSheet(env("p51", { came: "Signed PDF returned", when: "Dec 9, 1:55 pm", ack: "true" }, { file: file() })));
    expect(p.upload).toMatchObject({ agreementId: AG, purpose: "signature" });
    expect(p.request).toEqual({
      method: "POST", path: `/api/agreements/${AG}/signatures`,
      body: { idempotencyKey: "key-1", projectContactId: id(62), method: "pdf_returned", signedAtStated: "2026-12-09T19:55:00.000Z", noticeAcknowledgedAt: "2026-12-09T19:55:00.000Z", contractSha256: SHA_C, noticeSha256: SHA_N },
    });
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const f = async (url: string, init?: RequestInit) => {
      calls.push({ url, init: init! });
      return url.includes("/returns") ? new Response(JSON.stringify({ file: { id: id(500) } }), { status: 201 }) : new Response(JSON.stringify({ signatureId: id(600) }), { status: 201 });
    };
    expect(await runSheet(f, p)).toMatchObject({ done: true, notice: "Signed return recorded", reload: true });
    expect(calls.map((c) => c.url)).toEqual([`/api/agreements/${AG}/returns?purpose=signature`, `/api/agreements/${AG}/signatures`]);
    expect((calls[0]!.init.headers as Record<string, string>)["x-rooftec-sha256"]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.parse(String(calls[1]!.init.body))).toMatchObject({ returnedFileId: id(500), idempotencyKey: "key-1" });
  });

  it("the file and the time are needed, and a signed return without the acknowledgment sends none", () => {
    expect(planSheet(env("p51", { came: "Signed PDF returned", when: "Dec 9, 1:55 pm" }))).toMatchObject({ ok: false, err: { file: expect.any(String) } });
    expect(planSheet(env("p51", { came: "Signed PDF returned", when: "Dec 9" }, { file: file() }))).toMatchObject({ ok: false, err: { when: expect.any(String) } });
    expect(planSheet(env("p51", { came: "Signed PDF returned", when: "Dec 30, 1:55 pm" }, { file: file() }))).toMatchObject({ ok: false, err: { when: "That time is in the future." } });
    expect(planSheet(env("p51", { came: "Signing page", when: "Dec 9, 1:55 pm" }, { file: file() }))).toMatchObject({ ok: false, err: { came: expect.any(String) } });
    expect(planSheet(env("p51", { came: "Signed PDF returned", when: "Dec 9, 1:55 pm" }, { file: file({ type: "text/plain" }) }))).toMatchObject({ ok: false, err: { file: expect.stringContaining("PDF, JPEG or PNG") } });
    expect(planSheet(env("p51", { came: "Signed PDF returned", when: "Dec 9, 1:55 pm" }, { file: file({ size: 60_000_000 }) }))).toMatchObject({ ok: false, err: { file: expect.stringContaining("50 MB") } });
    expect(ok(planSheet(env("p51", { came: "Paper signed in person", when: "Dec 9, 1:55 pm" }, { file: file() }))).request!.body).toMatchObject({ method: "paper_in_person", noticeAcknowledgedAt: null });
    expect(planSheet(env("p51", { came: "Signed PDF returned", when: "Dec 9, 1:55 pm" }, { file: file() }, { signer: id(99) }))).toMatchObject({ ok: false });
  });

  it("the acknowledgment posts on the signature, with the file when one was chosen", async () => {
    const plain = ok(planSheet(env("p52", { when: "Dec 9, 2:00 pm" }, {}, { signer: id(61) })));
    expect(plain.upload).toBeUndefined();
    expect(plain.request).toEqual({ method: "POST", path: `/api/agreements/${AG}/signatures/${id(101)}/acknowledgment`, body: { acknowledgedAt: "2026-12-09T20:00:00.000Z", returnedFileId: null } });
    const withFile = ok(planSheet(env("p52", { when: "Dec 9, 2:00 pm" }, { file: file() }, { signer: id(61) })));
    expect(withFile.upload).toMatchObject({ purpose: "acknowledgment" });
    // A signature that is not the signer's is not recorded on.
    expect(planSheet(env("p52", { when: "Dec 9, 2:00 pm" }, {}, { signer: id(62) }))).toMatchObject({ ok: false });
  });

  it("a Sales member's attached copy stores the file only and says the Owner records it", async () => {
    const p = ok(planSheet(env("attach", {}, { file: file() }, { signer: id(61) })));
    expect(p.request).toBeNull();
    const calls: string[] = [];
    const out = await runSheet(async (url) => (calls.push(url), new Response(JSON.stringify({ file: { id: id(5) } }), { status: 201 })), p);
    expect(calls).toEqual([`/api/agreements/${AG}/returns?purpose=signature`]);
    expect(out).toMatchObject({ done: true, notice: "Signed copy attached. The Owner records it." });
    expect(planSheet(env("attach", {}, { file: null }))).toMatchObject({ ok: false, err: { file: expect.any(String) } });
    // The server's own refusal (a job that is not theirs) is shown in its words.
    const refused = await runSheet(async () => new Response(JSON.stringify({ error: "not_your_job", message: "That job is not yours." }), { status: 403 }), p);
    expect(refused).toMatchObject({ done: false, msg: "That job is not yours." });
  });
});

describe("e-records consent, the oral notice and execution", () => {
  it("consent names the contact, the channel and how, with the job and the key", () => {
    const p = ok(planSheet(env("p53", { who: "Sam Example", ch: "Text", how: "By voice", when: "Dec 9, 1:00 pm" })));
    expect(p.request).toEqual({ method: "POST", path: `/api/contacts/${id(72)}/erecords-consent`, body: { idempotencyKey: "key-1", projectId: JOB, channel: "sms", consentedAt: "2026-12-09T19:00:00.000Z", method: "verbal" } });
    expect(ok(planSheet(env("p53", { who: "Wren Example", ch: "Email", how: "In writing", when: "Dec 9, 1:00 pm" }))).request!.body).toMatchObject({ channel: "email", method: "in_writing" });
    expect(planSheet(env("p53", { who: "", ch: "", how: "", when: "" }))).toMatchObject({ ok: false, err: { who: expect.any(String), ch: expect.any(String), how: expect.any(String), when: expect.any(String) } });
  });

  it("the oral notice names the member and carries the agreement's revision", () => {
    const p = ok(planSheet(env("p54", { by: "Wren Tester", when: "Dec 9, 1:50 pm" })));
    expect(p.request).toEqual({ method: "POST", path: `/api/agreements/${AG}/oral-notice`, body: { givenAt: "2026-12-09T19:50:00.000Z", givenBy: "u1", revision: 7 } });
    expect(planSheet(env("p54", { by: "Nobody", when: "Dec 9, 1:50 pm" }))).toMatchObject({ ok: false, err: { by: expect.any(String) } });
  });

  it("execution names a copy route for every signer, picks the signer's own point, and needs the link's last day only for an electronic copy", () => {
    const paper = ok(planSheet(env("p55", { ["route:" + id(61)]: "In person (paper)", ["route:" + id(62)]: "In person (paper)" })));
    expect(paper.request).toEqual({ method: "POST", path: `/api/agreements/${AG}/execute`, body: { idempotencyKey: "key-1", revision: 7, executedCopyTo: [{ projectContactId: id(61), channel: "in_person" }, { projectContactId: id(62), channel: "in_person" }] } });
    const mixed = ok(planSheet(env("p55", { ["route:" + id(61)]: "Email from my mailbox", ["route:" + id(62)]: "In person (paper)", last: "Dec 20" })));
    expect(mixed.request!.body).toMatchObject({ executedCopyTo: [{ projectContactId: id(61), channel: "email_carson_mailbox", contactPointId: id(81) }, { projectContactId: id(62), channel: "in_person" }], linkExpiresOn: "2026-12-20" });
    expect(planSheet(env("p55", { ["route:" + id(61)]: "Email from my mailbox", ["route:" + id(62)]: "In person (paper)" }))).toMatchObject({ ok: false, err: { last: expect.any(String) } });
    expect(planSheet(env("p55", { ["route:" + id(61)]: "Text from my phone", ["route:" + id(62)]: "In person (paper)", last: "Dec 1" }))).toMatchObject({ ok: false, err: { last: expect.any(String) } });
    expect(planSheet(env("p55", { ["route:" + id(61)]: "In person (paper)" }))).toMatchObject({ ok: false, err: { ["route:" + id(62)]: expect.any(String) } });
  });

  it("the server's refusal (a lawyer has not approved the Spanish wording) is shown as the server wrote it, and nothing reads as done", async () => {
    const p = ok(planSheet(env("p55", { ["route:" + id(61)]: "In person (paper)", ["route:" + id(62)]: "In person (paper)" })));
    const out = await runSheet(async () => new Response(JSON.stringify({ error: "spanish_wording_not_lawyer_approved", message: "A lawyer has not approved the Spanish wording yet." }), { status: 409 }), p);
    expect(out).toMatchObject({ done: false, msg: "A lawyer has not approved the Spanish wording yet.", reload: true });
  });
});

describe("void and the company identity", () => {
  it("void sends the reason and the revision", () => {
    expect(ok(planSheet(env("void", { text: "  Wrong signer  " }))).request).toEqual({ method: "POST", path: `/api/agreements/${AG}/void`, body: { reason: "Wrong signer", revision: 7 } });
    expect(planSheet(env("void", { text: " " }))).toMatchObject({ ok: false, err: { text: expect.any(String) } });
    expect(planSheet(env("void", { text: "x".repeat(501) }))).toMatchObject({ ok: false });
  });

  it("the identity sends only what changed, null for a cleared value, and the revision it read", () => {
    const f = { dname: "Dash Test Roofing", legal: "Dash Test Roofing LLC", laddr: "", lic1: "CL-123", lic2: "", phone: "605-555-0100", email: "" };
    expect(ok(planSheet(env("co", f))).request).toEqual({ method: "PATCH", path: "/api/company", body: { name: "Dash Test Roofing", revision: 5, legalAddress: null, cityLicenseNo: "CL-123" } });
    expect(planSheet(env("co", { ...f, lic1: "", laddr: "1 Test Way" }))).toMatchObject({ ok: false, msg: "Nothing changed." });
    // The phone and the email have no field to save to: a change is refused in words, not dropped.
    expect(planSheet(env("co", { ...f, phone: "605-555-0199" }))).toMatchObject({ ok: false, err: { phone: expect.any(String) } });
    expect(planSheet(env("co", { ...f, email: "a@b.test" }))).toMatchObject({ ok: false, err: { email: expect.stringContaining("no place") } });
    expect(planSheet(env("co", { ...f, dname: "" }))).toMatchObject({ ok: false, err: { dname: expect.any(String) } });
    expect(planSheet(env("co", f, { company: null }))).toMatchObject({ ok: false, msg: expect.stringContaining("could not be read") });
  });
});

describe("one key per intent, and a lost reply keeps it", () => {
  it("a retry carries the same key and the same body; the stored file is not stored twice", async () => {
    const p = ok(planSheet(env("p53", { who: "Wren Example", ch: "Email", how: "In writing", when: "Dec 9, 1:00 pm" })));
    const bodies: string[] = [];
    let n = 0;
    const lossy = async (_u: string, init?: RequestInit) => {
      bodies.push(String(init?.body));
      if (++n === 1) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ evidenceId: id(9) }), { status: 201 });
    };
    const first = await runSheet(lossy, p);
    expect(first).toMatchObject({ done: false, msg: expect.stringContaining("may or may not have been saved") });
    expect(first.msg).toContain("will not be recorded twice");
    const again = ok(planSheet(env("p53", { who: "Wren Example", ch: "Email", how: "In writing", when: "Dec 9, 1:00 pm" })));
    expect(await runSheet(lossy, again)).toMatchObject({ done: true });
    expect(bodies.map((b) => JSON.parse(b).idempotencyKey)).toEqual(["key-1", "key-1"]);
    expect(bodies[0]).toBe(bodies[1]);
    // A body that cannot be read is never "saved".
    const odd = await runSheet(async () => new Response("<html>bad gateway</html>", { status: 200 }), p);
    expect(odd).toMatchObject({ done: false, msg: expect.stringContaining("may or may not have been saved") });
  });

  it("every create sheet puts its key in the body, and the oral notice, the void and the identity (not creates) do not", () => {
    const created: Array<[Env["ui"]["sheet"], Record<string, string>, Partial<Env>, Partial<Env["ui"]>]> = [
      ["p50", P50, {}, {}], ["p51", { came: "Signed PDF returned", when: "Dec 9, 1:55 pm" }, { file: file() }, {}], ["p53", { who: "Wren Example", ch: "Email", how: "In writing", when: "Dec 9, 1:00 pm" }, {}, {}],
      ["p55", { ["route:" + id(61)]: "In person (paper)", ["route:" + id(62)]: "In person (paper)" }, {}, {}],
    ];
    for (const [sheet, f, over, ui] of created) expect(ok(planSheet(env(sheet, f, over, ui))).request!.body.idempotencyKey, sheet).toBe("key-1");
    for (const [sheet, f] of [["p54", { by: "Wren Tester", when: "Dec 9, 1:50 pm" }], ["void", { text: "x" }]] as const) expect(ok(planSheet(env(sheet, f))).request!.body).not.toHaveProperty("idempotencyKey");
  });

  it("a refused request keeps the server's sentence and marks the field it names", async () => {
    const p = ok(planSheet(env("p54", { by: "Wren Tester", when: "Dec 9, 1:50 pm" })));
    const out = await runSheet(async () => new Response(JSON.stringify({ error: "invalid", field: "givenAt", message: "givenAt cannot be in the future." }), { status: 400 }), p);
    expect(out).toMatchObject({ done: false, msg: "givenAt cannot be in the future.", err: { when: "givenAt cannot be in the future." } });
  });
});

describe("the preview", () => {
  it("is said as counts, with what the notice still needs, and writes nothing", async () => {
    const p = ok(planSheet(env("p50", P50), "preview"));
    const out = await runPreview(async () => new Response(JSON.stringify({ contract: { lines: [1, 2, 3] }, notice: { lines: [1] }, missing: ["company_phone"], unprintable: [], warnings: [] }), { status: 200 }), p);
    expect(out).toMatchObject({ done: false });
    expect(out.msg).toContain("the contract prints 3 lines and the notice of cancellation 1 lines");
    expect(out.msg).toContain("company_phone");
    expect(out.msg).toContain("Nothing was saved.");
    expect(await runPreview(async () => new Response(JSON.stringify({ message: "The Spanish papers are not built yet." }), { status: 409 }), p)).toMatchObject({ msg: "The Spanish papers are not built yet." });
  });
});
