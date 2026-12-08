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

  // Sign in: a refusal, the forgotten-password note, the invite page's refusal and old-invite view, access ended.
  signIn("empty", "/sign-in", undefined, "#pg-err", [{ click: ".pg-pri" }]),
  signIn("forgot", "/sign-in", undefined, ".pg-note", [{ click: 'button[aria-expanded="false"]' }]),
  signIn("short-password", "/set-password", "#state=invite", "#pg-err", [{ fill: ["#pg-n1", "abc"] }, { click: ".pg-pri" }]),
  signIn("old-invite", "/set-password", "#state=invite", "#pg-err", [{ click: 'button.pg-link:has-text("old invite")' }]),
  signIn("ended", "/sign-in#state=ended", "#state=ended", ".pg-text", []),

  // The Customer document, a kind each (the quote's older version, the notice, the execution record, the change order,
  // the invoice, the receipt, the work order, the certificate, the warranty, the pick list, the inspection report), in
  // Español, and as the General contractor, who is refused a contract (the page shows the refusal heading, not the "Viewing as" bar).
  doc("quote-1041-v1", "#pg-h1"),
  doc("notice-1039", "#pg-h1"),
  doc("execrec-1039", "#pg-h1"),
  doc("changeorder-1036-v3", "#pg-h1"),
  doc("invoice-1032-deposit", "#pg-h1"),
  doc("receipt-1032-deposit", "#pg-h1"),
  doc("workorder-1036-v1", "#pg-h1"),
  doc("certificate-1032", "#pg-h1"),
  doc("warranty-1032", "#pg-h1"),
  doc("picklist-1036", "#pg-h1"),
  doc("inspection-1041", "#pg-h1"),
  doc("notice-1041", "#pg-h1", { hash: "lang=es", as: "notice-1041-es" }),
  doc(DEFAULT_DOCUMENT, "#pg-deny-h", { storage: GC, as: "contract-1039-gc" }),

  // The Customer link page: the other link kinds, two failure states, the document sheet and the agreement to electronic records.
  link("agreement-1041", "link=agreement-1041", "#pg-h1"),
  link("executed-1039", "link=executed-1039", "#pg-h1"),
  link("changeorder-1036", "link=changeorder-1036", "#pg-h1"),
  link("closeout-1032", "link=closeout-1032", "#pg-h1"),
  link("invoice-1032", "link=invoice-1032", "#pg-h1"),
  link("expired", "link=review-1041&state=expired", "#pg-h1"),
  link("bad", "link=bad", "#pg-h1"),
  link("document-sheet", "link=executed-1039", sheet("PG-DOC"), [{ click: "#pg-v-contract-1039" }]),
  link("agreed", "link=agreement-1041", ".pg-done", [{ click: ".pg-big" }]),
];
