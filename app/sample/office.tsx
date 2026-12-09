// The office frame on sample data (A4, A5): each office design page of the sample test build is drawn inside the real
// office frame (app/shell/Frame.tsx) with the real bag (app/shell/bag.ts) and the real popup manager
// (app/shell/popups/), as app/routes/_office.tsx draws it around a real page. Only the frame's inputs come from the
// sample: the person, the company and the badge counts are read from the design logic's state and sample registry, as
// the session and the records will be in the live app. The page inside <main> is the design page itself, on its own
// logic (plan 1.3, Stage 1).
//
// The popups (A5): their behaviour is the frame's popup manager; what they show (search results, notices, the rail
// tools' contents, the kit's and the page's popups) stays on the design's logic until A13 to A23 (plan 4.1, A5). So the
// manager keeps its state in the design logic's own state fields (designStore below), which that logic's data code
// reads and writes, and the design logic's popup methods hand their work to the manager (withInstance below). Test
// builds only; the production app never imports app/sample/.
import { useEffect, type ReactNode } from "react";

import { may, person, signedIn } from "../../fixtures/canvas/registry";
import { modalBox, scrollLock, trapTab } from "../kit/Sheet";
import { shellBag, type ShellCounts } from "../shell/bag";
import { OfficeFrame } from "../shell/Frame";
import { ProjectFrame } from "../shell/ProjectFrame";
import { toTop, useNarrow, useSidebar } from "../shell/hooks";
import { NAV_OF } from "../shell/links";
import { PopupManager } from "../shell/popups/manager";
import { noticeValues } from "../shell/popups/notices";
import { peopleValues } from "../shell/popups/people";
import { searchValues } from "../shell/popups/search";
import type { SearchRow } from "../shell/search";
import type { NoticeActions, NoticeRow } from "../shell/notices";
import type { PeopleActions, PeopleResult } from "../shell/people";
import type { PopState, PopStore } from "../shell/popups/state";
import { usePopupEffects } from "../shell/popups/usePopups";
import type { Viewer } from "../lib/viewer";
import { designHref, type DCLogic, type LogicClass } from "../ui/dc";
import type { Bag } from "../ui/runtime";
import { withKit } from "./kit";

type DesignLogic = DCLogic & Record<string, any>;

/** The manager's fields under the design logic's own names (its shState). */
const FIELD: Record<keyof PopState, string> = { open: "shPop", anch: "shAnch", ask: "shAsk", dirty: "shDirty", va: "shVa", toolPos: "shToolPos", toast: "shToast" };

/** The popup manager's store on the design logic's state: the same fields the design's data code reads and writes. */
export function designStore(logic: DesignLogic): PopStore {
  return {
    get() {
      const st = (logic.state ?? {}) as Record<string, any>;
      return { open: st.shPop ?? null, anch: st.shAnch ?? null, ask: !!st.shAsk, dirty: !!st.shDirty, va: !!st.shVa, toolPos: st.shToolPos ?? null, toast: st.shToast ?? null };
    },
    set(patch, extra, done) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(patch)) out[FIELD[k as keyof PopState]] = v;
      // A popup opening or closing clears the design's sheet error with it (its shOpen and shClose).
      if ("open" in patch) out.shErr = "";
      Object.assign(out, extra ?? {});
      logic.setState(out, done);
    },
  };
}

/** The design's instance fields that are the manager's own now: the design's data code reads and sets them. */
const REFS: [string, (m: PopupManager) => unknown, (m: PopupManager, v: any) => void][] = [
  ["_shBack", (m) => m.back, (m, v) => (m.back = v ?? null)],
  ["_shFocusTo", (m) => m.focusTo, (m, v) => (m.focusTo = v ?? null)],
  ["_shFocusSel", (m) => m.focusSel, (m, v) => (m.focusSel = v ?? null)],
  ["_shClosing", (m) => m.closing, (m, v) => (m.closing = !!v)],
  ["_shAskFrom", (m) => m.askFrom, (m, v) => (m.askFrom = v ?? null)],
  ["_shDrag", (m) => m.drag, (m, v) => (m.drag = v ?? null)],
  ["_shUndo", (m) => m.toast.undo, (m, v) => (m.toast.undo = typeof v === "function" ? v : null)],
  ["_shToastHold", (m) => m.toast.hold, (m, v) => (m.toast.hold = !!v)],
  ["_shToastT", (m) => m.toast.timer, (m, v) => (m.toast.timer = v)],
];

/**
 * The design logic of an office page, bound to the frame: its own instance in its bag (so the frame can read its state),
 * and the frame's popup manager behind the design's popup methods. The design's document listeners, focus moves,
 * toast placing and springs are switched off here: the frame's manager does each of them once.
 */
export function withInstance(Logic: LogicClass, opts: { onAddress?: () => void } = {}): LogicClass {
  /** The design logic's own method `name`, which an override below runs at another moment. */
  const own = (name: string) => (Logic.prototype as unknown as Record<string, ((...a: unknown[]) => unknown) | undefined>)[name];
  // A6: the kit's behaviour is the kit's pieces (./kit.ts); the popups' is the frame's manager (below).
  const C = class extends withKit(Logic) {
    $pop: PopupManager;
    constructor(props?: Record<string, any>) {
      super(props);
      const self = this as unknown as DesignLogic;
      this.$pop = new PopupManager(designStore(self));
      this.$pop.opts = {
        openCtx: (id) => (self.kitCtx && self.shHas(id) ? self.kitCtx() : {}),
        keysOn: () => (self.state ?? {}).shKeys !== false,
        pageKey: (e) => !!self.pgKey?.(e),
        canNewLead: () => !!self.shHas?.("P-15") && may((self.state ?? {}).shWho, "leads") === "do",
      };
    }
    override renderVals() {
      return { ...super.renderVals(), $logic: this };
    }
    shOpen(id: string, trigger?: Element | null, extra?: Record<string, unknown>) {
      this.$pop.open(id, trigger, extra);
    }
    shToggle(id: string, e?: { currentTarget: EventTarget | null }) {
      this.$pop.toggle(id, e);
    }
    shClose(force?: boolean, outside?: boolean) {
      this.$pop.close(force, outside);
    }
    shAskKeep() {
      this.$pop.askKeep();
    }
    shAskDiscard() {
      this.$pop.askDiscard();
    }
    shRailOpen(id: string, focusSel?: string) {
      this.$pop.railOpen(id, focusSel);
    }
    shToast(text: string, undo?: () => void, recorded?: boolean, link?: { href: string; label: string }, ms?: number) {
      this.$pop.toast.show(text, undo, recorded, link, ms);
    }
    shToastArm() {
      this.$pop.toast.arm();
    }
    shMenuKey(e: KeyboardEvent) {
      this.$pop.menuKey(e as never);
    }
    shModal() {
      return modalBox(!!(this.state ?? {}).shAsk);
    }
    shTrapTab(e: KeyboardEvent) {
      trapTab(e, !!(this.state ?? {}).shAsk);
    }
    shScrollLock(on: boolean) {
      scrollLock(on);
    }
    shDragStart(e: never) {
      this.$pop.dragStart(e);
    }
    shDragMove(e: never) {
      this.$pop.dragMove(e);
    }
    shDragEnd(e: never) {
      this.$pop.dragEnd(e);
    }
    // A7a: under 820 px Settings keeps the open pane's button in view in its sideways strip, measured 60 ms after its
    // logic mounts (pgNavShow). The design draws its board well before its logic mounts, so the button's bold face has
    // loaded by then; here the logic mounts as the frame first draws, and the measure fell on the fallback font (the
    // strip 21 px short of the design's, on 9 of the 14 panes that sit past the strip's first view at 390 wide). The
    // design's own measure runs here once the faces the page asked for have loaded. Loading the faces before the board
    // mounts instead changed how Chromium rasters sticky text (about 7,000 pixels on each Settings pane at 1440).
    pgNavShow(...a: unknown[]) {
      const f = own("pgNavShow");
      if (!f) return;
      void document.body.offsetWidth; // lay the page out, so every face it uses is asked for
      void document.fonts.ready.then(() => this.$gone || f.apply(this, a));
    }
    // A7d: the Team Hub, its Customers page and the Customer panel scroll each chat thread to its newest message when
    // their logic mounts (pgScrollEnd), measured a tick later. Here the logic mounts as the frame first draws, so the
    // measure fell on the fallback font and the thread's scrollTop differed from one load to the next; the design mounts
    // it after its faces have loaded. The design's own scroll runs here once the faces have loaded, as pgNavShow's.
    pgScrollEnd(...a: unknown[]) {
      const f = own("pgScrollEnd");
      if (!f) return;
      void document.body.offsetWidth;
      void document.fonts.ready.then(() => this.$gone || f.apply(this, a));
    }
    // A7a, review: Settings opened by a `#set-<ID>` link (every "Open in Settings" link of a setting chip, and the
    // Getting ready links) rings that row on the Rates pane: a first pass 60 ms on scrolls the row to the middle of the
    // window, a second pass at 320 ms only focuses it (pgRingGo). Measured in the pinned image on `#set-LAB-4` at 1440
    // (4 loads each): the design draws the ringed row 687 to 813 ms after the page opens, after both passes have run, so
    // its page stays at the top (scrollY 0, no scroll event); the sample build draws the row 634 to 766 ms after the
    // page opens and scrolls to 640 px at 778 to 992 ms. Which of the two is right is an open question for Carson
    // (docs/tasks/A7a.md); no reference picture covers a `#set-` address. The first pass also measured while the faces
    // were still loading, so the row could land apart from one load to the next. The design's own passes run here once
    // the faces have loaded, as pgNavShow's.
    pgRingGo(...a: unknown[]) {
      const f = own("pgRingGo");
      if (!f) return;
      void document.body.offsetWidth;
      void document.fonts.ready.then(() => this.$gone || f.apply(this, a));
    }
    // A7a, review: the two passes above wait for the faces, so one can resolve after the board has unmounted (leaving
    // Settings while a face is still loading); the design's pgUnmount has cleared its timers by then, and a late pass
    // would start a new one that sets state on the unmounted logic. The flag stops them (a logic that mounts again, as
    // React's development double run does, clears it).
    $gone = false;
    pgMount(...a: unknown[]) {
      this.$gone = false;
      return own("pgMount")?.apply(this, a);
    }
    pgUnmount(...a: unknown[]) {
      this.$gone = true;
      return own("pgUnmount")?.apply(this, a);
    }
    // A7a, review: a pane button writes its pane into the hash with history.replaceState, which fires no hashchange,
    // so the sample build's address (/settings/:pane, plan 1.2) kept the pane it was loaded at. The screen's address
    // writer (opts.onAddress, ./screen.tsx) runs after the design's own move.
    pgGo(...a: unknown[]) {
      const f = own("pgGo");
      if (!f) return;
      const r = f.apply(this, a);
      opts.onAddress?.();
      return r;
    }
    // Done once, by the frame's manager after its render (app/shell/popups/usePopups.ts) and by app/motion/bounce.ts.
    shFocusIn() {}
    shAnchFit() {}
    shToastPlace() {}
    shKeyDoc() {}
    shPointerDoc() {}
    shBounce() {}
  };
  for (const [name, get, set] of REFS) {
    Object.defineProperty(C.prototype, name, {
      get(this: { $pop?: PopupManager }) {
        return this.$pop ? get(this.$pop) : undefined;
      },
      set(this: { $pop?: PopupManager }, v: unknown) {
        if (this.$pop) set(this.$pop, v);
      },
      configurable: true,
    });
  }
  return C;
}

/** The company and team sheet's typing, as the design logic keeps it (its shDraft, shDraft0 and shErr). */
function sampleSheet(logic: DesignLogic) {
  const st = (logic.state ?? {}) as Record<string, any>;
  return { draft: String(st.shDraft ?? ""), draft0: String(st.shDraft0 ?? ""), err: String(st.shErr ?? ""), busy: !!st.shBusy };
}

function sheetState(patch: { draft?: string; draft0?: string; err?: string; busy?: boolean }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (patch.draft !== undefined) out.shDraft = patch.draft;
  if (patch.draft0 !== undefined) out.shDraft0 = patch.draft0;
  if (patch.err !== undefined) out.shErr = patch.err;
  if (patch.busy !== undefined) out.shBusy = patch.busy;
  return out;
}

/**
 * The people actions on the sample registry: the same changes the design's own sheet made to its companies and teams
 * (`shOrgs`, `shOrg`, a company's `teams` and `team`), with no server. The live app's are app/shell/people.ts.
 */
function samplePeople(logic: DesignLogic): PeopleActions {
  const orgs = () => ((logic.state ?? {}).shOrgs ?? []) as { id: string; name: string; teams: string[]; team: number }[];
  const cur = () => {
    const st = (logic.state ?? {}) as Record<string, any>;
    return orgs().find((o) => o.id === st.shOrg) ?? orgs()[0]!;
  };
  const ok: PeopleResult = { ok: true };
  const edit = (fn: (o: { id: string; name: string; teams: string[]; team: number }) => object, extra: Record<string, unknown> = {}): Promise<PeopleResult> => {
    const c = cur();
    logic.setState({ shOrgs: orgs().map((o) => (o.id === c.id ? { ...o, ...fn(o) } : o)), shDirty: false, ...extra });
    return Promise.resolve(ok);
  };
  return {
    // The sample build's language is the design's own switch (its own logic), not the real API's.
    setLanguage: () => Promise.resolve(ok),
    setRevenue: () => Promise.resolve(ok),
    viewAs: () => Promise.resolve(ok),
    stopViewAs: () => Promise.resolve(ok),
    renameCompany: (name) => edit(() => ({ name })),
    addCompany: (name) => {
      let k = orgs().length + 1;
      while (orgs().some((o) => o.id === "c" + k)) k++;
      logic.setState({ shOrgs: orgs().concat({ id: "c" + k, name, teams: ["Team 1"], team: 0 }), shOrg: "c" + k, shDirty: false });
      return Promise.resolve(ok);
    },
    switchCompany: (id) => {
      logic.setState({ shOrg: id });
      return Promise.resolve(ok);
    },
    renameTeam: (_id, _revision, name) => edit((o) => ({ teams: o.teams.map((t, i) => (i === o.team ? name : t)) })),
    addTeam: (name) => edit((o) => ({ teams: o.teams.concat(name), team: o.teams.length })),
    switchTeam: (id) => edit(() => ({ team: Number(id.replace("team-", "")) })),
  };
}

/**
 * The Notifications popup on the design registry's sample notices (its shNotices rows, read marks and tab): the same popup values the
 * live one draws (app/shell/popups/notices.ts), with the design's own state in place of the API. The design opens its
 * lead sheet itself for the website-request row; every other row is a link.
 */
// The id of the header's notifications button (the popup gives focus back to it).
const NOTICES_BUTTON = "sh-bell-b";

/**
 * The search results (P-01) on the design registry's own sample search (its shSrGroups and shSrTailRows, already worded and cut
 * into parts): the same popup values the live list draws (app/shell/popups/search.ts), with the design's rows and its own
 * handlers in place of the API. The design's selected row (shSrActive) is kept.
 */
function sampleSearch(v: Bag, m: PopupManager) {
  const row = (r: any): SearchRow => ({ title: r.title, meta: r.meta ?? "", href: r.href, icon: r.icon, parts: r.parts, go: r.go });
  const groups = ((v.shSrGroups ?? []) as { label: string; rows: any[] }[]).map((g) => ({ label: g.label, rows: g.rows.map(row) }));
  const tail = ((v.shSrTailRows ?? []) as any[]).map(row);
  const active = typeof v.shSrActive === "string" ? Number(v.shSrActive.replace("sh-sr-", "")) : -1;
  return searchValues(m, { groups, tail, hi: Number.isInteger(active) ? active : -1 });
}

function sampleNotices(logic: DesignLogic, m: PopupManager) {
  const st = (logic.state ?? {}) as Record<string, any>;
  const read = (st.shRead ?? {}) as Record<string, boolean>;
  const src = (logic.shNotices?.() ?? []) as { id: string; text: string; where: string; age: string; href: string; icon: string; ov: boolean; needs: boolean }[];
  const rows: NoticeRow[] = src.map((r) => {
    const kit = r.href === "P-15";
    return {
      id: r.id,
      text: r.text,
      where: r.where,
      age: r.age,
      href: kit ? "Pipeline.dc.html" : r.href,
      icon: r.icon,
      ov: r.ov,
      needs: r.needs,
      unread: r.needs && !read[r.id],
      open: kit
        ? (e) => {
            e?.preventDefault?.();
            (logic as any).shOpen("P-15", (logic as any).shEl(NOTICES_BUTTON), { kitLeadPrefill: { source: "Website form", area: "East side, Sioux Falls" } });
          }
        : undefined,
    };
  });
  const mark = (ids: string[]) => {
    const next = { ...((logic.state ?? {}) as Record<string, any>).shRead };
    for (const id of ids) next[id] = true;
    logic.setState({ shRead: next });
    return Promise.resolve<PeopleResult>({ ok: true });
  };
  const act: NoticeActions = { markRead: (id) => mark([id]), markAllRead: () => mark(rows.flatMap((r) => (r.id ? [r.id] : []))) };
  const unread = rows.filter((r) => r.unread);
  return noticeValues(m, {
    state: { rows, unread: unread.length, unreadOverdue: unread.filter((r) => r.ov).length },
    act,
    tab: st.shNTab === "all" ? "all" : "needs",
    onTab: (shNTab) => logic.setState({ shNTab }),
    link: designHref,
  });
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
    id: me.id,
    name: me.name,
    role: { owner: "owner_admin", pm: "project_manager", gc: "general_contractor", sales: "estimator" }[me.role] as Viewer["role"],
    language: "en",
    companyId: cur.id,
    companyName: cur.name,
    companyRevision: 1,
    teamId: "team-" + cur.team,
    teamName: cur.teams[cur.team]!,
    // The sample build keeps the design's own switcher logic; these lists only mirror its registry.
    companies: orgs.map((o) => ({ id: o.id, name: o.name, current: o.id === cur.id })),
    teams: cur.teams.map((t, i) => ({ id: "team-" + i, name: t, revision: 1, current: i === cur.team })),
    revenueTotals: false,
    seat: me.role,
    roleName: me.roleName,
    initials: me.init,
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
  };
}

type Block = (v: Bag) => ReactNode;

/**
 * One office design page inside the office frame. `v` is the design's bag; `Page` and `PageAfter` are the page's two
 * parts and `shared` the kit's popups and the shared sheets blocks (the sample screen loads them with the generated
 * screens, ./screen.tsx). The kit's popups' markup still holds a typed sample sentence (the stale-edit alert names a
 * fixed person and time), so it stays in the test build; their behaviour is the kit's pieces (./kit.ts, A6) and
 * the frame's manager. The frame draws the shell's popups itself (app/shell/popups/Popups.tsx). A project page
 * (`PageBody`, A6) is drawn under the project frame (app/shell/ProjectFrame.tsx), as the office frame is drawn around it.
 */
export function SampleOffice({ v, file, Page, PageBody, PageAfter, shared }: { v: Bag; file: string; Page: Block; PageBody?: Block; PageAfter: Block; shared: { Kit: Block; Sheets: Block } }): ReactNode {
  const { Kit, Sheets } = shared;
  const logic = v.$logic as DesignLogic & { $pop: PopupManager };
  const m = logic.$pop;
  const side = useSidebar();
  const narrow = useNarrow();
  usePopupEffects(m, { bounceKey: (logic.state ?? {}).shWho });
  // A7d: a native select lays its text out once, with the face it has at that moment. The board draws before its faces
  // have loaded, so a select's text kept the fallback face's line box for good and sat 1 px above the design's, whose
  // logic (and so its select options) mounts after the faces (Team Hub People "Screens read in" and the Index's "Step"
  // and "Source" at 390 wide; the others rounded the same either way). Once the faces the page asked for have loaded,
  // each select is laid out again.
  useEffect(() => {
    let gone = false;
    void document.body.offsetWidth; // lay the page out, so every face it uses is asked for
    void document.fonts.ready.then(() => {
      if (gone) return;
      for (const el of Array.from(document.querySelectorAll("select"))) {
        const was = el.style.display;
        el.style.display = "none";
        void el.offsetHeight;
        el.style.display = was;
      }
    });
    return () => {
      gone = true;
    };
  }, []);
  const input = sampleFrameInput(logic);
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
    pop: { m, asOf: v.shAsOf, toolFull: file === "Tools" && logic.pgToolFull ? (t: string) => logic.pgToolFull(t) : null },
  });
  // What the popups show, the search field's keys and results, and the page's own hooks (the current tab resets the
  // page) are the design's until A13 to A23: those values come from its bag; everything else the frame draws is ours.
  const shNav: Record<string, unknown> = {};
  for (const [k, item] of Object.entries(ours.shNav as Record<string, object>)) shNav[k] = { ...item, go: v.shNav?.[k]?.go };
  const bag: Bag = {
    ...v,
    ...ours,
    shQKey: v.shQKey,
    shQFocus: v.shQFocus,
    shFiltSome: v.shFiltSome,
    shFiltMsg: v.shFiltMsg,
    shFiltAria: v.shFiltAria,
    shLogoGo: v.shLogoGo,
    shNav,
    // The company and team switchers and their four sheets are the real ones (A13): the frame's own code (the same as the
    // office layout's), on the person and companies the sample registry gives, acting on the design logic's state.
    ...peopleValues(m, {
      viewer: input.viewer,
      offline: input.offline,
      sheet: sampleSheet(logic),
      onSheet: (patch) => logic.setState(sheetState(patch)),
      act: samplePeople(logic),
    }),
    // The notifications popup is the real one (A20a), on the design registry's sample notices.
    ...sampleNotices(logic, m),
    // The search results are the real list's values (app/shell/popups/search.ts), on the design's sample search.
    ...sampleSearch(v, m),
  };
  return (
    <OfficeFrame
      bag={bag}
      after={
        <>
          {Kit(v)}
          {Sheets(v)}
          {PageAfter(v)}
        </>
      }
    >
      {PageBody ? <ProjectFrame bag={v}>{PageBody(v)}</ProjectFrame> : Page(v)}
    </OfficeFrame>
  );
}
