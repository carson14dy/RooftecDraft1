// A8a's pixel cases (tests/visual/cases-a8a.ts): the three plain artboards are whole pages (the Document also at 1440),
// every other view is the first screen only and names what it shows, and the pages are in the canvas gate.
import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { addressFor, FIXED, pickBoard } from "../../app/sample/addresses";
import { PAGES } from "../e2e/canvas-gate/pages";
import { popupCountFault } from "../e2e/canvas-gate/run";
import { CASES } from "../visual/capture";
import { A8A, DEFAULT_DOCUMENT, DEFAULT_LINK } from "../visual/cases-a8a";

const ROOT = path.resolve(__dirname, "../..");
const BOARDS = ["SignIn", "Document", "Customer-Link"];
const plain = (c: (typeof CASES)[number]) => !c.firstScreen;

describe("A8a cases", () => {
  it("has the plain artboards, whole, at 390 x 844 and the Document also at 1440 x 900", () => {
    expect(A8A.filter(plain).map((c) => c.id)).toEqual(["signin-390x844", "set-password-390x844", "customer-link-390x844", "document-390x844", "document-1440x900"]);
    for (const c of A8A.filter(plain)) expect([c.storage, c.props, c.steps, c.shows], c.id).toEqual([undefined, undefined, undefined, undefined]);
    for (const c of A8A.filter(plain)) expect([c.width, c.height], c.id).toEqual(c.id.endsWith("1440x900") ? [1440, 900] : [390, 844]);
  });

  it("makes every other view a first screen that names what it shows, with a different id each", () => {
    const extra = A8A.filter((c) => !plain(c));
    expect(extra.length).toBeGreaterThanOrEqual(15);
    expect(extra.length).toBeLessThanOrEqual(45);
    for (const c of extra) expect(c.shows, `${c.id} names what it shows`).toBeTruthy();
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
    expect(A8A.every((c) => CASES.includes(c))).toBe(true);
  });

  it("names on every kind and failure case the heading it draws, not the bare #pg-h1 that every paper has (and the link page's busy state shows)", () => {
    for (const c of A8A.filter((x) => !plain(x))) {
      expect(c.shows, c.id).not.toBe("#pg-h1");
      if (/^(document-|customer-link-)/.test(c.id) && c.shows!.startsWith("#pg-h1")) expect(c.shows, c.id).toMatch(/^#pg-h1:has-text\("[^"]{4,}"\)$/);
    }
  });

  it("seeds the story facts that store the papers the agreement, change order and completion links list (a link never lists a preview)", () => {
    const facts = (id: string) => (JSON.parse(A8A.find((c) => c.id === id)!.storage!["rooftec.story.v1"]!) as { k: string }[]).map((f) => f.k);
    expect(facts("customer-link-agreement-1041-390x844")).toEqual(["1041.agreementPrepared"]);
    expect(facts("customer-link-changeorder-1036-390x844")).toEqual(["1036.changeOrderApproved"]);
    expect(facts("customer-link-closeout-1032-390x844")).toEqual(["1032.docs"]);
    // The heading is drawn from the link kind even for an empty list, so `shows` is a stored paper's view button (`pg-v-<id>`), drawn only for a stored paper.
    const shows = (id: string) => A8A.find((c) => c.id === id)!.shows;
    expect(shows("customer-link-agreement-1041-390x844")).toBe("#pg-v-contract-1041");
    expect(shows("customer-link-changeorder-1036-390x844")).toBe("#pg-v-changeorder-1036-v3");
    expect(shows("customer-link-closeout-1032-390x844")).toBe("#pg-v-certificate-1032");
  });

  it("covers the states of the first review: the popover, the send sheet, not on file, the Project manager and Sales refusals, the link's failures, staff bar, refused paper and sign block, and the differing passwords", () => {
    const ids = A8A.map((c) => c.id);
    for (const id of [
      "document-contract-1039-left-off", "document-contract-1039-send", "document-not-on-file", "document-invoice-1032-deposit-pm", "document-contract-1039-sales",
      "customer-link-withdrawn-390x844", "customer-link-notcurrent-390x844", "customer-link-staff-invoice-pm-390x844", "customer-link-refused-paper-gc-390x844", "customer-link-sign-block-390x844",
      "signin-passwords-differ-390x844",
    ]) expect(ids, id).toContain(id);
  });

  it("renders a board the pinned design holds, at the address the design's own link maps to", () => {
    for (const c of A8A) {
      expect(BOARDS, c.id).toContain(c.board);
      expect(existsSync(path.join(ROOT, "design/canvas/v1", `${c.board}.dc.html`)), c.board).toBe(true);
      // The app opens its own address; the design opens the board with the hash. The two name the same state.
      const hash = c.designHash ?? "";
      const to = c.app.split("#")[0]!;
      if (c.board === "Document") expect(addressFor("Document", hash), c.id).toBe(to);
      else if (c.board === "SignIn") expect(addressFor("SignIn", hash), c.id).toBe(to);
      else expect(FIXED["Customer-Link"], c.id).toBe(to);
    }
    // The design's defaults: the document and link its hash names none for.
    expect(addressFor("Document", "")).toBe(`/documents/${DEFAULT_DOCUMENT}`);
    expect(CASES.find((c) => c.id === "customer-link-390x844")!.app).toBe("/l");
    expect(DEFAULT_LINK).toBe("review-1041");
  });

  it("gives the app the hash the design has, so the board reads the same state on both sides", () => {
    for (const c of A8A.filter((x) => x.board === "Document" && x.designHash)) {
      const id = c.app.slice("/documents/".length).split("#")[0]!;
      const appHash = c.app.includes("#") ? "#" + c.app.split("#")[1] : "";
      const p = pickBoard("documents/:doc", "Document", { doc: id }, "", appHash, () => "Survey2-Project");
      const effective = id === DEFAULT_DOCUMENT && !appHash ? "" : (p.hash ?? appHash);
      if (effective) expect(effective.replace(/^#/, "").split("&").sort(), c.id).toEqual(c.designHash!.replace(/^#/, "").split("&").sort());
    }
    for (const c of A8A.filter((x) => x.board === "Customer-Link" && x.designHash)) expect(c.app, c.id).toBe("/l" + c.designHash);
    expect(A8A.find((c) => c.id === "set-password-390x844")).toMatchObject({ app: "/set-password", designHash: "#state=invite" });
    expect(pickBoard("set-password", "SignIn", {}, "", "", () => "Survey2-Project").hash).toBe("#state=invite");
  });

  it("covers Sign in's states, the document kinds, Español, a role view and the link page's kinds and failures", () => {
    const ids = A8A.map((c) => c.id);
    for (const id of ["signin-empty-390x844", "signin-forgot-390x844", "signin-short-password-390x844", "signin-old-invite-390x844", "signin-ended-390x844"]) expect(ids, id).toContain(id);
    // Eleven document kinds besides the contract, each its own paper; the notice again in Español; the contract as the General contractor.
    const kinds = A8A.filter((c) => c.board === "Document" && !plain(c) && !c.id.includes("not-on-file")).map((c) => c.app.split("#")[0]!.split("/")[2]!.split("-")[0]);
    expect([...new Set(kinds)].sort()).toEqual(["certificate", "changeorder", "contract", "execrec", "inspection", "invoice", "notice", "picklist", "quote", "receipt", "warranty", "workorder"]);
    expect(A8A.find((c) => c.id === "document-notice-1041-es")).toMatchObject({ app: "/documents/notice-1041#lang=es", designHash: "#doc=notice-1041&lang=es" });
    expect(A8A.find((c) => c.id === "document-contract-1039-gc")).toMatchObject({ storage: { "rooftec.viewAs": "gc" }, shows: "#pg-deny-h" });
    const links = A8A.filter((c) => c.board === "Customer-Link").map((c) => c.designHash);
    expect(links).toEqual(expect.arrayContaining(["#link=agreement-1041", "#link=executed-1039", "#link=changeorder-1036", "#link=closeout-1032", "#link=invoice-1032", "#link=review-1041&state=expired", "#link=bad"]));
    // The sheets: the link page's PG-DOC, and the Document's PG-LEFT popover and P-31 send sheet.
    for (const c of A8A.filter((x) => x.steps?.length && /^\[data-sh-pop/.test(x.shows ?? ""))) expect(c.shows, c.id).toMatch(c.board === "Customer-Link" ? /PG-DOC/ : /PG-LEFT|P-31/);
  });

  it("has the three pages in the canvas gate at depth top (Sign in declares no popup)", () => {
    expect(PAGES.find((p) => p.board === "Document")).toMatchObject({ path: "/documents/contract-1039", depth: "top" });
    expect(PAGES.find((p) => p.board === "SignIn")).toMatchObject({ path: "/sign-in", depth: "top", popups: false });
    expect(PAGES.find((p) => p.board === "Customer-Link")).toMatchObject({ path: "/l#link=executed-1039", depth: "top" });
    expect(PAGES.find((p) => p.board === "Customer-Link")!.popups).toBeUndefined();
  });

  it("check 8's count rule: a page with popups: false fails if any popup opens; a default page fails if none does", () => {
    expect(popupCountFault({ popups: false }, 0)).toBeNull();
    expect(popupCountFault({ popups: false }, 1)).toMatch(/declares no popup/);
    expect(popupCountFault({}, 0)).toMatch(/looked at nothing/);
    expect(popupCountFault({}, 3)).toBeNull();
  });
});
