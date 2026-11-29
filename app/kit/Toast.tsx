// The toast (K13, A5): one short note at the bottom of the window (at the top while a sheet is open), with Undo for
// six seconds when the action can be undone, or "Recorded" for a fact that cannot be. Its clock stops while the pointer
// or keyboard focus is on it. Ported from the shell template (shToast, shToastArm, shToastPlace and the toast values);
// the markup is the template's (`.sh-toasts` in the popups block, app/shell/popups/Popups.tsx).
import type { PopStore, Toast } from "../shell/popups/state";

/** How long a toast stays: with Undo, and without (ms). */
export const TOAST_MS = { undo: 6000, plain: 4000 };

export class ToastCore {
  /** The Undo the toast offers now. */
  undo: (() => void) | null = null;
  /** The pointer or focus is on the toast: its clock is stopped. */
  hold = false;
  timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly store: PopStore) {}

  /**
   * Shows a toast. `undo` offers Undo for six seconds; `recorded` makes it a recorded fact ("Recorded · …", no Undo);
   * `link` adds a link; `ms` sets another duration.
   */
  show(text: string, undo?: (() => void) | null, recorded?: boolean, link?: { href: string; label: string } | null, ms?: number): void {
    clearTimeout(this.timer);
    this.hold = false;
    // Undo only on a reversible action: a recorded fact is never undone from its toast (Recorded, no Undo).
    this.undo = !recorded && typeof undo === "function" ? undo : null;
    const toast: Toast = {
      text: recorded ? "Recorded" + (text ? " · " + text : "") : text,
      undo: !!this.undo,
      ms: Number(ms) > 0 ? Number(ms) : this.undo ? TOAST_MS.undo : TOAST_MS.plain,
      id: Date.now(),
      link: link && link.href ? link : null,
    };
    this.store.set({ toast }, null, () => this.arm());
  }

  /** Starts the toast's clock again (unless it is held). */
  arm(): void {
    clearTimeout(this.timer);
    const t = this.store.get().toast;
    if (!t || this.hold) return;
    this.timer = setTimeout(() => {
      this.undo = null;
      this.hold = false;
      this.store.set({ toast: null });
    }, t.ms);
  }

  /** After a render: a toast that went clears its hold; a new toast, or a sheet opening or closing, is placed again. */
  after(prev: { toast: Toast | null; open: string | null }, cur: { toast: Toast | null; open: string | null }): void {
    if (!cur.toast && prev.toast) {
      this.hold = false;
      clearTimeout(this.timer);
    }
    if (cur.toast && (cur.toast !== prev.toast || cur.open !== prev.open)) place();
  }

  stop(): void {
    clearTimeout(this.timer);
  }

  /** The toast's values for the popups block. */
  values(): Record<string, unknown> {
    const t = this.store.get().toast;
    return {
      shToastOn: !!t,
      shToastText: t ? t.text : "",
      shToastUndo: !!t?.undo,
      shToastLink: !!t?.link,
      shToastHref: t?.link ? t.link.href : "",
      shToastLinkText: t?.link ? t.link.label : "",
      shToastUndoDo: () => {
        const u = this.undo;
        this.undo = null;
        this.hold = false;
        clearTimeout(this.timer);
        this.store.set({ toast: null });
        if (u) u();
      },
      shToastHold: () => {
        this.hold = true;
        clearTimeout(this.timer);
      },
      shToastGo: () => {
        this.hold = false;
        this.arm();
      },
    };
  }
}

/**
 * The toast keeps clear of the controls it would cover that matter now: controls in a fixed or sticky layer (a sheet's
 * action row) and the group the person just used (the focused control's parent's parent). It moves up from the bottom,
 * or down from the top while a sheet is open, past those controls; when that would leave the window it stays where it
 * was. Other page content that scrolls under it is not counted.
 */
export function place(): void {
  try {
    const box = document.querySelector<HTMLElement>(".sh-toasts");
    const t = box?.querySelector<HTMLElement>(".sh-toast");
    if (!box || !t) return;
    box.style.top = "";
    box.style.bottom = "";
    const fromTop = document.documentElement.getAttribute("data-sh-lock") === "1";
    const H = window.innerHeight;
    const ctl = [...document.querySelectorAll<HTMLElement>('button, a[href], input, textarea, select, [role="button"]')].filter(
      (el) => !box.contains(el) && !el.closest("[inert]") && el.getClientRects().length,
    );
    box.style.visibility = "hidden";
    const a = document.activeElement;
    const grp = a && a !== document.body && !box.contains(a) && a.parentElement ? (a.parentElement.parentElement ?? a.parentElement) : null;
    const pinned = (el: Element) => {
      if (grp && grp !== document.body && grp.contains(el)) return true;
      for (let x: Element | null = el; x && x !== document.body; x = x.parentElement) {
        const ps = getComputedStyle(x).position;
        if (ps === "fixed" || ps === "sticky") return true;
      }
      return false;
    };
    const seen = (el: Element, b: DOMRect) => {
      const x = document.elementFromPoint(Math.min(Math.max(b.left + b.width / 2, 0), window.innerWidth - 1), Math.min(Math.max(b.top + b.height / 2, 0), H - 1));
      return !!x && (el === x || el.contains(x) || x.contains(el));
    };
    for (let i = 0; i < 4; i++) {
      const r = t.getBoundingClientRect();
      const hit = ctl
        .map((el) => [el, el.getBoundingClientRect()] as const)
        .filter(([el, b]) => b.width && b.height && b.left < r.right && b.right > r.left && b.top < r.bottom + 8 && b.bottom > r.top - 8 && seen(el, b) && pinned(el))
        .map((x) => x[1]);
      if (!hit.length) break;
      if (i === 3) {
        box.style.top = "";
        box.style.bottom = "";
        break;
      }
      if (fromTop) box.style.top = Math.round(Math.max(...hit.map((b) => b.bottom)) + 8) + "px";
      else box.style.bottom = Math.round(H - Math.min(...hit.map((b) => b.top)) + 8) + "px";
      const n = t.getBoundingClientRect();
      if (n.top < 8 || n.bottom > H - 8) {
        box.style.top = "";
        box.style.bottom = "";
        break;
      }
    }
    box.style.visibility = "";
  } catch {
    try {
      document.querySelector<HTMLElement>(".sh-toasts")!.style.visibility = "";
    } catch {
      // no toast region
    }
  }
}
