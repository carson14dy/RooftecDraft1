// A7c's pixel cases (tests/visual/cases-a7c.ts): the plain artboards are whole pages as the Owner at both sizes, every
// other view is the first screen only and names what it shows, and the pages are in the canvas gate.
import { describe, expect, it } from "vitest";

import { PAGES } from "../e2e/canvas-gate/pages";
import { CASES } from "../visual/capture";

const mine = CASES.filter((c) => /^(maps|canvass(?!-phone)|pricebook)-/.test(c.id));
const plain = (c: (typeof CASES)[number]) => !c.firstScreen;

describe("A7c cases", () => {
  it("has the plain artboards, whole, as the Owner, at both sizes", () => {
    for (const [id, board, app] of [
      ["maps-1440x900", "Maps", "/maps"],
      ["maps-390x844", "Maps", "/maps"],
      ["canvass-1440x900", "Canvass", "/canvass"],
      ["canvass-390x844", "Canvass", "/canvass"],
      ["pricebook-1440x900", "Pricebook", "/pricebook"],
      ["pricebook-390x844", "Pricebook", "/pricebook"],
    ]) {
      const c = CASES.find((x) => x.id === id);
      expect(c, id).toMatchObject({ board, app, width: Number(id!.split("-").pop()!.split("x")[0]), height: Number(id!.split("x").pop()) });
      expect([c!.firstScreen, c!.storage, c!.props, c!.steps]).toEqual([undefined, undefined, undefined, undefined]);
    }
    expect(mine.filter(plain)).toHaveLength(6);
  });

  it("makes every other view a first screen that names what it shows, with a different id each", () => {
    const extra = mine.filter((c) => !plain(c));
    expect(extra.length).toBeGreaterThanOrEqual(40);
    for (const c of extra) expect(c.shows, `${c.id} names what it shows`).toBeTruthy();
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
  });

  it("covers each role view, the panel states and each page's sheets", () => {
    for (const board of ["Maps", "Canvass", "Pricebook"]) {
      const of = mine.filter((c) => c.board === board);
      // Gabe (Sales) on each page; the General contractor where his view differs (Pricebook shows costs, Canvass is read
      // only with a licence line of its own, Maps' property drawer has no watch button); Eli and the Project manager on
      // Pricebook; the Project manager's door counts on Canvass.
      const roles = { Maps: ["gc", "sales-gabe"], Canvass: ["gc", "pm", "sales-gabe"], Pricebook: ["gc", "pm", "sales-eli", "sales-gabe"] }[board]!;
      expect([...new Set(of.map((c) => c.storage?.["rooftec.viewAs"]).filter(Boolean))].sort()).toEqual(roles);
      // Each role case (the two Canvass ones scroll to the line the role changes) shows the "Viewing as" banner, so it fails if the role was not applied.
      for (const c of of.filter((x) => x.storage?.["rooftec.viewAs"] && !/^canvass-(gc|pm)$/.test(x.id))) expect(c.shows, c.id).toContain(".sh-vab");
      expect(new Set(of.map((c) => c.props?.panelState ?? c.props?.connection).filter(Boolean))).toEqual(new Set(["first use", "loading", "unavailable", "offline"]));
    }
  });

  it("leaves the Canvass phone to A8b (plan 4.1): every Canvass-Phone case is `canvass-phone-…`, from cases-a8b.ts, and none is counted here", () => {
    const phone = CASES.filter((c) => c.board === "Canvass-Phone");
    expect(phone.length).toBeGreaterThan(0);
    for (const c of phone) expect(c.id, c.id).toMatch(/^canvass-phone-/);
    expect(mine.filter((c) => c.board === "Canvass-Phone")).toEqual([]);
  });

  it("is in the canvas gate at depth top", () => {
    for (const b of ["Maps", "Canvass", "Pricebook"]) expect(PAGES.find((p) => p.board === b)).toMatchObject({ depth: "top" });
  });
});
