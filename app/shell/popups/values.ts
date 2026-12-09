// The popup values the office frame's blocks read (A5): which popup is open, every popup's open and close handlers,
// the anchored menus' place, the rail mini popup's frame (docked or free, its title and full-screen link, the drag),
// the profile menu's View as fold and the toast. Behaviour only, worded as the shell template words it: what a popup
// lists (search results, notices, the calendar, the settings held at unknown) is not here. It comes from the design's
// logic in the sample test build until A13 to A23 rewrite it; the office layout's notices are the real ones since A20a (./notices.ts).
import type { Bag } from "../../ui/runtime";
import { isRail, popKey, POPUP_IDS, RAIL_TOOLS, type PopupManager } from "./manager";

export interface PopupInput {
  /** The app address for a design file and fragment (links.ts in the office layout, the design's own in the sample build). */
  link: (file: string, hash: string) => string;
  offline: boolean;
  /** "Last updated …" for the mini popup's subtitle while offline (the design's NOW.asOf; empty in the office layout). */
  asOf: string;
  /** Set when the page on screen opens a rail tool itself (the Tools page): its full-screen link then stays on the page. */
  toolFull?: ((tool: string) => void) | null;
}

const ID_LIKE = /^[A-Z][A-Z0-9]*$/;

/** The popup values for the frame's bag. */
export function popupValues(m: PopupManager, i: PopupInput): Bag {
  const st = m.state;
  const open = st.open ?? "";
  const shp: Record<string, boolean> = {};
  const shOpen: Record<string, (e?: { currentTarget: EventTarget | null }) => void> = {};
  for (const id of POPUP_IDS) {
    shp[popKey(id)] = open === id;
    shOpen[popKey(id)] = isRail(id) ? () => (m.is(id) ? m.close() : m.railOpen(id)) : (e) => m.toggle(id, e);
  }
  if (open) shp[popKey(open)] = true;
  const openKey = open ? popKey(open) : "";
  // aria-expanded for every trigger the blocks draw, the kit's included: "true" for the open one, "false" for the rest.
  const shx = new Proxy({} as Record<string, string | undefined>, {
    get: (_o, k) => (typeof k === "string" && ID_LIKE.test(k) ? (k === openKey ? "true" : "false") : undefined),
  });
  const an = st.anch ?? { left: 16, right: 200, top: 120 };
  const va = st.va;

  // The rail mini popup's frame (S20, P-10 to P-14).
  const t = RAIL_TOOLS[open] ?? { title: "", app: "", icon: "shg-cal", tool: "cal" };
  const free = !!st.toolPos;
  let style: string;
  if (st.toolPos) style = "left:" + Math.round(st.toolPos.x) + "px;top:" + Math.round(st.toolPos.y) + "px";
  else {
    const a = st.anch ?? { mid: 140, rl: 1380 };
    let H = 900;
    let W = 1440;
    try {
      H = window.innerHeight;
      W = window.innerWidth;
    } catch {
      // the server's render: the design's own default window
    }
    const right = W - (a.rl || W - 66) + 10;
    const top = Math.max(12, Math.min((a.mid || 140) - 30, H - 452));
    style = "top:" + Math.round(top) + "px;right:" + Math.round(right) + "px;--nub:" + Math.round((a.mid || 140) - top) + "px";
  }
  const toolHash = "#tool-" + t.tool;

  return {
    shp,
    shx,
    shOpen,
    shCloseBtn: () => m.close(),
    shScrim: () => m.close(),
    shAskKeep: () => m.askKeep(),
    shAskDiscard: () => m.askDiscard(),
    shAsk: st.ask,
    shMenuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => m.menuKey(e),
    shKeepFocus: (e?: { preventDefault?: () => void }) => e?.preventDefault?.(),
    shAnchStyle: "left:" + Math.round(an.left) + "px;top:" + Math.round(an.top) + "px",
    shAnchRight: "left:" + Math.round(an.right) + "px;top:" + Math.round(an.top) + "px;transform:translateX(-100%)",

    // The profile menu (P-07): its View as fold, Settings (P-08) and Help (P-05), both given focus back to the profile button.
    shVaOpen: va,
    shVaExpanded: va ? "true" : "false",
    shVaChev: va ? "transform:rotate(90deg)" : "",
    shVaToggle: () => m.store.set({ va: !m.state.va }),
    shPfSettings: () => m.open("P-08", document.getElementById("sv-pf-b")),
    shPfHelp: () => m.open("P-05", document.getElementById("sv-pf-b")),

    // The Dashboard's period and leaderboard menus (P-21, P-22) open from the page.
    shPeriodOpen: (e?: { currentTarget: EventTarget | null }) => m.toggle("P-21", e),
    shBoardOpen: (e?: { currentTarget: EventTarget | null }) => m.toggle("P-22", e),

    shRailOpen: isRail(open),
    shPopId: open,
    shPopDocked: !free,
    shPopFree: free,
    shPopCls: free ? " is-free" : "",
    shPopStyle: style,
    shToolTitle: t.title,
    shToolApp: i.offline ? i.asOf : t.app,
    shToolIcon: t.icon,
    shToolFullHref: i.link("Tools", toolHash),
    shToolFull: (e?: { preventDefault?: () => void }) => {
      const full = i.toolFull;
      if (!full) return;
      e?.preventDefault?.();
      m.close(true);
      full("tool-" + t.tool);
    },
    shRedock: () => m.redock(),
    shDragStart: (e: Parameters<PopupManager["dragStart"]>[0]) => m.dragStart(e),
    shDragMove: (e: Parameters<PopupManager["dragMove"]>[0]) => m.dragMove(e),
    shDragEnd: (e: Parameters<PopupManager["dragEnd"]>[0]) => m.dragEnd(e),

    ...m.toast.values(),
  };
}
