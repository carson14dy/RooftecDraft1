import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { FAIL_TEXT, headingOf, isLocked, linkBag, noteOf, NO_ACTIONS } from "../../app/pages/customer-link/bag";
import { CustomerLinkPage, CustomerLinkView } from "../../app/pages/customer-link/CustomerLink";
import { dataOf, failureOf, FAILS, LinkError, type LinkBody, type LinkData, type LinkState, tokenOf } from "../../app/pages/customer-link/data";
import { dollarsOf } from "../../app/pages/customer-link/bag";
import { wordKey } from "../../app/pages/customer-link/words";
import Board from "../../app/ui/generated/Customer-Link";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// A38 T2: the Customer link page's bag, per state of the public answer and per link kind (docs/briefs/a38-customer-link.md). Every case is drawn through the real board.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const TOKEN = "TOKENTOKENTOKENTOKEN_abc-1234567890";
const SHA = (c: string) => c.repeat(64);

const link = (over: Partial<LinkBody> = {}): LinkBody => ({
  purpose: "documents", simulated: false,
  contractor: { legalName: "Synthetic Roofing LLC", address: "200 Example St", cityLicenseNo: "C-1", exciseLicenseNo: "E-2" },
  property: "12 Sample Ave", files: [{ kind: "customer_quote", title: "Quote", sha256: SHA("a") }], expires: { day: "2026-12-30", text: "This link works until the end of 2026-12-30" },
  consented: false, wording: "pending counsel", signed: null, invoice: null, ...over,
});
const bag = (data: LinkData, act = NO_ACTIONS) => linkBag({ data, act });
const html = (data: LinkData) => renderToStaticMarkup(Board(bag(data)));

const KINDS: [string, Partial<LinkBody>, string][] = [
  ["quote", { files: [{ kind: "customer_quote", title: "Quote", sha256: SHA("a") }] }, "Your quote"],
  ["agreement", { purpose: "review_and_sign", simulated: true, files: [{ kind: "contract", title: "Roof replacement agreement", sha256: SHA("b") }, { kind: "notice", title: "Notice of cancellation (two copies)", sha256: SHA("c") }] }, "Your agreement"],
  ["executed", { files: [{ kind: "contract", title: "Roof replacement agreement", sha256: SHA("b") }, { kind: "execution_record", title: "Execution record", sha256: SHA("d") }] }, "Your signed agreement"],
  ["change order", { files: [{ kind: "change_order", title: "Change order", sha256: SHA("e") }] }, "Your change order"],
  ["certificate", { files: [{ kind: "completion_certificate", title: "Certificate of completion", sha256: SHA("f") }] }, "Your completion papers"],
  ["warranty", { files: [{ kind: "warranty", title: "Warranty", sha256: SHA("1") }] }, "Your completion papers"],
  ["invoice", { files: [{ kind: "invoice", title: "Invoice", sha256: SHA("2") }], invoice: { dueNowCents: "1250000", payee: "Synthetic Roofing LLC" } }, "Your invoice"],
  ["receipt", { files: [{ kind: "receipt", title: "Payment receipt", sha256: SHA("3") }] }, "Your receipt"],
  ["credit memo", { files: [{ kind: "credit_memo", title: "Credit memo", sha256: SHA("4") }] }, "Your credit memo"],
];

describe("the states", () => {
  it("opening: the busy heading, nothing else, and the board's page frame on", () => {
    const b = bag("loading");
    expect([b.pgOk, b.pgBusy, b.pgH1, b.pgLeadOn, b.shPageOk, b.shPageDenied]).toEqual([false, "true", "Opening your documents.", false, true, false]);
    expect(html("loading")).toContain("Opening your documents.");
  });

  const SENTENCES: Record<string, [string, string]> = {
    link_unavailable: ["This link is not available.", ""],
    link_expired: ["This link has expired.", "Ask your contractor for a new one."],
    link_revoked: ["This link was withdrawn by your contractor.", ""],
    link_closed: ["This link is no longer current.", "Ask your contractor for your current documents."],
    not_current: ["This link is no longer current.", "Ask your contractor for your current documents."],
    no_token: ["This page opens from the link in your contractor's message.", "Open that link again."],
    error: ["Something went wrong. Try again later.", ""],
  };
  for (const code of FAILS) {
    it(`${code}: the failure heading and line, no documents, no data`, () => {
      const b = bag({ fail: code });
      expect([b.pgOk, b.pgBusy, b.pgH1, b.pgLead]).toEqual([false, "false", SENTENCES[code]![0], SENTENCES[code]![1]]);
      expect(b.pgLeadOn).toBe(SENTENCES[code]![1] !== "");
      expect(FAIL_TEXT[code]).toEqual(SENTENCES[code]);
      const markup = html({ fail: code });
      expect(markup).toContain(SENTENCES[code]![0].replace(/'/g, "&#x27;"));
      expect(markup).not.toMatch(/Your documents<|pg-docs-h|Amount due/);
    });
  }

  it("the server's code decides: an answer that is not 200 is a failure by its error code, an unknown code is the plain error", () => {
    expect(dataOf(410, { error: "link_expired" })).toEqual({ fail: "link_expired" });
    expect(dataOf(410, { error: "not_current" })).toEqual({ fail: "not_current" });
    expect(dataOf(404, { error: "link_unavailable" })).toEqual({ fail: "link_unavailable" });
    expect(dataOf(500, { error: "boom" })).toEqual({ fail: "error" });
    expect(dataOf(500, null)).toEqual({ fail: "error" });
    expect(dataOf(200, { purpose: "documents" })).toEqual({ fail: "error" });
  });
});

describe("each link kind", () => {
  for (const [name, over, heading] of KINDS) {
    it(`${name}: heading, property, contractor, documents with a View each, the expiry line, and never a Pay button`, () => {
      const l = link(over);
      const b = bag({ link: l });
      expect([b.pgOk, b.pgH1, b.pgLead, b.pgUntil, b.pgCo]).toEqual([true, heading, "For 12 Sample Ave", "This link works until the end of 2026-12-30.", "Synthetic Roofing LLC"]);
      expect((b.pgFacts as { t: string }[]).map((f) => f.t)).toEqual(["200 Example St", "City contractor licence no. C-1 · SD excise tax licence no. E-2"]);
      const docs = b.pgDocs as { title: string; fpLine: string; viewOn: boolean }[];
      expect(docs.map((d) => d.title)).toEqual(l.files.map((f) => f.title));
      expect(docs.every((d) => d.viewOn && /^Fingerprint [0-9a-f]{4}…[0-9a-f]{4}: it matches the copy your contractor keeps\.$/.test(d.fpLine))).toBe(true);
      expect(b.pgNoDocs).toBe(false);
      expect([b.pgInst, b.pgOweOn, b.pgStaffOn, b.pgAccept, b.pgRepOn, b.pgPay, b.shp]).toEqual([[], false, false, false, false, {}, {}]);
      const markup = html({ link: l });
      expect(markup).not.toMatch(/Pay now|Pay by card|<input|card-?number|cc-|<form/i);
      expect(markup).not.toContain(TOKEN);
      expect(markup).toContain("<button");
    });
  }

  it("a quote link is a documents link: no consent button and no lock; an agreement to review asks for consent and locks View until it is given", () => {
    const quote = bag({ link: link() });
    expect([quote.pgErNo, quote.pgErYes, quote.pgLocked, quote.pgLockId, quote.pgSign]).toEqual([false, false, false, "", false]);
    const review = link(KINDS[1]![1]);
    const before = bag({ link: review });
    expect([before.pgErNo, before.pgErYes, before.pgLocked, before.pgLockId, before.pgSign]).toEqual([true, false, true, "pg-lock", true]);
    const after = bag({ link: { ...review, consented: true } });
    expect([after.pgErNo, after.pgErYes, after.pgLocked, after.pgLockId, after.pgSign, after.pgErText]).toEqual([false, true, false, "", true, ""]);
    expect(html({ link: review })).toContain("Agree to electronic records above to open the documents.");
    expect(html({ link: { ...review, consented: true } })).not.toContain("Agree to electronic records above");
  });

  it("View opens the file by its fingerprint, and does nothing while the agreement's consent is open; I agree is the page's consent", () => {
    const seen: string[] = [];
    let agreed = 0;
    const act = { agree: () => void agreed++, view: (s: string) => void seen.push(s) };
    const open = bag({ link: link({ files: [{ kind: "invoice", title: "Invoice", sha256: SHA("2") }] }) }, act);
    (open.pgDocs as { view: () => void }[])[0]!.view();
    expect(seen).toEqual([SHA("2")]);
    const locked = bag({ link: link(KINDS[1]![1]) }, act);
    (locked.pgDocs as { view: () => void }[])[0]!.view();
    (locked.pgAgree as () => void)();
    expect([seen.length, agreed]).toEqual([1, 1]);
  });

  it("no files: the board says the documents are not ready", () => {
    expect(bag({ link: link({ files: [] }) }).pgNoDocs).toBe(true);
    expect(html({ link: link({ files: [] }) })).toContain("Your documents are not ready to open yet.");
  });

  it("the headings fall back to Your documents", () => {
    expect(headingOf({ purpose: "documents", files: [] })).toBe("Your documents");
    expect(headingOf({ purpose: "documents", files: [{ kind: "notice", title: "N", sha256: SHA("a") }] })).toBe("Your documents");
  });
});

describe("the line under the documents, and the busy state", () => {
  it("every documents link that is not an executed copy says print, sign and return (a change order too); the executed copy has its own line; an agreement to review has none", () => {
    for (const [name, over] of KINDS) {
      const l = link(over);
      const want = l.purpose === "review_and_sign" ? null : name === "executed" ? "executed" : "print";
      expect([name, noteOf(l)]).toEqual([name, want]);
    }
    expect(noteOf(link({ files: [{ kind: "change_order", title: "Change order", sha256: SHA("e") }] }))).toBe("print");
    expect(noteOf(link({ files: [] }))).toBe("print");
  });
  it("the notice of cancellation on its own has no line: it is not told to sign and return, and no other sentence is added to it", () => {
    const only = link({ files: [{ kind: "notice", title: "Notice of cancellation (two copies)", sha256: SHA("n") }] });
    expect(noteOf(only)).toBeNull();
    // With the contract (an agreement's own documents link) the line is as it was for every other documents link.
    expect(noteOf(link({ files: [{ kind: "contract", title: "Roof replacement agreement", sha256: SHA("c") }, { kind: "notice", title: "N", sha256: SHA("n") }] }))).toBe("print");
    const b = bag({ link: only });
    expect(b).toMatchObject({ pgOk: true, pgH1: "Your documents", pgSign: false, pgErNo: false, pgPayOn: false, pgHeldOn: false });
    expect((b.pgDocs as Array<{ title: string }>).map((d) => d.title)).toEqual(["Notice of cancellation (two copies)"]);
  });
  it("View is disabled while a call is in flight (the board's one flag), and only then without the consent hint's id", () => {
    const doc = link({ files: [{ kind: "change_order", title: "Change order", sha256: SHA("e") }] });
    const idle = bag({ link: doc });
    const busy = linkBag({ data: { link: doc }, act: NO_ACTIONS, busy: true });
    expect([idle.pgLocked, busy.pgLocked, busy.pgLockId]).toEqual([false, true, ""]);
    expect(renderToStaticMarkup(Board(idle))).not.toMatch(/<button[^>]*pg-btn[^>]*disabled/);
    expect(renderToStaticMarkup(Board(busy))).toMatch(/<button[^>]*pg-btn[^>]*disabled/);
    const review = link(KINDS[1]![1]);
    expect([isLocked(review), linkBag({ data: { link: { ...review, consented: true } }, act: NO_ACTIONS, busy: true }).pgLocked, linkBag({ data: { link: { ...review, consented: true } }, act: NO_ACTIONS }).pgLocked]).toEqual([true, true, false]);
    expect(linkBag({ data: { link: link({ files: [] }) }, act: NO_ACTIONS, busy: true }).pgLocked).toBe(false);
    expect(linkBag({ data: "loading", act: NO_ACTIONS, busy: true }).pgLocked).toBe(false);
  });
});

describe("the invoice's amount (the stored paper's own cents)", () => {
  const inv = (dueNowCents: string | null, payee = "Synthetic Roofing LLC") => link({ files: [{ kind: "invoice", title: "Invoice", sha256: SHA("2") }], invoice: { dueNowCents, payee } });
  it("shows the amount from the cents, with the check line, and no installment, staff note or oweing line", () => {
    const b = bag({ link: inv("1250000") });
    expect([b.pgPayOn, b.pgDueText, b.pgHeldOn, b.pgHeldText, b.pgOweOn, b.pgStaffOn, b.pgInst]).toEqual([true, "Amount due now: $12,500.00", true, "Pay by check to Synthetic Roofing LLC.", false, false, []]);
    const markup = html({ link: inv("1250000") });
    expect(markup).toContain("Amount due now: $12,500.00");
    expect(markup).toContain("Pay by check to Synthetic Roofing LLC.");
    expect(markup).not.toContain("The amount is the same whichever way you pay");
  });
  it("an unset amount is unknown, never $0.00; a stored zero is a known zero", () => {
    expect(bag({ link: inv(null) }).pgDueText).toBe("Amount due now: unknown");
    expect(html({ link: inv(null) })).not.toMatch(/\$0\.00/);
    expect(bag({ link: inv("0") }).pgDueText).toBe("Amount due now: $0.00");
    expect(bag({ link: inv("not a number") }).pgDueText).toBe("Amount due now: unknown");
    expect(bag({ link: inv("-5") }).pgDueText).toBe("Amount due now: unknown");
  });
  it("formats whole cents exactly", () => {
    expect(dollarsOf("5")).toBe("$0.05");
    expect(dollarsOf("100")).toBe("$1.00");
    expect(dollarsOf("123456789")).toBe("$1,234,567.89");
    expect(dollarsOf("")).toBeNull();
    expect(dollarsOf(null)).toBeNull();
  });
  it("without a payee there is no check line; a link that is not an invoice has no pay card", () => {
    expect(bag({ link: inv("100", "") }).pgHeldOn).toBe(false);
    const none = bag({ link: link() });
    expect([none.pgPayOn, none.pgDueText, none.pgHeldOn]).toEqual([false, "", false]);
    expect(html({ link: link() })).not.toContain("Amount due");
  });
  it("reads the invoice key from the public answer, and only that shape", () => {
    const d = dataOf(200, { purpose: "documents", simulated: false, contractor: {}, property: "p", files: [{ kind: "invoice", title: "Invoice", sha256: SHA("2") }], expires: {}, consented: false, wording: "w", invoice: { dueNowCents: "5", payee: "Co", extra: "x" } });
    expect(d).toMatchObject({ link: { invoice: { dueNowCents: "5", payee: "Co" } } });
    expect(JSON.stringify(d)).not.toContain("extra");
    expect(dataOf(200, { purpose: "documents", files: [], invoice: { dueNowCents: 5 } })).toMatchObject({ link: { invoice: { dueNowCents: null } } });
  });
});

describe("no state or kind draws a way to pay, a card field or the token", () => {
  const all: LinkData[] = [
    "loading", ...FAILS.map((f) => ({ fail: f }) as LinkData),
    ...KINDS.flatMap(([, over]) => [{ link: link(over) }, { link: link({ ...over, consented: true, signed: { typedName: "Pat", at: "now" } }) }] as LinkData[]),
    { link: link({ files: [{ kind: "invoice", title: "Invoice", sha256: SHA("2") }], invoice: { dueNowCents: null, payee: "Co" } }) },
    { link: link({ files: [] }) },
  ];
  it("renders none of Pay now, a card field, an input or the Questions contact", () => {
    for (const d of all) {
      const markup = html(d);
      expect(markup, JSON.stringify(d).slice(0, 60)).not.toMatch(/Pay now|Pay by card|Pay with card|Pagar|<input|card-?number|cc-|<form|mailto:|tel:\+/i);
      expect(markup).not.toContain(TOKEN);
      // the Questions card has no text and no contact in any state (live.css hides the card)
      expect(markup).not.toMatch(/Questions\?/);
      expect(markup).not.toContain("pg-pay-dh");
      expect(markup).not.toContain("pg-doc-h");
    }
  });
  it("the page itself draws no token and no form on the server", () => {
    const markup = renderToStaticMarkup(createElement(CustomerLinkPage));
    expect(markup).toContain("Opening your documents.");
    expect(markup).not.toMatch(/TOKEN|<input|<form/);
  });
});

describe("the token", () => {
  it("is read from the fragment only, 20 to 100 URL-safe characters", () => {
    expect(tokenOf(`#t=${TOKEN}`)).toBe(TOKEN);
    expect(tokenOf(`#x=1&t=${TOKEN}&y=2`)).toBe(TOKEN);
    expect(tokenOf("#t=short")).toBeNull();
    expect(tokenOf("")).toBeNull();
    expect(tokenOf(`#t=${"a".repeat(101)}`)).toBeNull();
    expect(tokenOf(`?t=${TOKEN}`)).toBeNull();
  });
  it("the hook keeps it out of every URL: each fetch goes to a fixed /api/public/link address, the token only in the header, no referrer, no cookie", () => {
    const src = read("app/pages/customer-link/data.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(src).toContain("x-rooftec-link");
    expect(src).toContain('credentials: "omit"');
    const calls = [...src.matchAll(/\bfetch\(/g)].length;
    expect(calls).toBe(2);
    expect([...src.matchAll(/referrerPolicy:\s*"no-referrer"/g)].length).toBe(calls);
    for (const m of src.matchAll(/\bfetch\(\s*(`[^`]*`|"[^"]*"|'[^']*')/g)) expect(m[1]!.slice(1)).toMatch(/^\/api\/public\/link/);
    expect(src).not.toMatch(/console\./);
    expect(src).not.toMatch(/localStorage|sessionStorage|document\.cookie/);
  });
});

describe("the page's words", () => {
  const dir = "app/pages/customer-link";
  const english = [...new Set(readdirSync(new URL(`../../${dir}`, import.meta.url)).filter((f) => /\.tsx?$/.test(f) && f !== "words.ts").flatMap((f) => [...read(`${dir}/${f}`).matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string)))];
  it("every t(…) and tp(…) sentence is a row in both word files, with the same value markers", () => {
    expect(english.length).toBeGreaterThan(30);
    const marks = (s: string) => [...s.matchAll(/\{\d#?\}/g)].map((m) => m[0]).join("");
    for (const e of english) {
      const k = wordKey(e);
      expect((en as Record<string, string>)[k]?.toLowerCase(), k).toBe(e.toLowerCase());
      expect((es as Record<string, string>)[k], k).toBeTruthy();
      expect(marks((es as Record<string, string>)[k]!), k).toBe(marks(e));
    }
  });
  it("no row of the page holds a pay button's text", () => {
    for (const e of english) expect(e).not.toMatch(/\bPay [Nn]ow\b|\bPay (?:by|with) [Cc]ard\b/);
  });
  it("the page's folder holds exactly its files", () => {
    expect(readdirSync(new URL(`../../${dir}`, import.meta.url)).sort()).toEqual(["CustomerLink.tsx", "bag.ts", "data.ts", "live.css", "words.ts"]);
  });
});

describe("a held sign (A33b3)", () => {
  const STAFF = "A lawyer has not approved the Spanish wording yet.";
  const CUSTOMER = "This agreement cannot be signed on this page right now. Please contact your contractor.";
  const held = new LinkError(409, "spanish_wording_not_lawyer_approved", STAFF);
  const state = (over: Partial<LinkState>): LinkState => ({
    data: { link: link({ purpose: "review_and_sign", simulated: true, consented: true, files: [{ kind: "contract", title: "Agreement", sha256: SHA("b") }] }) },
    busy: false, notice: null, actionError: null, signed: null, signHeld: false, agree: () => {}, view: () => {}, sign: () => {}, ...over,
  });
  it("the 409 code maps to a customer sentence, never the server's staff sentence, and marks the sign as held", () => {
    expect(failureOf(held)).toEqual({ message: CUSTOMER, signHeld: true });
    expect(failureOf(held).message).not.toContain("lawyer");
  });
  it("any other answer keeps the server's message, or the page's own fallback", () => {
    expect(failureOf(new LinkError(400, "invalid", "Type your name, 1 to 120 characters."))).toEqual({ message: "Type your name, 1 to 120 characters.", signHeld: false });
    expect(failureOf(new LinkError(409, "document_mismatch", ""))).toEqual({ message: "That did not work. Try again.", signHeld: false });
    expect(failureOf(new Error("x")).signHeld).toBe(false);
  });
  it("the page draws the typed-name form before the hold, and after it the customer sentence and no input", () => {
    const before = renderToStaticMarkup(createElement(CustomerLinkView, { s: state({}) }));
    expect(before).toContain('id="typed-name"');
    const f = failureOf(held);
    const after = renderToStaticMarkup(createElement(CustomerLinkView, { s: state({ actionError: f.message, signHeld: f.signHeld }) }));
    expect(after).toContain(CUSTOMER);
    expect(after).toContain('role="alert"');
    expect(after).not.toContain(STAFF);
    expect(after).not.toMatch(/<input|<form|typed-name/);
  });
  it("a signed link still shows its signed note when the hold shows", () => {
    const s = state({ signHeld: true, data: { link: link({ purpose: "review_and_sign", simulated: true, consented: true, signed: { typedName: "Pat", at: "now" }, files: [{ kind: "contract", title: "A", sha256: SHA("b") }] }) } });
    expect(renderToStaticMarkup(createElement(CustomerLinkView, { s }))).toContain("signed-note");
  });
});
