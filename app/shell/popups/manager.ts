// The popup manager (K11, A5; plan 1.1, "Popups"): one popup at a time in the office frame. Ported from the pinned
// shell template's popup manager (its shOpen, shClose, shFocusIn, shKeyDoc, shPointerDoc, shRailOpen, shAnchFit, the
// drag of the rail mini popups and the popup part of shUpdate), as behaviour only: what a popup shows is not here.
//
// - An open remembers what to give focus back to; a popup opened from inside another gives focus back to that popup's
//   trigger. Menus focus their checked or first item, sheets their first field (or their title), the search results
//   keep focus in the field, everything else takes focus itself.
// - Esc, the Close button and a click outside close it. A click outside moves no focus (the click put it where the
//   person wanted it); only when it left focus on nothing does focus go back to the trigger, and never to the search
//   field, which would open its results again. A sheet with typing in it asks "Discard what you typed?" first.
// - A rail mini popup closing on its short animation is called off when another rail tool opens in the meantime: the
//   new one is drawn and animated in, never left half faded.
// - The rail mini popups (P-10 to P-14) open docked to their rail button, drag free by their header (not on a phone),
//   and dock again when dropped near the rail or on the dock button.
//
// It works on a store (./state.ts): the office layout's own, or, in the sample test build, the design logic's state.
import { focusMenu, menuKey } from "../../kit/Menu";
import { holdSheetFocus, modalBox, scrollLock, syncModal, trapTab } from "../../kit/Sheet";
import { ToastCore } from "../../kit/Toast";
import { popClose, popOpen, type Going } from "../../motion/bounce";
import type { Anchor, PopState, PopStore } from "./state";

/** The shell's popup ids (the design's list): the header's, the sheets, Settings, New, the rail tools, the page menus. */
export const POPUP_IDS = ["P-01", "P-02", "P-03", "P-03a", "P-03b", "P-04", "P-04a", "P-04b", "P-05", "P-06", "P-07", "P-08", "P-09", "P-10", "P-11", "P-12", "P-13", "P-14", "P-21", "P-22", "CONN"] as const;

/** The five rail tools: id, the rail button's element id, title, subtitle, icon and the Tools fragment. */
export const RAIL_TOOLS: Readonly<Record<string, { tab: string; title: string; app: string; icon: string; tool: string }>> = {
  "P-10": { tab: "rt-tab-cal", title: "Calendar", app: "Bookings and team calendar", icon: "shg-cal", tool: "cal" },
  "P-11": { tab: "rt-tab-notes", title: "Notes", app: "Team notes", icon: "shg-note", tool: "notes" },
  "P-12": { tab: "rt-tab-tasks", title: "Tasks", app: "Team tasks", icon: "shg-tasks", tool: "tasks" },
  "P-13": { tab: "rt-tab-inbox", title: "Activity", app: "Customers and team", icon: "shg-inbox", tool: "inbox" },
  "P-14": { tab: "rt-tab-stats", title: "Website", app: "Website stats", icon: "shg-stats", tool: "stats" },
};

export const isRail = (id: string | null | undefined): boolean => /^P-1[0-4]$/.test(id ?? "");

/** The bag key of a popup id: P-03a is P03a, CONN is CONN. */
export const popKey = (id: string): string => String(id || "").replace(/[^A-Za-z0-9]/g, "");

/** The popups a window resize closes: they hang off a control that may move. */
const CLOSE_ON_RESIZE = new Set(["P-09", "P-21", "P-22"]);

/** What the page or the build adds to the manager; each is read when it is needed, so it may change between renders. */
export interface PopupOptions {
  /** A popup's own blank fields on each open (the kit's per-open context, in the sample build). */
  openCtx?: (id: string) => Record<string, unknown> | null | undefined;
  /** The single-key shortcuts are on (the Help popup's switch). */
  keysOn?: () => boolean;
  /** The page's own keys: true when the page used the key. */
  pageKey?: (e: KeyboardEvent) => boolean;
  /** N opens New lead (P-15) for a person who may add leads, where the page has that sheet. */
  canNewLead?: () => boolean;
}

interface Drag {
  pop: HTMLElement;
  orig: string;
  dx: number;
  dy: number;
  w: number;
  h: number;
  x: number | null;
  y: number | null;
  rail: number;
  sx: number;
  sy: number;
  near?: boolean;
}

type PointerLike = { button: number; target: EventTarget | null; currentTarget: EventTarget | null; clientX: number; clientY: number; pointerId: number };

function byId(id: string): HTMLElement | null {
  try {
    return document.getElementById(id);
  } catch {
    return null;
  }
}

function popEl(id: string): HTMLElement | null {
  try {
    return document.querySelector<HTMLElement>(`[data-sh-pop="${id}"]`);
  } catch {
    return null;
  }
}

/** Where a popup hangs off `trigger`: its edges in the page, below it, its middle and its left edge in the window. */
function anchorOf(trigger: Element | null | undefined): Anchor | null {
  try {
    if (!trigger?.getBoundingClientRect) return null;
    const r = trigger.getBoundingClientRect();
    return { left: r.left + window.scrollX, right: r.right + window.scrollX, top: r.bottom + window.scrollY + 6, ttop: r.top + window.scrollY, mid: r.top + r.height / 2, rl: r.left };
  } catch {
    // no layout
    return null;
  }
}

export class PopupManager {
  /** What focus goes back to when the open popup closes. */
  back: HTMLElement | null = null;
  /** Set by a close: the element focus goes to once the popup is gone. */
  focusTo: HTMLElement | null = null;
  /** A selector the next opening popup focuses instead of its default. */
  focusSel: string | null = null;
  closing = false;
  /** The rail mini popup's closing animation while it runs. */
  private going: Going | null = null;
  /** A rail tool opened while the last one was closing: animate it in on the next render. */
  private reanimate = false;
  askFrom: Element | null = null;
  drag: Drag | null = null;
  readonly toast: ToastCore;
  opts: PopupOptions = {};

  constructor(readonly store: PopStore) {
    this.toast = new ToastCore(store);
  }

  get state(): PopState {
    return this.store.get();
  }

  is(id: string): boolean {
    return this.state.open === id;
  }

  /** Opens `id` from `trigger`, with the popup's own fields in `extra`. */
  open(id: string, trigger?: Element | null, extra?: Record<string, unknown> | null, more?: Partial<PopState>): void {
    if (this.going) {
      // The last rail tool is still fading out: call that off, so the element this one is drawn in is not left at the
      // closing animation's end (transparent and shrunk) while it is open and holds focus.
      const g = this.going;
      this.going = null;
      this.closing = false;
      g.cancel();
      this.reanimate = isRail(id);
    }
    let back = (trigger as HTMLElement | null | undefined) ?? null;
    try {
      if (trigger?.closest?.("[data-sh-pop]") && this.back) back = this.back;
    } catch {
      // not an element
    }
    this.back = back;
    const anch = anchorOf(trigger);
    const ctx = this.opts.openCtx?.(id) ?? {};
    this.store.set({ open: id, anch, ask: false, dirty: false, va: false, ...more }, { ...ctx, ...(extra ?? {}) });
  }

  toggle(id: string, e?: { currentTarget: EventTarget | null } | null): void {
    if (this.is(id)) this.close();
    else this.open(id, (e?.currentTarget as Element | null | undefined) ?? null);
  }

  /** Closes the open popup. `force` skips the discard question; `outside` is a click outside (no focus move, no animation). */
  close(force?: boolean, outside?: boolean): void {
    const st = this.state;
    if (!st.open || this.closing) return;
    if (!force && st.dirty) {
      if (!st.ask) this.askFrom = typeof document === "undefined" ? null : document.activeElement;
      this.store.set({ ask: true });
      return;
    }
    const back = this.back;
    this.back = null;
    const closing = st.open;
    const finish = () => {
      this.closing = false;
      if (this.state.open !== closing) return;
      this.focusTo = outside ? null : back;
      this.store.set({ open: null, anch: null, ask: false, dirty: false, va: false });
      // Not for the search results: their trigger is the search field, and focusing it opens them again.
      if (outside && closing !== "P-01") {
        setTimeout(() => {
          try {
            const a = document.activeElement;
            if ((!a || a === document.body) && back?.isConnected) back.focus({ preventScroll: true });
          } catch {
            // gone
          }
        }, 0);
      }
    };
    const pop = isRail(closing) ? byId("rt-pop") : null;
    if (pop && !outside) {
      const going = popClose(pop);
      if (going) {
        this.closing = true;
        this.going = going;
        // A rail tool opened meanwhile calls the animation off (open()); then this close is over and does nothing.
        const done = () => {
          if (this.going !== going) return;
          this.going = null;
          finish();
        };
        going.finished.then(done, done);
        return;
      }
    }
    finish();
  }

  askKeep(): void {
    this.store.set({ ask: false });
  }

  askDiscard(): void {
    this.store.set({ dirty: false, ask: false }, null, () => this.close(true));
  }

  /** Opens a rail tool docked to its rail button (the rail, the New menu and the T shortcut use it). */
  railOpen(id: string, focusSel?: string): void {
    const tab = byId(RAIL_TOOLS[id]?.tab ?? "");
    let back: HTMLElement | null = null;
    try {
      const a = document.activeElement;
      if (a?.closest?.("[data-sh-pop]") && this.back) back = this.back;
    } catch {
      // none
    }
    if (focusSel) this.focusSel = focusSel;
    this.open(id, tab, null, { toolPos: null });
    if (back) this.back = back;
  }

  /** Focus into a popup that just opened. */
  focusIn(id: string): void {
    const el = popEl(id);
    if (!el || id === "P-01") return;
    if (this.focusSel) {
      const sel = this.focusSel;
      this.focusSel = null;
      const f = el.querySelector<HTMLElement>(sel);
      if (f) {
        f.focus();
        return;
      }
    }
    if (focusMenu(el)) return;
    if (el.getAttribute("aria-modal") === "true") {
      const f = el.querySelector<HTMLInputElement>("input:not([disabled]),select:not([disabled]),textarea:not([disabled])");
      if (f) {
        f.focus();
        if (typeof f.select === "function") f.select();
        return;
      }
      const h = el.querySelector<HTMLElement>("h2[tabindex]");
      if (h) {
        h.focus();
        return;
      }
    }
    try {
      el.focus({ preventScroll: true });
    } catch {
      // not focusable
    }
  }

  menuKey(e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }): void {
    menuKey(e, () => this.close());
  }

  /** The document's keys: Esc, Tab inside a sheet, and the shortcuts / ? T N. */
  keyDoc(e: KeyboardEvent): void {
    const st = this.state;
    if (e.key === "Escape") {
      if (st.ask) {
        e.preventDefault();
        this.askKeep();
        return;
      }
      if (st.open) {
        e.preventDefault();
        this.close();
      }
      return;
    }
    if (e.key === "Tab") {
      trapTab(e, st.ask);
      return;
    }
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    const tag = t?.tagName ? String(t.tagName).toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select" || t?.isContentEditable || modalBox(st.ask)) return;
    if (this.opts.pageKey?.(e)) return;
    if (this.opts.keysOn && !this.opts.keysOn()) return;
    // What focus goes back to when the popup a shortcut opens is closed: the element that had focus, or, when that is
    // inside the popup this one replaces (a menu item, a mini popup, Help's own list), what that popup gave focus back
    // to, since the element itself is gone once it closes; the shortcut's own button when there is neither.
    const prev = this.back;
    const from = () => {
      const a = document.activeElement as HTMLElement | null;
      if (!a || a === document.body) return null;
      return a.closest?.("[data-sh-pop]") ? (prev?.isConnected ? prev : null) : a;
    };
    if (e.key === "/") {
      const i = byId("sv-search-in");
      if (i) {
        e.preventDefault();
        i.focus();
      }
      return;
    }
    if (e.key === "?") {
      e.preventDefault();
      if (this.is("P-05")) {
        this.close();
        return;
      }
      const back = from();
      this.open("P-05", byId("sv-help-b"));
      this.back = back ?? byId("sv-help-b");
      return;
    }
    if (e.key === "t" || e.key === "T") {
      e.preventDefault();
      const back = from();
      this.railOpen("P-12");
      this.back = back ?? byId("rt-tab-tasks");
      return;
    }
    if ((e.key === "n" || e.key === "N") && this.opts.canNewLead?.()) {
      e.preventDefault();
      const back = from();
      this.open("P-15", byId("sh-new-b"));
      this.back = back ?? byId("sh-new-b");
    }
  }

  /** A press anywhere (capture phase): outside the open popup and its trigger, it closes the popup. Sheets stay. */
  pointerDoc(e: Event): void {
    holdSheetFocus(e.target);
    const st = this.state;
    if (!st.open || st.ask) return;
    const el = popEl(st.open);
    if (!el || el.getAttribute("aria-modal") === "true") return;
    const t = e.target as Element | null;
    if (t && el.contains(t)) return;
    if (this.back?.contains?.(t)) return;
    if (t?.closest && (t.closest(".sh-toasts") || (st.open === "P-01" && t.closest(".sv-search")))) return;
    this.close(true, true);
  }

  /**
   * A resize closes the menus that hang off a control that may have moved. A docked rail mini popup stays open and is
   * measured against its rail button again: its place is the button's left edge and middle, and the rail moves with the
   * window's right edge (a wider or narrower window, browser zoom, a tablet turned), so the next render keeps it beside
   * the rail instead of where the button was. Its top also depends on the window's height (values.ts), so a change of
   * height alone draws it again too (A5, review 5). A popup dragged free keeps its place where it still fits, and is
   * brought back inside the window, 8 px clear, the way `dragMove` keeps a dragged popup, where a narrower or shorter
   * window left it partly or wholly outside (above 600 px wide; at 600 and narrower the shell sheet's own rule places
   * it) (A5, review 5). Its anchor is measured again too, so docking it later puts it beside the button in the window
   * it is in now, not the one it was dragged in (A5, review 4).
   */
  resized(): void {
    const st = this.state;
    let W = 0;
    let H = 0;
    try {
      W = window.innerWidth;
      H = window.innerHeight;
    } catch {
      // no window
    }
    // Kept on every resize, a rail tool open or not, so a height change made while none was open still counts.
    const heightChanged = H !== this.winH;
    this.winH = H;
    const p = st.open;
    if (p && CLOSE_ON_RESIZE.has(p)) {
      this.close(true, true);
      return;
    }
    const a = this.railAnchor();
    if (!a) return;
    const patch: Partial<PopState> = {};
    const o = st.anch;
    if (!o || o.rl !== a.rl || o.mid !== a.mid || (!st.toolPos && heightChanged)) patch.anch = a;
    const tp = st.toolPos;
    if (tp && W > 600 && !this.drag && !this.closing) {
      const r = byId("rt-pop")?.getBoundingClientRect?.();
      if (r && r.width > 0 && r.height > 0) {
        const x = Math.max(8, Math.min(tp.x, W - r.width - 8));
        const y = Math.max(8, Math.min(tp.y, H - r.height - 8));
        if (x !== tp.x || y !== tp.y) patch.toolPos = { x, y };
      }
    }
    if (patch.anch || patch.toolPos) this.store.set(patch);
  }

  /** The window's height at the last resize, so a change of height alone draws a docked rail tool again. */
  private winH = -1;

  /** The open rail tool's rail button measured now, or null when no rail tool is open or there is no layout. */
  private railAnchor(): Anchor | null {
    const p = this.state.open;
    if (!isRail(p)) return null;
    return anchorOf(byId(RAIL_TOOLS[p!]?.tab ?? ""));
  }

  /** Docks the open rail tool to its rail button, measured now: the window may have changed width since it opened. */
  private dock(): void {
    const a = this.railAnchor();
    this.store.set(a ? { toolPos: null, anch: a } : { toolPos: null });
  }

  /** An anchored kit popover opens above its trigger when the room below is short, and stays inside the window. */
  anchFit(s: PopState): void {
    try {
      const a = s.anch;
      if (!a || !s.open) return;
      const el = document.querySelector<HTMLElement>(`.kit-pop.sh-anch[data-sh-pop="${s.open}"]`);
      if (!el || getComputedStyle(el).position !== "absolute") return;
      const h = el.offsetHeight;
      const w = el.offsetWidth;
      const sx = window.scrollX;
      const sy = window.scrollY;
      const H = window.innerHeight;
      const W = document.documentElement.clientWidth;
      let top = a.top;
      if (top + h > sy + H - 8) {
        const up = (a.ttop === undefined ? a.top : a.ttop) - 6 - h;
        top = up >= sy + 8 ? up : Math.max(sy + 8, sy + H - 8 - h);
      }
      top = Math.round(top);
      const left = Math.round(Math.max(sx + 8, Math.min(a.left, sx + W - 8 - w)));
      if (a.fitT === top && a.fitL === left) return;
      el.style.top = top + "px";
      el.style.left = left + "px";
      this.store.set({ anch: { ...a, fitT: top, fitL: left } });
    } catch {
      // no layout
    }
  }

  /** After each render: the modal layer, the fitted place, the toast, focus in and out, the mini popup's opening. */
  after(p: PopState, s: PopState): void {
    syncModal(s.ask);
    if (s.open && s.anch) this.anchFit(s);
    this.toast.after(p, s);
    const fresh = !!s.open && s.open !== p.open;
    if (fresh) this.focusIn(s.open!);
    if (isRail(s.open) && ((fresh && !isRail(p.open)) || this.reanimate)) {
      this.reanimate = false;
      const pop = byId("rt-pop");
      if (pop) popOpen(pop);
    }
    if (!s.open && p.open) {
      const b = this.focusTo;
      this.focusTo = null;
      if (b) {
        try {
          if (b.isConnected) b.focus({ preventScroll: true });
          else if (b.id) byId(b.id)?.focus({ preventScroll: true });
        } catch {
          // gone
        }
      }
    }
    if (s.ask && !p.ask) byId("sh-ask-keep")?.focus();
    if (!s.ask && p.ask) {
      const f = this.askFrom as HTMLElement | null;
      this.askFrom = null;
      if (s.open) {
        if (f?.isConnected && !f.closest("[inert]")) f.focus();
        else this.focusIn(s.open);
      }
    }
  }

  /** The frame is going: no sheet lock, no toast clock. */
  unmount(): void {
    scrollLock(false);
    this.toast.stop();
  }

  // ---- The rail mini popups: the header drags them free (not on a phone); dropping near the rail docks them again.

  dragStart(e: PointerLike): void {
    if (e.button !== 0 || (e.target as Element | null)?.closest?.("button,a,input")) return;
    let W = 1440;
    try {
      W = window.innerWidth;
    } catch {
      // default width
    }
    if (W <= 600) return;
    const head = e.currentTarget as HTMLElement | null;
    const pop = head?.closest<HTMLElement>(".rt-pop");
    if (!head || !pop) return;
    const r = pop.getBoundingClientRect();
    let rail = W;
    try {
      const rl = document.querySelector(".sv-rail");
      if (rl) rail = rl.getBoundingClientRect().left;
    } catch {
      // no rail
    }
    this.drag = { pop, orig: pop.getAttribute("style") ?? "", dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height, x: null, y: null, rail, sx: e.clientX, sy: e.clientY };
    try {
      head.setPointerCapture(e.pointerId);
    } catch {
      // no capture
    }
  }

  dragMove(e: PointerLike): void {
    const d = this.drag;
    if (!d) return;
    if (d.x === null && Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) < 4) return;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const x = Math.max(8, Math.min(e.clientX - d.dx, W - d.w - 8));
    const y = Math.max(8, Math.min(e.clientY - d.dy, H - d.h - 8));
    if (d.x === null) {
      d.pop.classList.add("is-drag", "is-free");
      d.pop.style.right = "auto";
      const nub = d.pop.querySelector<HTMLElement>(".rt-nub");
      if (nub) nub.style.display = "none";
    }
    d.x = x;
    d.y = y;
    d.pop.style.left = x + "px";
    d.pop.style.top = y + "px";
    d.near = x + d.w > d.rail - 36;
    d.pop.classList.toggle("is-near", d.near);
  }

  dragEnd(e: PointerLike): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    try {
      (e.currentTarget as HTMLElement | null)?.releasePointerCapture(e.pointerId);
    } catch {
      // released
    }
    d.pop.classList.remove("is-drag", "is-near");
    if (d.x === null || d.y === null) return;
    const nub = d.pop.querySelector<HTMLElement>(".rt-nub");
    if (nub) nub.style.display = "";
    if (d.near) {
      if (!this.state.toolPos) {
        d.pop.classList.remove("is-free");
        d.pop.setAttribute("style", d.orig);
      }
      this.dock();
    } else this.store.set({ toolPos: { x: d.x, y: d.y } });
  }

  redock(): void {
    this.dock();
  }
}
