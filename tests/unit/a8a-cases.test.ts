// A8a's pixel cases (tests/visual/cases-a8a.ts): the three plain artboards are whole pages (the Document also at 1440),
// every other view is the first screen only and names what it shows, and the pages are in the canvas gate.
import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { addressFor, FIXED, pickBoard } from "../../app/sample/addresses";
import { PAGES } from "../e2e/canvas-gate/pages";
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
    expect(extra.length).toBeLessThanOrEqual(30);
    for (const c of extra) expect(c.shows, `${c.id} names what it shows`).toBeTruthy();
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
    expect(A8A.every((c) => CASES.includes(c))).toBe(true);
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
    const kinds = A8A.filter((c) => c.board === "Document" && !plain(c)).map((c) => c.app.split("#")[0]!.split("/")[2]!.split("-")[0]);
    expect([...new Set(kinds)].sort()).toEqual(["certificate", "changeorder", "contract", "execrec", "inspection", "invoice", "notice", "picklist", "quote", "receipt", "warranty", "workorder"]);
    expect(A8A.find((c) => c.id === "document-notice-1041-es")).toMatchObject({ app: "/documents/notice-1041#lang=es", designHash: "#doc=notice-1041&lang=es" });
    expect(A8A.find((c) => c.id === "document-contract-1039-gc")).toMatchObject({ storage: { "rooftec.viewAs": "gc" }, shows: "#pg-deny-h" });
    const links = A8A.filter((c) => c.board === "Customer-Link").map((c) => c.designHash);
    expect(links).toEqual(expect.arrayContaining(["#link=agreement-1041", "#link=executed-1039", "#link=changeorder-1036", "#link=closeout-1032", "#link=invoice-1032", "#link=review-1041&state=expired", "#link=bad"]));
    for (const c of A8A.filter((x) => x.steps?.length && /^\[data-sh-pop/.test(x.shows ?? ""))) expect(c.board, c.id).toBe("Customer-Link");
  });

  it("has the Document in the canvas gate at depth top (Sign in and the link page are not: no popup, and a 250 ms load state)", () => {
    expect(PAGES.find((p) => p.board === "Document")).toMatchObject({ path: "/documents/contract-1039", depth: "top" });
    for (const b of ["SignIn", "Customer-Link"]) expect(PAGES.find((p) => p.board === b), b).toBeUndefined();
  });
});
