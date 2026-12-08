// A7d's pixel cases (tests/visual/cases-a7d.ts): the plain artboards are whole pages as the Owner at both sizes, every
// other view is the first screen only and names what it shows, and the pages are in the canvas gate.
import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { addressFor, FIXED } from "../../app/sample/addresses";
import { PAGES } from "../e2e/canvas-gate/pages";
import { CASES } from "../visual/capture";
import { A7D, DRAWER_APP } from "../visual/cases-a7d";

const ROOT = path.resolve(__dirname, "../..");
const BOARDS = ["Tools", "TeamHub", "TeamHub-Customers", "TeamHub-People", "CustomerDrawer", "Index"];
const plain = (c: (typeof CASES)[number]) => !c.firstScreen;

describe("A7d cases", () => {
  it("has the plain artboards, whole, as the Owner, at both sizes", () => {
    for (const [id, board, app] of [
      ["tools", "Tools", "/tools"],
      ["teamhub", "TeamHub", "/team"],
      ["teamhub-customers", "TeamHub-Customers", "/team/customers"],
      ["teamhub-people", "TeamHub-People", "/team/people"],
      ["customer-panel", "CustomerDrawer", DRAWER_APP],
      ["index", "Index", "/index"],
    ] as const) {
      for (const size of ["1440x900", "390x844"]) {
        const c = CASES.find((x) => x.id === `${id}-${size}`);
        expect(c, `${id} at ${size}`).toMatchObject({ board, app, width: Number(size.split("x")[0]), height: Number(size.split("x")[1]) });
        expect([c!.firstScreen, c!.storage, c!.props, c!.steps], `${id} at ${size} is the plain page`).toEqual([undefined, undefined, undefined, undefined]);
      }
    }
    expect(A7D.filter(plain)).toHaveLength(12);
  });

  it("makes every other view a first screen that names what it shows, with a different id each", () => {
    const extra = A7D.filter((c) => !plain(c));
    expect(extra.length).toBeGreaterThanOrEqual(40);
    expect(extra.length).toBeLessThanOrEqual(60);
    for (const c of extra) expect(c.shows, `${c.id} names what it shows`).toBeTruthy();
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
    expect(A7D.every((c) => CASES.includes(c))).toBe(true);
  });

  it("render a board the pinned design holds, at the address the design's own link maps to", () => {
    for (const c of A7D) {
      expect(BOARDS, c.id).toContain(c.board);
      expect(existsSync(path.join(ROOT, "design/canvas/v1", `${c.board}.dc.html`)), c.board).toBe(true);
    }
    for (const b of ["Tools", "TeamHub", "TeamHub-Customers", "TeamHub-People", "Index"]) expect(FIXED[b] ?? addressFor(b, ""), b).toBe(A7D.find((c) => c.board === b)!.app);
    // The panel opens on the design's default customer (Pat Lindgren) as a query on the Customers page.
    expect(DRAWER_APP).toBe("/team/customers?customer=pat-lindgren");
    // Each Tools tool has its own address and its own hash in the design file.
    for (const c of A7D.filter((x) => x.board === "Tools" && x.designHash)) {
      const tool = c.designHash!.replace("#tool-", "");
      expect(c.app, c.id).toBe(`/tools/${tool}`);
      expect(addressFor("Tools", c.designHash!), c.id).toBe(c.app);
    }
  });

  it("covers each role view, the panel states and each page's sheets", () => {
    const of = (b: string) => A7D.filter((c) => c.board === b && !plain(c));
    // Gabe (Sales), Eli (Sales), the Project manager and the General contractor, each where the page shows that role
    // something different (permissions.md): the Tools tasks, Activity and Website tabs, the Team Hub's chats and lists,
    // People's own-profile view, the Customer panel's read-only view, the Index's lists and exports.
    const roles = (b: string) => [...new Set(of(b).map((c) => c.storage?.["rooftec.viewAs"]).filter(Boolean))].sort();
    expect(roles("Tools")).toEqual(["gc", "sales-eli", "sales-gabe"]);
    expect(roles("TeamHub")).toEqual(["gc", "pm", "sales-gabe"]);
    expect(roles("TeamHub-Customers")).toEqual(["gc", "sales-gabe"]);
    expect(roles("TeamHub-People")).toEqual(["gc", "pm", "sales-gabe"]);
    expect(roles("CustomerDrawer")).toEqual(["gc", "pm", "sales-gabe"]);
    expect(roles("Index")).toEqual(["gc", "pm", "sales-eli", "sales-gabe"]);
    // Each role case shows the "Viewing as" banner, so it fails if the role was not applied, except the two that show
    // the element only that role is given: Gabe's own Commission section on People (below the first screen, scrolled to)
    // and the Project manager's draft-review line on the Customer panel (the Owner's composer has no such line).
    const own: Record<string, string> = { "teamhub-people-gabe": "#pg-com-h", "customer-panel-pm": '.cp-consent:has-text("Carson reviews every customer message")' };
    for (const c of A7D.filter((x) => x.storage?.["rooftec.viewAs"])) {
      if (own[c.id]) expect(c.shows, c.id).toBe(own[c.id]);
      else expect(c.shows, c.id).toContain(".sh-vab");
    }
    expect(A7D.find((c) => c.id === "teamhub-people-gabe")!.steps).toEqual([{ scroll: '[data-s="commission"]' }]);
    // Every panel state and the offline pill is compared on some page.
    expect(new Set(A7D.map((c) => c.props?.panelState ?? c.props?.connection).filter(Boolean))).toEqual(new Set(["first use", "loading", "unavailable", "offline"]));
    // The popups a press opens: each names its own element.
    const pops = A7D.filter((c) => c.steps?.length && /^\[data-sh-pop/.test(c.shows ?? "")).map((c) => c.shows);
    expect(pops.length).toBeGreaterThanOrEqual(10);
    // The Team Hub's Channels tab is the one pressed view that is a tab, not a popup: it shows its own pressed tab. The
    // other is Gabe's People page, scrolled to his Commission section.
    expect(A7D.filter((c) => c.steps?.length && !/^\[data-sh-pop/.test(c.shows ?? "")).map((c) => c.id)).toEqual(["teamhub-channels", "teamhub-people-gabe"]);
    // A panel state is shown by the element that state draws (a panel or an empty-state element of its own), never by
    // the page's panel that is drawn in every state (the Tools tab panel, #pg-panel, is on screen whatever the state).
    for (const c of A7D.filter((x) => x.props?.panelState)) {
      expect(c.shows, c.id).toMatch(/\.(kit-panel|th-none|th-empty)\b/);
      expect(c.shows, c.id).not.toMatch(/^#pg-panel$/);
    }
    expect(A7D.find((c) => c.id === "tools-cal-first-use")!.shows).toBe("#pg-panel .kit-panel:not([role])");
  });

  it("is in the canvas gate at depth top, the Customer panel at its address with the query", () => {
    for (const b of BOARDS) expect(PAGES.find((p) => p.board === b), b).toMatchObject({ depth: "top" });
    expect(PAGES.find((p) => p.board === "CustomerDrawer")!.path).toBe(DRAWER_APP);
  });
});
