// A8b's pixel cases (tests/visual/cases-a8b.ts): the three plain phones are whole pages at 390 x 844 and at 430 x 932, the
// crew phone is also whole in Español, every other view is the first screen only and names what it shows, and the three
// phones are in the canvas gate.
import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { addressFor, FIXED } from "../../app/sample/addresses";
import { PAGES } from "../e2e/canvas-gate/pages";
import { CASES } from "../visual/capture";
import { A8B } from "../visual/cases-a8b";

const ROOT = path.resolve(__dirname, "../..");
const BOARDS = ["Field-Sales", "Survey2-Crew", "Canvass-Phone", "_Shell"];
const whole = (c: (typeof CASES)[number]) => !c.firstScreen;
const byId = (id: string) => A8B.find((c) => c.id === id)!;

describe("A8b cases", () => {
  it("has the three plain phones whole at 390 x 844 and at 430 x 932, and the crew phone whole in Español", () => {
    expect(A8B.filter(whole).map((c) => c.id)).toEqual(["sales-390x844", "crew-390x844", "canvass-phone-390x844", "sales-430x932", "crew-430x932", "canvass-phone-430x932", "crew-es-390x844"]);
    for (const c of A8B.filter(whole).filter((x) => x.id !== "crew-es-390x844")) expect([c.storage, c.props, c.steps, c.shows], c.id).toEqual([undefined, undefined, undefined, undefined]);
    for (const c of A8B.filter(whole)) expect([c.width, c.height], c.id).toEqual(c.id.endsWith("430x932") ? [430, 932] : [390, 844]);
    expect(byId("crew-es-390x844").props).toEqual({ language: "Español" });
    // The wider phone is a wider window on the same page: the same address and board as the 390 picture.
    for (const b of ["sales", "crew", "canvass-phone"]) expect([byId(`${b}-430x932`).board, byId(`${b}-430x932`).app]).toEqual([byId(`${b}-390x844`).board, byId(`${b}-390x844`).app]);
  });

  it("makes every other view a first screen that names what it shows, with a different id each", () => {
    const extra = A8B.filter((c) => !whole(c));
    expect(extra.length).toBeGreaterThanOrEqual(20);
    expect(extra.length).toBeLessThanOrEqual(45);
    for (const c of extra) expect(c.shows, `${c.id} names what it shows`).toBeTruthy();
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
    expect(A8B.every((c) => CASES.includes(c))).toBe(true);
  });

  it("names on every screen case the heading it draws and on every role case the element the role changes, never the bare #pg-h1", () => {
    for (const c of A8B) expect(c.shows ?? "x", c.id).not.toBe("#pg-h1");
    for (const c of A8B.filter((x) => x.shows?.startsWith("#pg-h1"))) expect(c.shows, c.id).toMatch(/^#pg-h1:has-text\("[^"]{4,}"\)$/);
    // Each role case: the General contractor's refusal, the Project manager's gate and read-only lines, the Owner's extra button.
    expect(byId("sales-gate-gc-390x844")).toMatchObject({ storage: { "rooftec.viewAs": "gc" }, shows: "#sh-perm-h" });
    expect(byId("sales-gate-pm-390x844")).toMatchObject({ storage: { "rooftec.viewAs": "pm" }, shows: expect.stringContaining("#pg-gate-h:has-text(") });
    expect(byId("canvass-phone-gate-gc-390x844")).toMatchObject({ storage: { "rooftec.viewAs": "gc" }, shows: "#sh-perm-h" });
    expect(byId("canvass-phone-pm-390x844").shows).toContain("No peddler license on file");
    expect(byId("crew-pm-390x844").shows).toContain("Read only");
    expect(byId("crew-owner-uploads-390x844").shows).toContain("Recover photos");
    for (const id of ["crew-pm-390x844", "crew-owner-uploads-390x844", "sales-gate-pm-390x844", "canvass-phone-pm-390x844"]) expect(byId(id).storage, id).toBeDefined();
  });

  it("names the state element on every connection and sheet case", () => {
    for (const c of A8B.filter((x) => x.props?.connection === "offline")) expect(c.shows, c.id).toMatch(/pg-pill\.is-off|#pg-lock-h|#pg-u-why|#pg-ban|sh-toast:has-text\("saved on this phone"\)/);
    expect(byId("crew-back-online-390x844")).toMatchObject({ steps: [{ click: 'button:has-text("Try again")' }], shows: expect.stringContaining("Back online. Uploading") });
    expect(byId("crew-back-online-390x844").props).toBeUndefined();
    for (const c of A8B.filter((x) => x.steps?.length && /^\[data-sh-pop/.test(x.shows ?? ""))) expect(c.shows, c.id).toMatch(/P-15|P-102|PG-HELP|PG-WO|PG-HC|PG-MSG|PG-PROF|P-100|PG-ASK|PG-COPY/);
    expect(byId("canvass-phone-interested-390x844").shows).toContain("Interested recorded");
  });

  it("covers the Español pictures: the crew phone whole, and the shell template at both sizes", () => {
    expect(byId("crew-es-390x844").shows).toContain("Su día");
    for (const id of ["shell-es-1440x900", "shell-es-390x844"]) expect(byId(id), id).toMatchObject({ board: "_Shell", app: "/shell", props: { language: "Español" }, firstScreen: true });
  });

  it("renders a board the pinned design holds, at the address the design's own link maps to", () => {
    for (const c of A8B) {
      expect(BOARDS, c.id).toContain(c.board);
      expect(existsSync(path.join(ROOT, "design/canvas/v1", `${c.board}.dc.html`)), c.board).toBe(true);
      const to = c.app.split("#")[0]!;
      expect(addressFor(c.board, c.designHash ?? ""), c.id).toBe(to);
      expect(FIXED[c.board], c.id).toBe(to);
      // The app opens its own address; the design opens the board with the hash. The two name the same state.
      if (c.designHash) expect(c.app, c.id).toBe(to + c.designHash);
    }
    expect([FIXED["Field-Sales"], FIXED["Survey2-Crew"], FIXED["Canvass-Phone"]]).toEqual(["/sales", "/crew", "/canvass/phone"]);
  });

  it("has the three phones in the canvas gate at depth top", () => {
    expect(PAGES.find((p) => p.board === "Field-Sales")).toMatchObject({ path: "/sales", depth: "top" });
    expect(PAGES.find((p) => p.board === "Survey2-Crew")).toMatchObject({ path: "/crew", depth: "top" });
    expect(PAGES.find((p) => p.board === "Canvass-Phone")).toMatchObject({ path: "/canvass/phone", depth: "top" });
  });
});
