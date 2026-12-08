// A8a's cases (plan 4.1: Sign in, the Customer document and the Customer link page): see capture.ts for what a case is.
// Kept in its own file so the parallel lanes' rows do not meet in one list; capture.ts adds them to CASES.
//
// Picture budget (plan 1.5 caps the pictures): the plan asks for these three boards at 390 x 844, the Document also at
// 1440 x 900, so those are the five plain pictures, whole pages (Sign in's invite state, `#state=invite`, is the page
// at /set-password and is a plain page too). Every other view (a state, a document kind, a role view, a sheet) is the
// first screen only, and the documents at 1440 x 900, as the plan names for that board.
//
// Not compared: a refusal that comes from a timer (Sign in's "That email and password do not match a member" arrives
// 600 ms after the press, Save's "Saved" 500 ms after), the pay sheet (PG-PAY: no installment is both invoiced and not held in the
// sample data until the walk makes the final invoice, so the invoice link offers no "Pay now"), and the Customer link's receipt and credit-memo links, whose papers the Document cases draw.
import type { Case, Step } from "./capture";

const wide = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const first = { firstScreen: true } as const;
const sheet = (id: string) => `[data-sh-pop="${id}"]`;
const GC = { "rooftec.viewAs": "gc" };
const viewAs = (v: string) => ({ "rooftec.viewAs": v });
/**
 * Facts the walk writes into the story store (`rooftec.story.v1`), set before the page's first script on both sides like
 * any case storage (capture.ts `newCaseContext`): the design and the app read the same key the same way (registry `story()`).
 * They make the papers a link lists "stored": a customer never sees a preview, so without them those links draw the empty list.
 */
const story = (...facts: [string, unknown][]) => ({ "rooftec.story.v1": JSON.stringify(facts.map(([k, v]) => ({ k, v, at: "Nov 14, 10:12 am" }))) });
/** P-1041's agreement prepared (the Agreement tab's record): its contract and its notice become stored papers. */
const PREPARED_1041 = story([
  "1041.agreementPrepared",
  { v: 2, signers: [{ name: "Morgan Tate", rel: "Owner" }], paper: "Paper", own: "Deed checked on Nov 13", by: "Carson DeYoung", at: "Sat Nov 14, 10:20 am", t: "10:20 am", appr: "Approved by Carson, 10:31 am", storm: "yes", ins: "no", lang: "English" },
]);
/** P-1036's change order v3 approved by the Owner: the change order becomes a stored paper. */
const APPROVED_1036 = story(["1036.changeOrderApproved", "Approved by Carson DeYoung, Nov 14, 10:00 am"]);
/** P-1032's completion certificate and warranty stored (version 1 each). */
const STORED_1032 = story(["1032.docs", { certificate: [{ v: 1, by: "Carson DeYoung", at: "Nov 14, 10:00 am" }], warranty: [{ v: 1, by: "Carson DeYoung", at: "Nov 14, 10:01 am" }] }]);

/** The document the Document board shows when its hash names none (Document.logic: `o.doc === undefined`). */
export const DEFAULT_DOCUMENT = "contract-1039";
/** The link the Customer link board shows when its hash names none (Customer-Link.logic: `review-1041`). */
export const DEFAULT_LINK = "review-1041";

/** One Sign in view at 390 x 844: its address, its design hash, what must be on screen, the steps that open it. */
const signIn = (id: string, app: string, designHash: string | undefined, shows: string, steps: Step[]): Case => ({
  id: `signin-${id}-390x844`,
  board: "SignIn",
  app,
  ...(designHash ? { designHash } : {}),
  ...phone,
  steps,
  shows,
  ...first,
});

/** One document at 1440 x 900 (the first screen), at the address plan 1.2 gives it (`/documents/<id>`); `hash` is the rest of the design's hash. */
const doc = (id: string, shows: string, more: Partial<Case> & { hash?: string; as?: string } = {}): Case => {
  const { hash, as, ...rest } = more;
  return {
    id: `document-${as ?? id}`,
    board: "Document",
    app: `/documents/${id}${hash ? "#" + hash : ""}`,
    designHash: `#doc=${id}${hash ? "&" + hash : ""}`,
    ...wide,
    shows,
    ...first,
    ...rest,
  };
};

/** One Customer link view at 390 x 844: the link and its state are the design's own hash (`#link=<kind>&state=<state>`), also the app's. */
const link = (id: string, hash: string, shows: string, steps: Step[] = [], more: Partial<Case> = {}): Case => ({
  id: `customer-link-${id}-390x844`,
  board: "Customer-Link",
  app: `/l#${hash}`,
  designHash: `#${hash}`,
  ...phone,
  steps,
  shows,
  ...first,
  ...more,
});

export const A8A: Case[] = [
  // The plain artboards, whole pages: the three at 390 x 844 (Sign in as the invite page too), the Document also at 1440.
  { id: "signin-390x844", board: "SignIn", app: "/sign-in", ...phone },
  { id: "set-password-390x844", board: "SignIn", app: "/set-password", designHash: "#state=invite", ...phone },
  { id: "customer-link-390x844", board: "Customer-Link", app: "/l", ...phone },
  { id: "document-390x844", board: "Document", app: `/documents/${DEFAULT_DOCUMENT}`, ...phone },
  { id: "document-1440x900", board: "Document", app: `/documents/${DEFAULT_DOCUMENT}`, ...wide },

  // Sign in: a refusal, the forgotten-password note, the invite page's refusals and old-invite view, access ended.
  signIn("empty", "/sign-in", undefined, "#pg-err", [{ click: ".pg-pri" }]),
  signIn("forgot", "/sign-in", undefined, ".pg-note", [{ click: 'button[aria-expanded="false"]' }]),
  signIn("short-password", "/set-password", "#state=invite", "#pg-err", [{ fill: ["#pg-n1", "abc"] }, { click: ".pg-pri" }]),
  signIn("passwords-differ", "/set-password", "#state=invite", '#pg-err:has-text("The two passwords differ")', [{ fill: ["#pg-n1", "roofing-2026"] }, { fill: ["#pg-n2", "roofing-2027"] }, { click: ".pg-pri" }]),
  signIn("old-invite", "/set-password", "#state=invite", "#pg-err", [{ click: 'button.pg-link:has-text("old invite")' }]),
  signIn("ended", "/sign-in#state=ended", "#state=ended", ".pg-text", []),

  // The Customer document, a kind each (the quote's older version, the notice, the execution record, the change order,
  // the invoice, the receipt, the work order, the certificate, the warranty, the pick list, the inspection report), in
  // Español, and as the General contractor, the Project manager and Sales, who are refused (the page shows the refusal heading, not the "Viewing as" bar). Each
  // `shows` names the heading its kind draws, so a page that ignored the id would fail it. Then the page's own states: the
  // "Left off this document" popover, the send sheet (P-31) and a document that is not on file.
  doc("quote-1041-v1", '#pg-h1:has-text("Quote, P-1041 v1")'),
  doc("notice-1039", '#pg-h1:has-text("notice of cancellation")'),
  doc("execrec-1039", '#pg-h1:has-text("Execution record")'),
  doc("changeorder-1036-v3", '#pg-h1:has-text("Change order v3")'),
  doc("invoice-1032-deposit", '#pg-h1:has-text("Deposit invoice")'),
  doc("receipt-1032-deposit", '#pg-h1:has-text("Deposit receipt")'),
  doc("workorder-1036-v1", '#pg-h1:has-text("Work order v1")'),
  doc("certificate-1032", '#pg-h1:has-text("Completion certificate")'),
  doc("warranty-1032", '#pg-h1:has-text("Warranty, P-1032")'),
  doc("picklist-1036", '#pg-h1:has-text("Pick list")'),
  doc("inspection-1041", '#pg-h1:has-text("Inspection report")'),
  doc("notice-1041", 'text="Su derecho a cancelar, en palabras sencillas"', { hash: "lang=es", as: "notice-1041-es" }),
  doc(DEFAULT_DOCUMENT, "#pg-deny-h", { storage: GC, as: "contract-1039-gc" }),
  doc("invoice-1032-deposit", '#pg-deny-h:has-text("for the Owner")', { storage: viewAs("pm"), as: "invoice-1032-deposit-pm" }),
  doc(DEFAULT_DOCUMENT, '#pg-deny-h:has-text("not yours")', { storage: viewAs("sales-eli"), as: "contract-1039-sales" }),
  doc("nothing-1000", "#pg-none-h", { as: "not-on-file" }),
  doc(DEFAULT_DOCUMENT, sheet("PG-LEFT"), { steps: [{ click: 'button[aria-controls="pg-left"]' }], as: "contract-1039-left-off" }),
  doc(DEFAULT_DOCUMENT, sheet("P-31"), { steps: [{ click: 'button:has-text("Send by email")' }], as: "contract-1039-send" }),

  // The Customer link page: the other link kinds, the failure states, the staff view, the document sheet and the
  // agreement to electronic records. A link lists only stored papers, so the agreement, change order and completion
  // links are seeded with the story facts that store their papers (above); each `shows` names a stored paper's view button (drawn only for a stored paper; the heading is drawn from the kind even for an empty list).
  link("agreement-1041", "link=agreement-1041", "#pg-v-contract-1041", [], { storage: PREPARED_1041 }),
  link("executed-1039", "link=executed-1039", '#pg-h1:has-text("Your signed agreement")'),
  link("changeorder-1036", "link=changeorder-1036", "#pg-v-changeorder-1036-v3", [], { storage: APPROVED_1036 }),
  link("closeout-1032", "link=closeout-1032", "#pg-v-certificate-1032", [], { storage: STORED_1032 }),
  link("invoice-1032", "link=invoice-1032", '#pg-h1:has-text("Your invoice")'),
  link("expired", "link=review-1041&state=expired", '#pg-h1:has-text("This link has expired")'),
  link("withdrawn", "link=review-1041&state=withdrawn", '#pg-h1:has-text("withdrawn by your contractor")'),
  link("notcurrent", "link=review-1041&state=notcurrent", '#pg-h1:has-text("no longer current")'),
  link("bad", "link=bad", '#pg-h1:has-text("This page opens from the link")'),
  link("staff-invoice-pm", "link=invoice-1032", '.pg-note:has-text("Viewing as")', [], { storage: viewAs("pm") }),
  link("refused-paper-gc", "link=executed-1039", '.pg-note:has-text("office and sales")', [], { storage: GC }),
  link("sign-block", "link=agreement-1041", "#pg-sig-h", [{ press: "End" }], { storage: PREPARED_1041 }),
  link("document-sheet", "link=executed-1039", sheet("PG-DOC"), [{ click: "#pg-v-contract-1039" }]),
  link("agreed", "link=agreement-1041", ".pg-done", [{ click: ".pg-big" }], { storage: PREPARED_1041 }),
];
