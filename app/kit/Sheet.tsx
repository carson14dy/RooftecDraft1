// Modal sheets (K11, A5): the shell's sheets (P-03a, P-03b, P-04a, P-04b, P-08) and every kit sheet after them keep
// Tab inside, make the page behind them inert, stop it scrolling, and ask "Discard what you typed?" before typing is
// lost. The markup is the pinned template's (`.sh-modal`, `.sh-dlg`, `aria-modal="true"`); this is the behaviour, ported
// from the shell template's popup manager (its shModal, shTrapTab, shScrollLock and the inert part of shUpdate). The
// popup manager (app/shell/popups/manager.ts) calls these; they touch the page, nothing else.

/** The box Tab stays inside: the discard question when it is up, else the last open modal sheet; null when none is. */
export function modalBox(ask: boolean): HTMLElement | null {
  try {
    const q = ask ? document.getElementById("sh-ask") : null;
    if (q) return q;
    const all = document.querySelectorAll<HTMLElement>('[aria-modal="true"]');
    return all.length ? all[all.length - 1]! : null;
  } catch {
    return null;
  }
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Tab and Shift+Tab inside a modal sheet: from the last control to the first and back; nothing leaves it. */
export function trapTab(e: KeyboardEvent, ask: boolean): void {
  const box = modalBox(ask);
  if (!box) return;
  const f = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetWidth || x.offsetHeight);
  if (!f.length) {
    e.preventDefault();
    return;
  }
  const a = document.activeElement;
  const first = f[0]!;
  const last = f[f.length - 1]!;
  if (e.shiftKey && (a === first || !box.contains(a))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (a === last || !box.contains(a))) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * The page behind a modal sheet does not scroll. The gutter stays reserved while locked, so nothing shifts when the
 * lock goes on or off.
 */
export function scrollLock(on: boolean): void {
  try {
    const de = document.documentElement;
    if (on === (de.getAttribute("data-sh-lock") === "1")) return;
    if (on) {
      const bar = window.innerWidth - de.clientWidth;
      de.setAttribute("data-sh-lock", "1");
      de.style.overflow = "hidden";
      if (bar > 0) de.style.scrollbarGutter = "stable";
    } else {
      de.removeAttribute("data-sh-lock");
      de.style.overflow = "";
      de.style.scrollbarGutter = "";
    }
  } catch {
    // no page to lock
  }
}

/**
 * After each render: with a modal sheet open, the app and the rail mini popup are inert and the page is locked; with
 * the discard question up, every other sheet is inert too. Set before any focus moves.
 */
export function syncModal(ask: boolean): void {
  try {
    const modal = !!modalBox(ask);
    for (const el of [document.querySelector<HTMLElement>(".sv-app"), document.getElementById("rt-pop")]) {
      if (el && el.inert !== modal) el.inert = modal;
    }
    scrollLock(modal);
    const q = ask ? document.getElementById("sh-ask") : null;
    const qm = q?.closest(".sh-modal") ?? null;
    for (const m of document.querySelectorAll<HTMLElement>(".sh-modal")) {
      const v = !!qm && m !== qm;
      if (m.inert !== v) m.inert = v;
    }
  } catch {
    // no page
  }
}

/** A press inside a sheet's box makes the box focusable, so focus has somewhere to stay (the design's pointer rule). */
export function holdSheetFocus(target: EventTarget | null): void {
  try {
    const d = (target as Element | null)?.closest?.(".sh-modal .sh-dlg");
    if (d && !d.hasAttribute("tabindex")) (d as HTMLElement).tabIndex = -1;
  } catch {
    // not an element
  }
}
