import { existsSync, readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { agreementBag, agreementWaiting, companyReadFailed, type AgreementInput, NO_ACTIONS, NO_UI, sheetDefaults, stateOf, type UiState } from "../../app/pages/project/agreement/bag";
import { type AgreementPage, LOADING, opensPage, type PageData } from "../../app/pages/project/agreement/data";
import { wordKey } from "../../app/pages/project/agreement/words";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Agreement";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
// @ts-expect-error: plain JavaScript module without type declarations
import { sampleSentinels } from "../../scripts/words-check.mjs";

// A33c2: the Agreement page's bag. The keys come from the generated page itself (PageBody, PageAfter and the project frame it draws first), so a key the page adds is
// caught here. Synthetic data only: nothing below is a design sample or a real job.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const page = read("app/ui/generated/_pages/Project-Agreement.tsx");
const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
const PAGE_KEYS = keysOf(page.slice(page.indexOf("export function PageBody(")));
const FRAME_KEYS = keysOf(read("app/ui/generated/_shell/ProjectFrame.tsx"));

const JOB = "11111111-1111-1111-1111-111111111111";
const AG = "22222222-2222-2222-2222-222222222222";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SHA = "ab12cd34" + "0".repeat(56);
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const overview = { step: { id: "agreement", label: "Agreement", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Collect the signatures", on: "2026-12-20" } }, sections: [], funding: "cash" } as never;
const LEVELS: Record<string, string> = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full", pipeline: "full" };

const company = { companyPhone: "605-555-0100", legalName: "Dash Test Roofing LLC", legalAddress: "1 Test Way, Sioux Falls, SD", cityLicenseNo: "not set", exciseLicenseNo: "not set", notSet: ["cityLicenseNo", "exciseLicenseNo"], timeZone: "America/Chicago", timeZoneMatches: true };
const contact = (n: number, name: string, role = "owner", eRecords: { sms: string | null; email: string | null } = { sms: null, email: null }) => ({
  projectContactId: id(60 + n), contactId: id(70 + n), role, name, eRecords,
  points: [{ id: id(80 + n), kind: "email", masked: "w***@dash.test", consent: true }, { id: id(90 + n), kind: "phone", masked: "phone ending 0101", consent: false }],
});
const contacts = [contact(1, "Wren Example"), contact(2, "Sam Example", "signer")];
const eligible = [{ id: id(40), number: 2, state: "approved", documentSha256: SHA, validUntil: { known: true, value: "2026-12-30" } }];
const signer = (n: number, over: Record<string, unknown> = {}) => ({
  projectContactId: id(60 + n), contactId: id(70 + n), name: n === 1 ? "Wren Example" : "Sam Example", relationship: n === 1 ? "owner" : "co_owner", position: n, delivered: true, signed: false, simulatedOnly: false, acknowledged: false, executedCopy: null, executedCopyDelivered: false, ...over,
});
const signature = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(100 + n), projectContactId: id(60 + n), method: "pdf_returned", mode: "manual", counts: true, note: null, signedAt: "Wed Dec 9, 1:55 pm", acknowledgedAt: null, typedName: null, returnedFileSha256: SHA, acknowledgmentFileSha256: null, contractSha256: SHA, noticeSha256: SHA, ...over,
});
const agreement = (o: Record<string, unknown> = {}) => ({
  id: AG, versionId: id(40), versionNumber: 2, version: { id: id(40), number: 2, total: { known: true, value: "9250.00" }, validUntil: { known: true, value: "2026-12-30" } }, state: "approved", shown: "approved", revision: 4,
  paperOfRecord: "rooftec_pdf", ownerCheck: { source: "county_record", on: "2026-12-01" }, stormAnswer: "unknown", insuranceAnswer: "unknown", warnings: [],
  rulesPack: { version: "synthetic-1", counsel: "pending", sha256: SHA, current: true, line: "Rules pack vsynthetic-1 - pending counsel" }, timeZone: "America/Chicago", hashes: { quote: SHA, contract: SHA, notice: SHA },
  documents: [{ kind: "contract", sha256: SHA, short: "ab12cd34", byteSize: 10, url: `/api/agreements/${AG}/documents/contract.pdf` }, { kind: "notice", sha256: SHA, short: "ab12cd34", byteSize: 10, url: `/api/agreements/${AG}/documents/notice.pdf` }],
  approved: { by: "u1", name: "Wren Tester", at: "Thu Dec 10, 4:05 pm" }, signers: [signer(1), signer(2)], signatures: [], oralNotice: null, executed: null, clocks: { started: false, note: "x" },
  hold: { status: "held", reasons: ["no_executed_agreement"], reasonText: [], canOverride: false, released: null }, executeCheck: { ok: false, codes: ["signature_missing"] },
  gate: { practice: true, reasons: [{ code: "city_license_not_set", wordKey: "app.agreement-gate-city-license-not-set" }, { code: "total_not_set", wordKey: "app.agreement-gate-total-not-set" }] },
  notices: { kinds: ["door_to_door_notice", "storm_notice"], stormBecause: "unknown" }, salesLanguage: "en", paper: [{ kind: "agreement", ok: true, language: "en", wording: "x" }],
  refund: null, cancellation: null, voided: null, ...o,
});
const read_ = (o: Record<string, unknown> = {}, ag: Record<string, unknown> | null = agreement()): AgreementPage =>
  ({ project: { id: JOB, addressLine: "700 Dash Test Ave", unit: null, city: "Sioux Falls" }, can: { manage: true, send: true, payment: true, attach: true }, salesLanguage: "en", rulesPack: { version: "synthetic-1", counsel: "pending", line: "x", sha256: SHA }, company, eligibleVersions: eligible, contacts,
    members: [{ userId: "u1", name: "Wren Tester" }, { userId: "u2", name: "Sam Tester" }], today: "2026-12-10", agreement: ag, history: [], orderGate: { allowed: false, releaseAt: "x", reasons: [] }, payments: null, ...o }) as never;
const data = (p: AgreementPage | PageData["agreement"], over: Partial<PageData> = {}): PageData => ({ head, overview, agreement: p, company: { name: "Dash Test Roofing", legal_name: "Dash Test Roofing LLC", legal_address: "1 Test Way", city_license_no: null, excise_license_no: null, revision: 2 }, deliveries: { deliveries: [] }, levels: LEVELS, ...over }) as never;
const input = (d: PageData, over: Partial<AgreementInput> = {}): AgreementInput => ({ jobId: JOB, role: "owner_admin", data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over });
const bagOf = (d: PageData, over: Partial<AgreementInput> = {}) => agreementBag(input(d, over));
const text = (b: Record<string, unknown>) => JSON.stringify(b, (_k, v) => (typeof v === "function" ? undefined : v));
const html = (b: Record<string, unknown>) => renderToStaticMarkup(Page(b as never)) + renderToStaticMarkup(PageAfter(b as never));
const ui = (over: Partial<UiState>): UiState => ({ ...NO_UI, ...over });
const flat = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

const approved = (over: Record<string, unknown> = {}) => data(read_({}, agreement(over)));
const executed = (over: Record<string, unknown> = {}) =>
  data(read_({}, agreement({ state: "executed", shown: "executed", signers: [signer(1, { signed: true, acknowledged: true }), signer(2, { signed: true, acknowledged: true })], signatures: [signature(1, { acknowledgedAt: "x" }), signature(2, { acknowledgedAt: "x" })], oralNotice: { at: "Wed Dec 9, 1:50 pm", by: "u1", name: "Wren Tester", script: "pending counsel" }, executed: { at: "Fri Dec 11, 2:10 pm", by: "u1", name: "Wren Tester" }, executeCheck: { ok: true }, ...over })));

describe("A33d3: the loading line, the re-pinned sentences and the failed company read", () => {
  it("the loading line shows while the job head or the agreement is read, and not after either answers", () => {
    expect(agreementWaiting(LOADING)).toBe(true);
    expect(agreementWaiting({ head: "loading", agreement: read_({}, null) })).toBe(true);
    expect(agreementWaiting({ head: head as never, agreement: "loading" })).toBe(true);
    expect(agreementWaiting({ head: head as never, agreement: read_({}, null) })).toBe(false);
    expect(agreementWaiting({ head: "unavailable", agreement: "unavailable" })).toBe(false);
  });

  it("the status pill names the zone (the agreement's, else the company's) and the Prepare sentence names the quote version", () => {
    const bare = bagOf(data(read_({}, null)));
    expect(bare.pgZoneLine).toBe("Times are local time (America/Chicago)");
    // (This company has both licence numbers unset, so the owner6 warnings follow the sentence as separate text nodes: the first is the sentence.)
    expect([bare.pgPrepText].flat()[0]).toContain("prepared from quote version 2: who signs");
    expect(html(bare)).toContain("Times are local time (America/Chicago)");
    expect(flat(html(bare))).toContain("prepared from quote version 2: who signs, the paper of record and the ownership check. Preparing stores the contract and the notice of cancellation.");
    expect(bagOf(approved({ timeZone: "America/Denver" })).pgZoneLine).toBe("Times are local time (America/Denver)");
    // Sample 4 (2026-12-15): before an agreement exists the line names the job's zone (a Missoula job, Mountain), not the company's alone;
    // a prepared agreement's own zone still wins, and with no job zone given (the sample build) the company's stays.
    expect(bagOf(data(read_({}, null)), { timeZone: "America/Denver" }).pgZoneLine).toBe("Times are local time (America/Denver)");
    expect(html(bagOf(data(read_({}, null)), { timeZone: "America/Denver" }))).not.toContain("America/Chicago");
    expect(bagOf(approved({ timeZone: "America/Chicago" }), { timeZone: "America/Denver" }).pgZoneLine).toBe("Times are local time (America/Chicago)");
    // No approved version: the sentence keeps the drawn words and names no number.
    // (Both licence numbers set here: an unset one adds the owner6 warning, tests/unit/owner6-licence-warning.test.ts.)
    const none = bagOf(data({ ...read_({ company: { ...company, notSet: [] } }, null), eligibleVersions: [] } as never));
    expect(none.pgPrepText).toBe("The agreement is prepared from the accepted quote version: who signs, the paper of record and the ownership check. Preparing stores the contract and the notice of cancellation.");
  });

  it("only a company read that failed offers the retry", () => {
    const ok = { name: "A", legal_name: null, legal_address: null, city_license_no: null, excise_license_no: null, revision: 1 };
    expect(companyReadFailed({ company: "unavailable" })).toBe(true);
    for (const c of ["loading", "skipped", "denied", "missing", ok] as const) expect(companyReadFailed({ company: c })).toBe(false);
  });
});

describe("the Agreement bag's keys", () => {
  it("holds every key PageBody, PageAfter and the project frame read, each defined, in every state", () => {
    expect(PAGE_KEYS.length).toBeGreaterThan(150);
    const states: Array<[PageData, Partial<AgreementInput>]> = [
      [data(read_({ eligibleVersions: [] }, null)), {}], [data(read_({}, null)), {}], [approved(), {}], [approved({ signers: [signer(1, { signed: true }), signer(2, { signed: true })] }), {}], [executed(), {}],
      [data(read_({}, agreement({ state: "cancelled", shown: "cancelled", executed: { at: "x", by: "u1", name: null } }))), {}], [data(read_({}, agreement({ state: "voided", shown: "voided", voided: { reason: "Wrong signer.", by: "u1", name: "Wren Tester", at: "Fri Dec 11, 9:00 am" } }))), {}],
      [approved(), { role: "estimator" }], [data(read_({ can: { manage: false, send: false, payment: false, attach: false } })), { role: "project_manager" }], [data(read_({ can: { manage: false, send: false, payment: false, attach: false } })), { role: "general_contractor" }],
      [data("loading"), {}], [data("denied"), {}], [data("missing"), {}], [data("unavailable"), {}], [{ ...LOADING }, {}], [approved(), { role: "crew" }], [data(read_(), { head: "denied" }), {}], [data(read_(), { head: "missing" }), {}], [data(read_(), { head: "unavailable" }), {}],
      [approved(), { ui: ui({ sheet: "p50" }) }], [approved(), { ui: ui({ sheet: "void" }) }], [approved(), { ui: ui({ sheet: "co" }) }],
    ];
    for (const [d, over] of states) {
      const b = bagOf(d, over);
      expect(PAGE_KEYS.filter((k) => !(k in b))).toEqual([]);
      expect(FRAME_KEYS.filter((k) => !(k in b))).toEqual([]);
      expect([...PAGE_KEYS, ...FRAME_KEYS].filter((k) => b[k] === undefined)).toEqual([]);
    }
  });

  it("draws nothing while the job is read, and a permission panel for a role or a job that cannot be opened", () => {
    expect(bagOf(LOADING)).toMatchObject({ shPageOk: false, shPageDenied: false, kitFrOn: false });
    expect(bagOf(data("loading"))).toMatchObject({ shPageOk: true, pgGrid: false, pgTop: false, pgPrepOwner: false });
    expect(bagOf(approved(), { role: "crew" })).toMatchObject({ shPageDenied: true, shPermTitle: "Permission needed", shPageOk: false });
    expect(bagOf(data("denied"))).toMatchObject({ shPageDenied: true, shPermTitle: "Permission needed" });
    expect(bagOf(data("missing"))).toMatchObject({ shPageDenied: true, shPermTitle: "Job not found" });
    expect(bagOf(data("unavailable"))).toMatchObject({ shPageDenied: true, shPermTitle: "Could not load the job" });
    expect(bagOf(data(read_(), { head: "missing" }))).toMatchObject({ shPageDenied: true, shPermTitle: "Job not found" });
    expect(opensPage("crew")).toBe(false);
    expect(opensPage("general_contractor")).toBe(true);
    const denied = html(bagOf(data("denied")));
    expect(denied).toContain("Permission needed");
    expect(denied).not.toContain("Prepare the agreement");
  });
});

describe("fixed job sentences and sample data never show", () => {
  const SENTENCES = [/acknowledgments:? 2 of 2/i, /quote v3/i, /Both cancellation windows have ended\./, /No cancellation recorded\. Both/, /Pat Lindgren|Sam Lindgren|Carson DeYoung|Gabe/, /Nov 1[0-9], 2:10/, /Nov 30, 2026/, /\/l#/, /customer-link/i, /Signing page/];
  const states: Array<[string, PageData, Partial<AgreementInput>]> = [
    ["no version", data(read_({ eligibleVersions: [] }, null)), {}], ["none", data(read_({}, null)), {}], ["approved", approved(), {}], ["executed", executed(), {}],
    ["cancelled", data(read_({}, agreement({ state: "cancelled", shown: "cancelled" }))), {}], ["voided", data(read_({}, agreement({ state: "voided", shown: "voided", voided: { reason: "Wrong.", by: "u1", name: null, at: null } }))), {}],
    ["sales", approved(), { role: "estimator" }], ["gc", data(read_({ can: { manage: false, send: false, payment: false, attach: false } })), { role: "general_contractor" }],
  ];
  it("keeps every region that holds a sentence about the design's job off, in every state", () => {
    for (const [name, d, over] of states) {
      const b = bagOf(d, over);
      // A33d1 turned the data-driven executed cards on (pgXOn, pg41CanOn, the delivery log); the design's first pass and its sample-only regions stay off (tests/unit/a33d-agreement-bag.test.ts).
      for (const k of ["pgOn", "pgRelMain", "pgCanOwner", "pgCanSales", "pgCanDone", "pgOvrOn", "pgSamOn", "pgCustOn", "pgDelFirst", "pgAsOf", "pgWordOn", "pgPrepQuote", "pgIdRail"]) expect(b[k], `${name} ${k}`).toBe(false);
      // The page's own live count of acknowledgments ("acknowledgments 2 of 2" on an executed job whose signers both acknowledged) is true there; the sample sentence is not.
      for (const re of SENTENCES) if (!(re.source.startsWith("acknowledgments") && (name === "executed" || name === "cancelled"))) expect(html(b), `${name} ${re}`).not.toMatch(re);
      expect(html(b), name).not.toMatch(/P-10\d\d/);
    }
  });

  it("holds none of the design's sample names or job numbers in its own files", () => {
    const sentinels = sampleSentinels(read("fixtures/canvas/registry.ts")) as string[];
    const files = ["bag", "data", "ui", "words", "repin-keys", "executed"].map((f) => read(`app/pages/project/agreement/${f}.ts`)).join("\n") + (existsSync(new URL("../../app/pages/project/agreement/Agreement.tsx", import.meta.url)) ? read("app/pages/project/agreement/Agreement.tsx") : "");
    expect(sentinels.filter((s) => files.includes(s))).toEqual([]);
    expect(files).not.toMatch(/P-10\d\d|customer-link|\/l#|signing_page/);
  });

  it("opens every sheet with the live job number in its title and no sentence about the design's job", () => {
    for (const sheet of ["p50", "p51", "p52", "p53", "p54", "p55", "void", "co"] as const) {
      const out = html(bagOf(approved(), { ui: ui({ sheet, signer: id(61), sigId: id(101) }) }));
      expect(out, sheet).not.toMatch(/P-10\d\d|Carson DeYoung|10:09 am|Lindgren|Rules pack 0\.1/);
      expect(out, sheet).not.toContain("This changed since you opened it");
    }
    expect(flat(html(bagOf(approved(), { ui: ui({ sheet: "p50" }) })))).toContain("Prepare the agreement · P-2001");
    expect(flat(html(bagOf(approved(), { ui: ui({ sheet: "p55" }) })))).toContain("Countersign and execute · P-2001");
    expect(flat(html(bagOf(approved())))).toContain("Rules pack version synthetic-1");
  });
});

describe("the role states", () => {
  const noManage = { can: { manage: false, send: false, payment: false, attach: false } };
  it("the Owner or an Admin prepares, records, executes and voids, by the server's flag", () => {
    const b = bagOf(approved());
    expect(b).toMatchObject({ pg41On: true, pg41ConsOn: true, pg41OralOn: true, pg41ExOn: true, pgVoidOn: true, pgCoEdit: true, pgIdMain: true, pgAll: true, pgGridCls: "", pgSignChip: true });
    expect((b.pg41Sig as Array<{ retOn: boolean; ackOn: boolean; attachOn: boolean }>).map((s) => [s.retOn, s.attachOn])).toEqual([[true, false], [true, false]]);
    // The flag decides, not the role: the same role without `can.manage` records nothing.
    const b2 = bagOf(data(read_(noManage, agreement())));
    expect(b2).toMatchObject({ pg41ConsOn: false, pg41OralOn: false, pg41ExOn: false, pg41ExSales: true, pgVoidOn: false, pgCoEdit: false });
    expect((b2.pg41Sig as Array<{ retOn: boolean }>).every((s) => !s.retOn)).toBe(true);
  });

  const sales = { can: { manage: false, send: false, payment: false, attach: true } };
  it("Sales reads, and attaches a signed copy on an approved agreement; the Owner's controls are off", () => {
    const b = bagOf(data(read_(sales)), { role: "estimator" });
    expect(b).toMatchObject({ pg41ExOn: false, pg41ExSales: true, pg41ConsOn: false, pg41OralOn: false, pgVoidOn: false, pgCoEdit: false, pgPrepOwner: false });
    const rows = b.pg41Sig as Array<{ attachOn: boolean; retOn: boolean; ackOn: boolean; attachLabel: string }>;
    expect(rows.map((r) => [r.attachOn, r.retOn, r.ackOn])).toEqual([[true, false, false], [true, false, false]]);
    // A signer who already signed has no attach; an executed agreement has none.
    const signed = bagOf(data(read_(sales, agreement({ signers: [signer(1, { signed: true }), signer(2)] }))), { role: "estimator" });
    expect((signed.pg41Sig as Array<{ attachOn: boolean }>).map((r) => r.attachOn)).toEqual([false, true]);
    const done = bagOf(data(read_(sales, agreement({ state: "executed", signers: [signer(1, { signed: true }), signer(2, { signed: true })] }))), { role: "estimator" });
    expect((done.pg41Sig as Array<{ attachOn: boolean }>).some((r) => r.attachOn)).toBe(false);
    // The Project manager has no attach and no control.
    const pm = bagOf(data(read_(noManage)), { role: "project_manager" });
    expect((pm.pg41Sig as Array<{ attachOn: boolean }>).some((r) => r.attachOn)).toBe(false);
    expect(pm).toMatchObject({ pg41ExSales: true, pg41ExOn: false });
    // Before an agreement exists, Sales reads who prepares it.
    expect(bagOf(data(read_(sales, null)), { role: "estimator" })).toMatchObject({ pg41Prep: true, pgPrepOwner: false, pgPrepSales: true });
  });

  it("the General contractor reads with no contract amount and no action", () => {
    const b = bagOf(data(read_(noManage, agreement({ state: "executed", shown: "executed", version: { id: id(40), number: 2, validUntil: { known: true, value: "2026-12-30" } }, hashes: { quote: SHA, notice: SHA }, refund: undefined, executed: { at: "Fri Dec 11, 2:10 pm", by: "u1", name: "Wren Tester" } }))), { role: "general_contractor" });
    expect(b).toMatchObject({ pgGridCls: " is-gc", pgAll: false, pgAmts: [], pgCoEdit: false, pgIdMain: false, pgPayOn: false, pgVoidOn: false, pg41ExOn: false, pg41ConsOn: false, pg41OralOn: false, pgSignChip: false });
    const out = html(b);
    expect(text(b)).not.toMatch(/\$\d|9250|9,250/);
    expect(out).not.toMatch(/\$\d|9,250|9250/);
    expect(out).not.toContain("Contract amount");
    // The stored papers print the amount: their names and fingerprints show, a link to none of them does.
    expect(b.pgDocs as Array<{ link: boolean; plain: boolean; href: string }>).toSatisfy((rows: Array<{ link: boolean; plain: boolean; href: string }>) => rows.length > 0 && rows.every((r) => !r.link && r.plain && r.href === ""));
    expect(out).not.toContain("/documents/contract.pdf");
    expect((b.pg41Sig as Array<{ retOn: boolean; ackOn: boolean; attachOn: boolean }>).some((s) => s.retOn || s.ackOn || s.attachOn)).toBe(false);
    // No buttons that act: no prepare, record, execute or void anywhere in what it draws.
    for (const label of ["Record the oral notice", "Record e-records consent", "Countersign and execute", "Void…", "Edit", "Prepare the agreement…"]) expect(out, label).not.toContain(label);
    // Even with no agreement, the General contractor sees no Prepare button.
    const none = html(bagOf(data(read_(noManage, null)), { role: "general_contractor" }));
    expect(none).not.toContain("Prepare the agreement…");
    expect(bagOf(data(read_(noManage, null)), { role: "general_contractor" })).toMatchObject({ pg41Prep: false, pgPrepOwner: false, pgPrepSales: false });
  });

  it("the Crew role and anyone the server refuses get the permission panel", () => {
    expect(bagOf(approved(), { role: "crew" })).toMatchObject({ shPageDenied: true, pgGrid: false });
    expect(bagOf(data("denied"), { role: "estimator" })).toMatchObject({ shPageDenied: true });
  });

  it("only the Owner's office sees the payments line, from the server's own flag", () => {
    const withPay = read_({ payments: { collected: "3000.00", outstanding: "6250.00", state: "executed" } }, agreement({ state: "executed", shown: "executed" }));
    expect(bagOf(data(withPay))).toMatchObject({ pgPayOn: true, pgPay: "Payments: $3,000.00 collected, $6,250.00 outstanding" });
    expect(bagOf(data(read_({}, agreement({ state: "executed", shown: "executed" }))))).toMatchObject({ pgPayOn: false });
    expect(bagOf(data(withPay), { role: "general_contractor" })).toMatchObject({ pgPayOn: false });
  });
});

describe("the cards, by state", () => {
  it("no approved version: Prepare is held with its reason and no quote link, and the record says previews", () => {
    const b = bagOf(data(read_({ eligibleVersions: [] }, null)));
    expect(b).toMatchObject({ pg41Prep: true, pgPrepOwner: true, pgPrepOff: true, pgPrepHas: true, pg41On: false, pgPrepQuote: false, pgRecPill: "Not prepared" });
    expect(text(b.pgPrepWhy)).toContain("Approve a version on the Quote tab first.");
    expect(b.pgFind).toBe("No approved quote version yet: an agreement is prepared from an approved, issued or accepted version.");
    expect(b.pgRecLine).toContain("previews");
    expect(b.pgRecFacts).toEqual([{ k: "Quote version", v: "none approved yet" }]);
    expect(html(b)).not.toContain("Open the Quote tab");
  });

  it("no agreement yet: Prepare is open, first-use, with the signing cards and the void off", () => {
    const b = bagOf(data(read_({}, null)));
    expect(b).toMatchObject({ pg41Prep: true, pgPrepOwner: true, pgPrepOff: false, pgPrepHas: false, pg41On: false, pgVoidOn: false, pgRecPill: "Not prepared", pgRecLock: false, pgTop: true, pgGrid: true });
    expect(b.pgFind).toBe("No agreement yet. Orders are held: no executed agreement.");
    expect(b.pgAmts).toEqual([]);
    const out = html(b);
    expect(out).toContain("Prepare the agreement");
    expect(out).not.toContain("Record the oral notice");
    // Prepare opens PG-50 with Unknown in both answers, and nothing inferred from funding.
    let opened: { sheet: string; init: unknown } | null = null;
    const b2 = bagOf(data(read_({}, null)), { act: { ...NO_ACTIONS, open: (sheet, init) => void (opened = { sheet, init }) } });
    (b2.pgPrepGo as () => void)();
    expect(opened).toMatchObject({ sheet: "p50", init: { f: { storm: "Unknown", ins: "Unknown", paper: "The Rooftec contract PDF", ownHow: "Not recorded", rel0: "Owner" } } });
    expect(sheetDefaults("p50", read_({}, null)).ins).toBe("Unknown");
    // Funding "insurance" in the Overview does not move the insurance answer.
    const ins = bagOf(data(read_({}, null), { overview: { ...(overview as object), funding: "insurance" } as never }));
    expect(ins.pgS50).toMatchObject({ ver: "Quote version 2, state approved" });
    expect(text(ins.pgS50)).not.toContain('"pressed":"true"');
  });

  it("missing company facts and a missing signer contact each hold Prepare, with their words", () => {
    const b = bagOf(data(read_({ company: { ...company, notSet: ["legalName", "companyPhone"], timeZoneMatches: false }, contacts: [] }, null)));
    expect(b).toMatchObject({ pgPrepOff: true });
    const why = text(b.pgPrepWhy);
    for (const w of ["legal name and address", "company’s phone", "time zone", "No owner or signer contact"]) expect(why).toContain(w);
  });

  it("prepared and signing: signers with their own lines, the pill, consent, oral notice, the held Execute and its reasons", () => {
    const b = bagOf(approved({ signers: [signer(1, { signed: true }), signer(2)], signatures: [signature(1)] }));
    expect(b).toMatchObject({ pg41Prep: false, pg41On: true, pg41Lock: false, pg41Done: false, pg41SigPill: "1 of 2 signers signed", pg41SigPillCls: "kit-pill is-draft", pgPrepOwner: false, pgRecPill: "Approved", pgRecLock: true, pg41ExOn: true, pg41ExOff: true, pg41ExHas: true });
    const rows = b.pg41Sig as Array<{ name: string; retOn: boolean; ackOn: boolean; lines: Array<{ t: string; ok: boolean }>; retLabel: string }>;
    expect(rows.map((r) => [r.name, r.retOn, r.ackOn])).toEqual([["Wren Example", false, true], ["Sam Example", true, false]]);
    expect(rows[0]!.lines.map((l) => l.t)).toContain("Signed: a returned signed paper is on record");
    expect(rows[1]!.lines.map((l) => l.t)).toContain("Not signed yet");
    expect(rows[1]!.retLabel).toBe("Record Sam's signed return");
    expect(text(b.pg41ExWhy)).toContain("Every signer needs a recorded signed return.");
    expect(b.pg41Oral).toBe("Oral notice of the right to cancel: not recorded yet.");
    expect(b).toMatchObject({ pg41OralOn: true, pg41OralNote: true, pg41UntilOn: true });
    expect(b.pg41Until).toBe("Price valid until Dec 30, 2026, set on quote v2 when it was approved.");
    const out = flat(html(b));
    expect(out).toContain("1 of 2 signers signed");
    expect(out).toContain("Record Sam's signed return");
    expect(out).toContain("Record Wren's acknowledgment of the notice");
    expect(out).not.toContain("Record Wren's signed return");
    // All signed and the server's check clear: Execute is open and says nothing is missing.
    const ready = bagOf(approved({ signers: [signer(1, { signed: true }), signer(2, { signed: true })], executeCheck: { ok: true } }));
    expect(ready).toMatchObject({ pg41ExOff: false, pg41ExHas: false, pg41SigPillCls: "kit-pill is-sent" });
    let opened = "";
    (agreementBag(input(approved({ signers: [signer(1, { signed: true }), signer(2, { signed: true })], executeCheck: { ok: true } }), { act: { ...NO_ACTIONS, open: (s) => void (opened = s) } })).pg41ExGo as () => void)();
    expect(opened).toBe("p55");
    // While it is held, the press opens nothing.
    opened = "";
    (agreementBag(input(approved(), { act: { ...NO_ACTIONS, open: (s) => void (opened = s) } })).pg41ExGo as () => void)();
    expect(opened).toBe("");
  });

  it("an unset price-hold day holds execution with the server's reason and a banner, never a made-up day", () => {
    const b = bagOf(approved({ version: { id: id(40), number: 2, total: { known: true, value: "9250.00" }, validUntil: { known: false, reason: "unset (CLK-10)" } }, executeCheck: { ok: false, codes: ["validity_unknown"] } }));
    expect(b).toMatchObject({ pg41UntilOn: false, pg41Ban: true, pg41BanText: "Price-hold days are unset (CLK-10), so nothing can execute yet.", pg41Until: "" });
    expect(flat(html(b))).toContain("Price valid until not set");
  });

  it("each execute check code the server can give holds Execute with its reason in words, a simulated signature among them", () => {
    const words: Record<string, string> = {
      not_approved: "The agreement is not open for execution.", version_closed: "The quote version is closed.", superseded: "The quote version has a newer version.",
      validity_unknown: "Price-hold days are unset (CLK-10), so nothing can execute yet.", expired: "The price is past its valid-until date.",
      document_mismatch: "A signature is bound to other documents than this contract and notice.", simulated_only: "Simulated signatures never execute an agreement.", signature_missing: "Every signer needs a recorded signed return.",
    };
    for (const [code, sentence] of Object.entries(words)) {
      const b = bagOf(approved({ signers: [signer(1, { signed: false, simulatedOnly: code === "simulated_only" })], executeCheck: { ok: false, codes: [code] } }));
      expect(b, code).toMatchObject({ pg41ExOff: true, pg41ExHas: true, pg41ExWhy: [{ t: sentence }] });
      let opened = "";
      (bagOf(approved({ executeCheck: { ok: false, codes: [code] } }), { act: { ...NO_ACTIONS, open: (s) => void (opened = s) } }).pg41ExGo as () => void)();
      expect(opened, code).toBe("");
    }
  });

  it("e-records consent and contact consent come from the read, none stays 'none'", () => {
    const d = data(read_({ contacts: [contact(1, "Wren Example", "owner", { sms: null, email: "Wed Dec 9, 1:40 pm" }), contact(2, "Sam Example", "signer")] }));
    const rows = bagOf(d).pg41Cons as Array<{ who: string; ch: string; v: string }>;
    expect(rows).toEqual([
      { who: "Wren Example", ch: "Email", v: "E-records consent: Wed Dec 9, 1:40 pm · Channel consent: yes" },
      { who: "Wren Example", ch: "Text", v: "E-records consent: none · Channel consent: none" },
      { who: "Sam Example", ch: "Email", v: "E-records consent: none · Channel consent: yes" },
      { who: "Sam Example", ch: "Text", v: "E-records consent: none · Channel consent: none" },
    ]);
    expect(html(bagOf(d))).toContain("Record e-records consent");
  });

  it("the oral notice, once recorded, is said with who and when and offers no second record", () => {
    const b = bagOf(approved({ oralNotice: { at: "Wed Dec 9, 1:50 pm", by: "u1", name: "Wren Tester", script: "pending counsel" } }));
    expect(b.pg41Oral).toBe("Oral notice of the right to cancel: given by Wren Tester, Wed Dec 9, 1:50 pm.");
    expect(b).toMatchObject({ pg41OralOn: false, pg41OralNote: false });
    expect(bagOf(approved({ oralNotice: { at: null, by: null, name: null, script: "x" } })).pg41Oral).toBe("Oral notice of the right to cancel: given by a former member, time not recorded.");
  });

  it("executed: locked, signed lines, the execution line, no execute and no void, and every signer's copy is said", () => {
    const b = bagOf(executed());
    expect(b).toMatchObject({ pg41On: true, pg41Lock: true, pg41Done: true, pg41ExOn: false, pg41OralOn: false, pgVoidOn: false, pgRecPill: "Executed", pgRecPillCls: "kit-pill is-sent", pg41SigPill: "2 of 2 signers signed", pg41ConsOn: true });
    expect(b.pg41DoneLine).toBe("Countersigned and executed by Wren Tester, Fri Dec 11, 2:10 pm.");
    expect(b.pgFind).toBe("Executed Fri Dec 11, 2:10 pm. Orders are held.");
    const lines = (b.pg41Sig as Array<{ lines: Array<{ t: string }>; retOn: boolean }>)[0]!.lines.map((l) => l.t);
    expect(lines).toContain("Executed copy: not queued");
    expect((b.pg41Sig as Array<{ retOn: boolean }>).some((s) => s.retOn)).toBe(false);
    const out = flat(html(b));
    expect(out).toContain("Executed, locked");
    expect(out).not.toContain("Countersign and execute…");
  });

  it("cancelled: the page says so and the cancellation card draws the record", () => {
    const b = bagOf(data(read_({}, agreement({ state: "cancelled", shown: "cancelled", executed: { at: "Fri Dec 11, 2:10 pm", by: "u1", name: "Wren Tester" } }))));
    expect(b).toMatchObject({ pgRecPill: "Cancelled", pgRecPillCls: "kit-pill is-failed", pg41Lock: true, pg41CanOn: true, pgVoidOn: false, pg41ExOn: false });
    expect(b.pgFind).toBe("Cancelled by the customer: orders are blocked for good.");
  });

  it("voided: Prepare comes back with the void line, and nothing of the voided paper is stored or shown as live", () => {
    const b = bagOf(data(read_({}, agreement({ state: "voided", shown: "voided", voided: { reason: "Wrong signer.", by: "u1", name: "Wren Tester", at: "Fri Dec 11, 9:00 am" } }))));
    expect(b).toMatchObject({ pg41Prep: true, pgPrepVoid: true, pgPrepOwner: true, pg41On: false, pgRecLock: false, pgRecPill: "Voided", pgDocs: [], pgAmts: [], pgVoidOn: false });
    expect(b.pgPrepVoidLine).toBe("Voided by Wren Tester, Fri Dec 11, 9:00 am: “Wrong signer.” Prepare a new agreement to go on.");
    expect(flat(html(b))).toContain("Prepare a new agreement to go on.");
    expect(stateOf(read_({}, agreement({ state: "voided" })))).toBe("voided");
  });

  it("an Estimator on a job they did not sell gets the permission panel and no figure; the General contractor still reads the page (was the old screen's withheld panel, A15)", () => {
    const withheld = data(read_({ amountsWithheld: true, can: { manage: false, send: false, payment: false, attach: false } }, agreement()));
    const b = bagOf(withheld, { role: "estimator" });
    expect(b).toMatchObject({ shPageDenied: true, shPermTitle: "Permission needed", shPermText: "Amounts show only on a job you sold. Ask the Owner or the seller." });
    expect(flat(html(b))).not.toContain("$");
    expect(bagOf(withheld, { role: "general_contractor" })).toMatchObject({ shPageDenied: false });
  });

  it("the void and the company identity open their sheets from the page", () => {
    const opened: string[] = [];
    const b = bagOf(approved(), { act: { ...NO_ACTIONS, open: (s) => void opened.push(s) } });
    (b.pgVoidGo as () => void)();
    (b.pgCoGo as () => void)();
    expect(opened).toEqual(["void", "co"]);
    const co = bagOf(approved(), { ui: ui({ sheet: "co", f: { dname: "Dash Test Roofing", legal: "Dash Test Roofing LLC", laddr: "", lic1: "", lic2: "" } }) });
    expect(co).toMatchObject({ kitOn: { P60: true }, kitSheetS: true, kitSheetId: "P-60" });
    expect(html(co)).toContain("Company identity");
    expect(co).toMatchObject({ kitOffHold: false, kitOffLine: "" });
    // A failed company read (was t13-review F39): Save is held and the sheet says why; no retry key exists in the generated sheet.
    const unread = bagOf(data(read_({}, agreement()), { company: "unavailable" }), { ui: ui({ sheet: "co", f: {} }) });
    expect(unread).toMatchObject({ kitOffHold: true, kitOffLine: "The company record could not be read, so Save is held. Nothing was saved." });
    expect(bagOf(data(read_({}, agreement()), { company: "unavailable" }), { ui: ui({ sheet: "co", f: {} }), online: false })).toMatchObject({ kitOffHold: true, kitOffLine: expect.stringContaining("needs a connection") });
    const voiding = bagOf(approved(), { ui: ui({ sheet: "void", f: { text: "Wrong signer" } }) });
    expect(voiding).toMatchObject({ kitSheetK: true, kitSheetId: "K6", kitOn: { K6: true } });
  });
});

describe("the rail: record, practice copy, amounts, identity and rules", () => {
  it("lists the stored papers with their fingerprints, and a storm notice that is needed", () => {
    const b = bagOf(approved());
    const docs = b.pgDocs as Array<{ label: string; href: string; link: boolean; meta: string }>;
    expect(docs.map((d) => d.label)).toEqual(["Contract", "Notice of cancellation (two copies)", "Storm damage notice (two copies)"]);
    expect(docs[0]).toMatchObject({ link: true, href: `/api/agreements/${AG}/documents/contract.pdf`, meta: "Fingerprint ab12cd34" });
    expect(docs[2]!.meta).toBe("Needed: storm answer unknown, insurance answer unknown");
    expect(b.pgRecFacts).toEqual(expect.arrayContaining([{ k: "Paper of record", v: "The Rooftec contract PDF" }, { k: "Ownership check", v: "County record, ownership checked on Dec 1, 2026" }, { k: "Signers", v: "Wren Example (Owner), Sam Example (Co-owner)" }]));
    // Both answers no: no storm notice is listed.
    const no = bagOf(approved({ stormAnswer: "no", insuranceAnswer: "no", notices: { kinds: ["door_to_door_notice"], stormBecause: null } }));
    expect((no.pgDocs as Array<{ label: string }>).map((d) => d.label)).toEqual(["Contract", "Notice of cancellation (two copies)"]);
  });

  it("shows the storm and insurance answers the agreement holds, and says an unknown one counts as yes", () => {
    const unknown = bagOf(approved());
    expect(unknown.pgRecFacts).toEqual(expect.arrayContaining([{ k: "Is this work to repair storm damage?", v: "unknown" }, { k: "Is insurance paying for any of this work?", v: "unknown" }]));
    expect(unknown.pgSwOn).toBe(true);
    const answered = bagOf(approved({ stormAnswer: "yes", insuranceAnswer: "no", notices: { kinds: ["door_to_door_notice", "storm_notice"], stormBecause: "storm" } }));
    expect(answered.pgRecFacts).toEqual(expect.arrayContaining([{ k: "Is this work to repair storm damage?", v: "yes" }, { k: "Is insurance paying for any of this work?", v: "no" }]));
    expect(answered.pgSwOn).toBe(false);
    expect(flat(html(answered))).toContain("Needed: storm answer yes, insurance answer no");
  });

  it("names every practice-copy reason the read gives, in words, and none when the gate is clear", () => {
    const b = bagOf(approved());
    expect(b).toMatchObject({ pgPracticeOn: true, pgPractice: [{ t: "The City contractor license number is not set." }, { t: "The total is not set." }] });
    const out = flat(html(b));
    expect(out).toContain("Practice copy until these are set");
    expect(out).toContain("The City contractor license number is not set.");
    const all = ["city_license_not_set", "excise_license_not_set", "legal_name_not_set", "total_not_set", "extras_not_set", "payment_schedule_not_set", "valid_until_not_set", "warranty_term_not_set", "spanish_wording_not_lawyer_approved", "practice_mode_rule"];
    const every = bagOf(approved({ gate: { practice: true, reasons: all.map((code) => ({ code, wordKey: "x" })) } }));
    expect((every.pgPractice as Array<{ t: string }>).map((r) => r.t).every((x) => /\w+ /.test(x) && !all.includes(x))).toBe(true);
    expect(bagOf(approved({ gate: { practice: false } }))).toMatchObject({ pgPracticeOn: false, pgPractice: [] });
  });

  it("names the Spanish refusal on the page and holds Execute with it", () => {
    const sp = approved({ salesLanguage: "es", signers: [signer(1, { signed: true }), signer(2, { signed: true })], executeCheck: { ok: true }, gate: { practice: true, reasons: [{ code: "spanish_wording_not_lawyer_approved", wordKey: "x" }] } });
    const b = bagOf(sp);
    expect(b).toMatchObject({ pgEsOn: true, pg41ExOff: true, pg41ExHas: true });
    expect(b.pgEs).toContain("A lawyer has not approved the Spanish wording yet.");
    expect(text(b.pg41ExWhy)).toContain("A lawyer has not approved the Spanish wording yet.");
    expect(flat(html(b))).toContain("This sale is in Spanish.");
    // A Spanish sale is named before any agreement exists (the read's job-level language).
    const early = bagOf(data(read_({ salesLanguage: "es" }, null)));
    expect(early).toMatchObject({ pgEsOn: true });
    expect(early.pgEs).toContain("A lawyer has not approved the Spanish wording yet.");
    // A Spanish paper held under an English sale is named too; an English sale says nothing.
    expect(bagOf(approved({ paper: [{ kind: "agreement", ok: true, language: "es", wording: "x" }] })).pgEsOn).toBe(true);
    expect(bagOf(approved())).toMatchObject({ pgEsOn: false, pgEs: "" });
    // No Spanish oral-notice script is shown or translated.
    expect(html(b)).not.toMatch(/derecho a cancelar|aviso oral|guion/i);
  });

  it("says nothing about the Spanish hold once the agreement is executed or cancelled", () => {
    const es = { salesLanguage: "es", gate: { practice: true, reasons: [{ code: "spanish_wording_not_lawyer_approved", wordKey: "x" }] } };
    expect(bagOf(approved(es))).toMatchObject({ pgEsOn: true });
    expect(bagOf(data(read_({}, agreement({ state: "voided", shown: "voided", ...es }))))).toMatchObject({ pgEsOn: true });
    for (const state of ["executed", "cancelled"]) {
      const b = bagOf(data(read_({}, agreement({ state, shown: state, executed: { at: "Fri Dec 11, 2:10 pm", by: "u1", name: "Wren Tester" }, ...es }))));
      expect(b).toMatchObject({ pgEsOn: false, pgEs: "" });
      expect(flat(html(b))).not.toContain("never sent or executed");
    }
  });

  it("amounts: the contract amount is the server's dollars, unknown reads unknown, never $0.00", () => {
    expect(bagOf(approved()).pgAmts).toEqual([{ k: "Contract amount", v: "$9,250.00" }]);
    const unk = bagOf(approved({ version: { id: id(40), number: 2, total: { known: false, reason: "unpriced" }, validUntil: { known: true, value: "2026-12-30" } } }));
    expect(unk.pgAmts).toEqual([{ k: "Contract amount", v: "unknown" }]);
    expect(flat(html(unk))).toContain("Contract amount unknown");
    expect(flat(html(unk))).not.toContain("$0.00");
    // A voided agreement shows no amount; an executed one keeps it.
    expect(bagOf(data(read_({}, agreement({ state: "voided", shown: "voided", voided: { reason: "x", by: null, name: null, at: null } })))).pgAmts).toEqual([]);
    expect(bagOf(executed()).pgAmts).toEqual([{ k: "Contract amount", v: "$9,250.00" }]);
  });

  it("the company identity reads the read's own values, 'not set' stays 'not set', and only the Owner edits", () => {
    const b = bagOf(approved());
    expect(b.pgCo).toEqual([{ k: "Legal name", v: "Dash Test Roofing LLC" }, { k: "Legal address", v: "1 Test Way, Sioux Falls, SD" }, { k: "Phone", v: "605-555-0100" }, { k: "City contractor license", v: "not set" }, { k: "State excise license", v: "not set" }]);
    expect(b).toMatchObject({ pgIdMain: true, pgIdRail: false, pgCoEdit: true });
    expect(bagOf(data(read_({ can: { manage: false, send: false, payment: false, attach: false } })), { role: "project_manager" })).toMatchObject({ pgIdMain: true, pgCoEdit: false });
    // The sheet starts from the company record: an unset value starts empty.
    let init: unknown = null;
    (bagOf(approved(), { act: { ...NO_ACTIONS, open: (_s, i) => void (init = i) } }).pgCoGo as () => void)();
    expect(init).toMatchObject({ f: { dname: "Dash Test Roofing", legal: "Dash Test Roofing LLC", lic1: "", lic2: "" } });
  });

  it("the rules pack and the counsel chips say what is set and what is pending; the pack's own line comes from the read", () => {
    const b = bagOf(approved());
    const chips = b.kitChips as Record<string, { label: string; word: string }>;
    expect(chips.SIGNOFF!.word).toBe("unknown");
    expect(chips.ERECORDS!.label).toContain("E-records consent wording");
    expect(chips.ORAL!.label).toContain("Oral-notice script wording");
    expect((bagOf(approved({ rulesPack: { version: "synthetic-1", counsel: "signed", sha256: SHA, current: true, line: "Rules pack vsynthetic-1 - signed" } })).kitChips as Record<string, { word: string }>).SIGNOFF!.word).toBe("set");
    const said: string[] = [];
    (bagOf(approved(), { act: { ...NO_ACTIONS, notice: (x) => void said.push(x) } }).pgRules as () => void)();
    expect(said).toEqual(["Rules pack vsynthetic-1 - pending counsel"]);
  });
});

describe("the sheets' keys", () => {
  it("PG-50 shows the answers as options, Unknown pressed from the defaults, and warns on a non-owner signer", () => {
    const f = sheetDefaults("p50", read_({}, null));
    const b = bagOf(data(read_({}, null)), { ui: ui({ sheet: "p50", f: { ...f, rel0: "Tenant (not an owner)" } }) });
    const s = b.pgS50 as Record<string, Array<{ label: string; pressed: string }> | string | boolean>;
    expect((s.storm as Array<{ label: string; pressed: string }>).map((o) => [o.label, o.pressed])).toEqual([["Yes", "false"], ["No", "false"], ["Unknown", "true"]]);
    expect((s.ins as Array<{ label: string; pressed: string }>).map((o) => [o.label, o.pressed])).toEqual([["Yes", "false"], ["No", "false"], ["Unknown", "true"]]);
    expect(s.warn).toBe(true);
    expect(s.name0).toBe("Wren Example");
    expect((s.own as Array<{ label: string }>).map((o) => o.label)).toEqual(["Not recorded", "County record", "Deed", "Owner's statement"]);
    expect((s.paper as Array<{ label: string }>).map((o) => o.label)).toEqual(["The Rooftec contract PDF", "Other paper"]);
    expect(b.shp).toMatchObject({ PG50: true, PG51: false, PG56: false, PG57: false });
    expect(b.pgS50).toMatchObject({ elec: true, label: "Prepare" });
    const out = flat(html(b));
    expect(out).toContain("Is this work to repair storm damage?");
    expect(out).toContain("Is insurance paying for any of this work?");
    // An option press sets the field by its own words; the page never offers the practice signing page as a method.
    const sent: Array<[string, string]> = [];
    const b2 = bagOf(data(read_({}, null)), { ui: ui({ sheet: "p50" }), act: { ...NO_ACTIONS, field: (k, v) => void sent.push([k, v]) } });
    ((b2.pgS50 as { storm: Array<{ pick: () => void }> }).storm[0]!).pick();
    expect(sent).toEqual([["storm", "Yes"]]);
  });

  it("PG-51 to PG-55 read the signer, the file, the routes and the server's refusal; Save is held while busy or offline", () => {
    const sig = bagOf(approved(), { ui: ui({ sheet: "p51", signer: id(62), f: { came: "Paper signed in person", ack: "true" }, file: { name: "signed.pdf", size: "120 KB" } }) });
    expect(sig.pgS51).toMatchObject({ who: "Sam Example", ackB: true, label: "Record" });
    expect((sig.pgS51 as { came: Array<{ label: string; pressed: string }> }).came.map((o) => [o.label, o.pressed])).toEqual([["Signed PDF returned", "false"], ["Paper signed in person", "true"]]);
    expect(sig.pgFileName).toBe("signed.pdf · 120 KB");
    expect(bagOf(approved(), { ui: ui({ sheet: "p51" }) }).pgFileName).toBe("No file chosen");
    const consent = bagOf(approved(), { ui: ui({ sheet: "p53", f: sheetDefaults("p53", read_()) }) });
    expect((consent.pgS53 as { who: Array<{ label: string }>; ch: Array<{ pressed: string }> }).who.map((o) => o.label)).toEqual(["Wren Example", "Sam Example"]);
    expect((consent.pgS53 as { ch: Array<{ pressed: string }> }).ch[0]!.pressed).toBe("true");
    expect((bagOf(approved(), { ui: ui({ sheet: "p54" }) }).pgS54 as { by: Array<{ label: string }> }).by.map((o) => o.label)).toEqual(["Wren Tester", "Sam Tester"]);
    const ex = bagOf(approved(), { ui: ui({ sheet: "p55", f: sheetDefaults("p55", read_()), msg: "A lawyer has not approved the Spanish wording yet." }) });
    const rows = (ex.pgS55 as { rows: Array<{ k: string; v: string }>; routes: Array<{ name: string; opts: Array<{ label: string; pressed: string }> }> });
    expect(rows.rows.find((r) => r.k === "Signed returns")!.v).toBe("0 of 2 recorded");
    expect(rows.routes.map((r) => r.name)).toEqual(["Wren Example", "Sam Example"]);
    expect(rows.routes[0]!.opts.map((o) => [o.label, o.pressed])).toEqual([["In person (paper)", "true"], ["Text from my phone", "false"], ["Email from my mailbox", "false"]]);
    expect(ex.pgMsg).toBe("A lawyer has not approved the Spanish wording yet.");
    expect(flat(html(ex))).toContain("A lawyer has not approved the Spanish wording yet.");
    expect(bagOf(approved(), { ui: ui({ sheet: "p55", busy: true }) })).toMatchObject({ pgSaveOff: true });
    const off = bagOf(approved(), { ui: ui({ sheet: "p54" }), online: false });
    expect(off).toMatchObject({ pgSaveOff: true, pgOffLine: "Recording the oral notice needs a connection. Nothing was saved." });
    expect(bagOf(approved(), { ui: ui({ sheet: "p50", refuse: "x" }) }).pgRefuseOn).toBe(true);
    expect(bagOf(approved(), { ui: ui({ sheet: "p50", refuse: "" }) }).pgRefuseOn).toBe(false);
  });
});

describe("the page's words", () => {
  it("has every fixed sentence this page writes in both word files, with the same markers", () => {
    const files = ["bag", "data", "ui", "repin-keys", "executed"].map((f) => `app/pages/project/agreement/${f}.ts`);
    files.push("app/pages/project/agreement/Send.tsx");
    if (existsSync(new URL("../../app/pages/project/agreement/Agreement.tsx", import.meta.url))) files.push("app/pages/project/agreement/Agreement.tsx");
    if (existsSync(new URL("../../app/pages/project/agreement/save.ts", import.meta.url))) files.push("app/pages/project/agreement/save.ts");
    const found = new Set<string>();
    for (const f of files) for (const m of read(f).matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));
    expect(found.size).toBeGreaterThan(100);
    const bad: string[] = [];
    const markers = (s: string) => [...s.matchAll(/\{(\d)#?\}/g)].map((m) => m[1]).sort().join();
    const values = new Set(Object.values(en));
    for (const w of found) {
      const k = wordKey(w);
      const inEn = (en as Record<string, string>)[k] === w;
      if (!inEn && !values.has(w)) bad.push(`en: ${w}`);
      if (inEn) {
        const e = (es as Record<string, string>)[k];
        if (!e) bad.push(`es: ${w}`);
        else if (markers(e) !== markers(w)) bad.push(`markers: ${w}`);
      } else {
        // The sentence is a row of another key (the design's or a gate's): its Spanish twin must exist under that key.
        const key = Object.keys(en).find((x) => (en as Record<string, string>)[x] === w)!;
        if (key && !(es as Record<string, string>)[key]) bad.push(`es: ${w}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
