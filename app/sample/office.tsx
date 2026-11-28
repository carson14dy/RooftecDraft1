// The office frame on sample data (A4): each office design page of the sample test build is drawn inside the real
// office frame (app/shell/Frame.tsx) with the real bag (app/shell/bag.ts), as app/routes/_office.tsx draws it around a
// real page. Only the frame's inputs come from the sample: the person, the company and the badge counts are read from
// the design logic's state and sample registry, as the session and the records will be in the live app. The page
// inside <main> is the design page itself, on its own logic (plan 1.3, Stage 1).
//
// The popups, the search results and the page hooks stay on the design's logic until A5 (plan 4.1, A5): their
// values are taken from the design's bag. Test builds only; the production app never imports app/sample/.
import type { ReactNode } from "react";

import { person, signedIn } from "../../fixtures/canvas/registry";
import { shellBag, type ShellCounts } from "../shell/bag";
import { OfficeFrame } from "../shell/Frame";
import { toTop, useNarrow, useSidebar } from "../shell/hooks";
import { NAV_OF } from "../shell/links";
import type { Viewer } from "../lib/viewer";
import { designHref, type DCLogic, type LogicClass } from "../ui/dc";
import type { Bag } from "../ui/runtime";

type DesignLogic = DCLogic & Record<string, any>;

/** The design logic of an office page, with its own instance in its bag, so the frame can read its state. */
export function withInstance(Logic: LogicClass): LogicClass {
  return class extends Logic {
    override renderVals() {
      return { ...super.renderVals(), $logic: this };
    }
  };
}


/** The viewer, the company and the counts the design logic shows now (its state and the sample registry). */
export function sampleFrameInput(logic: DesignLogic) {
  const st = (logic.state ?? {}) as Record<string, any>;
  const who = st.shWho as string;
  const me = person(who) as { id: string; name: string; role: Viewer["seat"]; roleName: string; init: string };
  const orgs = (st.shOrgs ?? []) as { id: string; name: string; teams: string[]; team: number }[];
  const cur = orgs.find((o) => o.id === st.shOrg) ?? orgs[0]!;
  // The design shows the view-as bar whenever the person on screen is not the one signed in (View as, 2.6).
  const viewing = who !== "owner" && who !== signedIn();
  const viewer: Viewer = {
    userId: me.id,
    name: me.name,
    role: me.role === "owner" ? "owner_admin" : "estimator",
    companyName: cur.name,
    seat: me.role,
    roleName: me.roleName,
    initials: me.init,
    teamName: cur.teams[cur.team]!,
    viewingAs: viewing ? { name: me.name, roleName: me.roleName } : null,
  };
  // Notices that need the viewer and are still unread: the header's count.
  const rows = (logic.shNotices?.() ?? []) as { id: string; needs: boolean; ov: boolean }[];
  const read = (st.shRead ?? {}) as Record<string, boolean>;
  const unread = rows.filter((r) => r.needs && !read[r.id]);
  // The rail (the design's shRailVals): one booking request, two reply drafts (one overdue), one website request.
  const sto = (st.shStory ?? {}) as Record<string, unknown>;
  const done: Record<string, unknown> = { ...(st.shActDone ?? {}) };
  if (sto["draftSent.morgan-tate"]) done.d1 = true;
  if (sto["draftSent.pat-lindgren"] || sto["1039.replySent"]) done.d2 = true;
  const left = ["d1", "d2"].filter((d) => !done[d]).length;
  const siteNone = !!logic.shPanel?.().first;
  const counts: ShellCounts = {
    unread: unread.length,
    unreadOverdue: unread.some((r) => r.ov),
    bookings: st.shBooking ? 0 : 1,
    drafts: left,
    draftsOverdue: left && !done.d1 ? 1 : 0,
    siteRequests: !sto.leadFiled && !siteNone ? 1 : 0,
    siteOverdue: true,
  };
  return {
    viewer,
    companies: orgs.length,
    teams: cur.teams.length,
    counts,
    offline: !!logic.shOffline?.(),
    keys: st.shKeys !== false,
    open: (st.shPop as string | null) ?? null,
  };
}

type Block = (v: Bag) => ReactNode;

/**
 * One office design page inside the office frame. `v` is the design's bag; `Page` and `PageAfter` are the page's two
 * parts and `shared` the shell's popups, kit and sheets blocks, which stay on the design's logic until A5 and A6 (the
 * sample screen loads them with the generated screens, ./screen.tsx).
 */
export function SampleOffice({ v, file, Page, PageAfter, shared }: { v: Bag; file: string; Page: Block; PageAfter: Block; shared: { Popups: Block; Kit: Block; Sheets: Block } }): ReactNode {
  const { Popups, Kit, Sheets } = shared;
  const side = useSidebar();
  const narrow = useNarrow();
  const input = sampleFrameInput(v.$logic as DesignLogic);
  const ours = shellBag({
    ...input,
    nav: NAV_OF[file] ?? null,
    side,
    narrow,
    query: v.shQ,
    onQuery: v.shQInput,
    // The frame's links stay the design's own here, as the sample build's other screens write them: its click
    // handler sends each to its sample address (./screen.tsx), and Back and Forward reopen the board a link named.
    // The live app's addresses are app/shell/links.ts (tests/unit/shell-links.test.ts, tests/e2e/a4-office-links.spec.ts).
    link: designHref,
    toTop,
    backToOwner: v.shBackToOwner,
  });
  // Until A5 the popups, the search field's results and the page's own hooks (the current tab resets the page) are the
  // design's: those values come from its bag; everything else the frame draws is ours.
  const shNav: Record<string, unknown> = {};
  for (const [k, item] of Object.entries(ours.shNav as Record<string, object>)) shNav[k] = { ...item, go: v.shNav?.[k]?.go };
  const bag: Bag = {
    ...v,
    ...ours,
    shp: v.shp,
    shx: v.shx,
    shOpen: v.shOpen,
    shQKey: v.shQKey,
    shQFocus: v.shQFocus,
    shSrActive: v.shSrActive,
    shFiltSome: v.shFiltSome,
    shFiltMsg: v.shFiltMsg,
    shFiltAria: v.shFiltAria,
    shLogoGo: v.shLogoGo,
    shNav,
  };
  return (
    <OfficeFrame
      bag={bag}
      after={
        <>
          {Popups(v)}
          {Kit(v)}
          {Sheets(v)}
          {PageAfter(v)}
        </>
      }
    >
      {Page(v)}
    </OfficeFrame>
  );
}
