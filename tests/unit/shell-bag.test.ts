// The office frame matches the pinned shell template (A4). The frame's five blocks (the header bar, the view-as bar,
// the nav card, the bottom-left card and the rail) are rendered twice: from the design's own logic on its sample
// registry, and from the office layout's bag (app/shell/bag.ts) given the same person, company and counts. The markup
// must be the same, character for character, for every role the design draws, with the sidebar open and collapsed,
// online and offline, on every office page. Then each office page is rendered whole, once as the design's board and
// once inside the real office frame (app/shell/Frame.tsx) as the sample test build draws it: the same markup again.
// Same markup and the same style sheets draw the same pixels; the pixel gate (tests/visual) checks that in the browser.
import { describe, expect, it, vi } from "vitest";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DcHost, boardProps, designHref, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import { Foot, HeaderBar, Kit, Nav, Rail, Sheets, ViewAsBar } from "../../app/ui/generated/_shell";
import type { Bag } from "../../app/ui/runtime";
import { NO_COUNTS, shellBag } from "../../app/shell/bag";
import { NAV_OF } from "../../app/shell/links";
import { viewerFrom } from "../../app/lib/viewer";
import { SampleOffice, sampleFrameInput, withInstance } from "../../app/sample/office";
import { viewerRecord } from "../support/viewer-record";
import { rewrittenLogic } from "./rewritten-logic";

type ScreenModule = { default: Screen; meta: BoardMeta; Page?: Screen; PageBody?: Screen; PageAfter?: Screen };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/*.tsx");
const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/*.logic.ts");
const nameOf = (p: string) => p.replace(/^.*\/(.+)\.tsx$/, "$1");

const ROLES = ["owner", "pm", "sales-gabe", "sales-eli", "gc"] as const;
/** The two tests that load and draw every office page in turn (each page's modules evaluated afresh) take 2.5 to 2.9 s
 * and 4.3 to 4.8 s alone in the pinned image on 2 cores, and the second timed out at 5.6 s with another job beside
 * it; they get their own limit so a loaded CI runner does not fail them at the 5 s default (as in visual-gate.test.ts). */
const SLOW_MS = 30_000;
const strip = (html: string) => html.replace(/^(?:<link rel="preload"[^>]*>)+/, "");
const frame = (v: Bag) => strip(renderToStaticMarkup(createElement(Fragment, null, HeaderBar(v), ViewAsBar(v), Nav(v), Foot(v), Rail(v))));

/**
 * A board's modules, evaluated afresh: each design logic module sets the page constant the shell logic reads when it
 * is first evaluated (one board per document in the browser), so a board loaded after another must be evaluated again.
 */
async function load(name: string) {
  vi.resetModules();
  const s = await screens[`../../app/ui/generated/${name}.tsx`]!();
  // Settings' logic was rewritten (tools/port REWRITTEN, A50b): the sample build's class stands on the design's shared shell logic.
  const L = name === "Settings" || name === "Project-Production" || name === "Project-Agreement" || name === "Document" ? await rewrittenLogic(name, logics) : (await logics[`../../app/ui/legacy/${name}.logic.ts`]!()).default;
  return { s, L };
}

/** The design's bag for a board, with its logic instance (withInstance), after `prep` edits the logic's state. */
function designBag(name: string, s: ScreenModule, L: LogicClass, props: Record<string, unknown>, prep?: (logic: Record<string, any>) => void): Bag {
  const host = new DcHost({ file: name, Logic: withInstance(L), screen: s.default, props: boardProps(s.meta, props) });
  if (prep) prep(host.logic as unknown as Record<string, any>);
  const { bag, error } = host.bag();
  expect(error, `${name} renderVals`).toBeNull();
  return bag;
}

/** The office layout's own bag for the design's current state (the frame's inputs only, every popup closed). */
function ourBag(name: string, v: Bag): Bag {
  const st = (v.$logic as { state: Record<string, any> }).state;
  return shellBag({
    ...sampleFrameInput(v.$logic as never),
    nav: NAV_OF[name] ?? null,
    side: { open: st.shSide !== false, touched: !!st.shSideT, toggle: () => undefined },
    narrow: !!st.shNarrow,
    query: v.shQ,
    onQuery: () => undefined,
    link: designHref,
    toTop: () => undefined,
    backToOwner: () => undefined,
  });
}

describe("the office frame's blocks from the layout's bag equal the design's", async () => {
  const office: string[] = [];
  for (const p of Object.keys(screens)) {
    const s = await screens[p]!();
    if (s.Page && s.PageAfter) office.push(nameOf(p));
  }

  it("has the office pages, each with its two page parts", () => {
    // The 21 office and project boards, the customer panel and the shell template (app/sample/addresses.ts OFFICE).
    expect(office.sort()).toHaveLength(23);
    for (const n of office) expect(n in NAV_OF, `${n} has a nav entry in links.ts`).toBe(true);
  });

  for (const name of ["Artboard-brj7", "_Shell"]) {
    for (const viewAs of ROLES) {
      for (const collapsed of [false, true]) {
        it(`${name} as ${viewAs}, sidebar ${collapsed ? "collapsed" : "open"}`, async () => {
          const { s, L } = await load(name);
          const v = designBag(name, s, L, { viewAs }, (logic) => {
            if (collapsed) logic.state.shSide = false;
          });
          expect(frame(ourBag(name, v))).toBe(frame(v));
        });
      }
    }
    it(`${name} offline, owner`, async () => {
      const { s, L } = await load(name);
      const v = designBag(name, s, L, { viewAs: "owner", connection: "offline" });
      expect(v.shOffline).toBe(true);
      expect(frame(ourBag(name, v))).toBe(frame(v));
    });
    it(`${name} with every notice read, the booking answered and one draft sent`, async () => {
      const { s, L } = await load(name);
      const v = designBag(name, s, L, { viewAs: "owner" }, (logic) => {
        logic.state.shBooking = "accepted";
        logic.state.shActDone = { d1: true };
        logic.state.shRead = Object.fromEntries((logic.shNotices() as { id: string }[]).map((r) => [r.id, true]));
      });
      expect(v.shBellN).toBe("");
      expect(v.shRail.cal.badge).toBe("");
      expect(v.shRail.inbox.badge).toBe("1");
      expect(frame(ourBag(name, v))).toBe(frame(v));
    });
  }

  it("every office page marks its own tab, as the design does", async () => {
    for (const name of office) {
      const { s, L } = await load(name);
      const v = designBag(name, s, L, { viewAs: "owner" });
      expect(frame(ourBag(name, v)), name).toBe(frame(v));
    }
  }, SLOW_MS);

  it("each office page drawn inside the real office frame is the design's board, markup for markup", async () => {
    for (const name of office) {
      const { s, L } = await load(name);
      const props = boardProps(s.meta, { viewAs: "owner" });
      const whole = renderToStaticMarkup(createElement(DcHost, { file: name, Logic: L, screen: s.default, props }));
      const inFrame = renderToStaticMarkup(
        createElement(DcHost, { file: name, Logic: withInstance(L), screen: (v: Bag) => createElement(SampleOffice, { v, file: name, Page: s.Page!, PageBody: s.PageBody, PageAfter: s.PageAfter!, shared: { Kit, Sheets } }), props }),
      );
      expect(strip(inFrame), name).toBe(strip(whole));
    }
  }, SLOW_MS);
});

describe("the production viewer", () => {
  it("draws the Owner/Admin in the Owner's seat with the company's one team, and no badge without counts", () => {
    const viewer = viewerFrom(viewerRecord({ userId: "u1", name: "Carson DeYoung", role: "owner_admin", companyName: "DeYoung Contracting" }));
    expect(viewer).toMatchObject({ seat: "owner", roleName: "Owner", initials: "CD", teamName: "Team 1", viewingAs: null });
    const bag = shellBag({
      viewer,
      nav: "pipeline",
      companies: 1,
      teams: 1,
      counts: NO_COUNTS,
      side: { open: true, touched: false, toggle: () => undefined },
      narrow: false,
      offline: false,
      keys: true,
      query: "",
      onQuery: () => undefined,
      link: designHref,
      toTop: () => undefined,
      backToOwner: () => undefined,
    });
    const html = frame(bag);
    expect(html).toContain('href="Pipeline.dc.html"');
    expect(html).toContain('aria-label="Carson DeYoung, Owner: profile menu"');
    expect(html).toContain('aria-label="Notifications"');
    expect(html).not.toContain("sv-num sv-rb");
    expect(html).not.toContain("sh-vab");
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="page"[^>]*>|title="Pipeline"[^>]*aria-current="page"/);
  });
});
