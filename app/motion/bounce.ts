// Motion in the office frame (A5; plan 1.1, "Motion"): the spring lift and squish on the toolbar items and on cards
// marked data-bounce, and the rail mini popup's open and close. The numbers are the pinned shell template's own
// (its shBounce, shClose and shUpdate), copied exactly; tests/unit/motion-numbers.test.ts reads them from
// design/canvas/v1/_Shell.dc.html and fails if one differs.
//
// The `motion` package (pinned at 14.14.0) is imported here and nowhere else in the app, and only the office layout
// loads this file: the crew phone and the customer link page never carry it (tests/unit/client-bundle.test.ts).
// Nothing moves when the device asks for reduced motion: the springs are not bound, the close is not animated, and the
// mini popup's opening is a plain 150 ms fade, as the design has it.
import { animate, hover, press } from "motion";

/** A spring as the design writes it: a visual duration in seconds and a bounce. */
export interface Spring {
  type: "spring";
  visualDuration: number;
  bounce: number;
}

/** The spring set of one kind of element: how far it lifts and squishes, and the three springs it moves on. */
export interface BounceKind {
  /** Hover: grow by at most `upMax` (a fraction), or by `upPx` pixels of the element's larger side if that is less. */
  upMax: number;
  upPx: number;
  /** Press: shrink by at most `dnMax`, or by `dnPx` pixels of the larger side if that is less. */
  dnMax: number;
  dnPx: number;
  lift: Spring;
  down: Spring;
  back: Spring;
}

/** The toolbar items: the nav card, the header bar's buttons and links, the rail and the bottom-left card. */
export const TOOLS: BounceKind = {
  upMax: 0.04,
  upPx: 2,
  dnMax: 0.08,
  dnPx: 4,
  lift: { type: "spring", visualDuration: 0.22, bounce: 0 },
  down: { type: "spring", visualDuration: 0.12, bounce: 0 },
  back: { type: "spring", visualDuration: 0.26, bounce: 0.3 },
};

/** Cards marked data-bounce. */
export const CARDS: BounceKind = {
  upMax: 0.02,
  upPx: 6,
  dnMax: 0.02,
  dnPx: 8,
  lift: { type: "spring", visualDuration: 0.26, bounce: 0 },
  down: { type: "spring", visualDuration: 0.12, bounce: 0 },
  back: { type: "spring", visualDuration: 0.26, bounce: 0.3 },
};

/** The pointer rests this long on an element before it lifts (ms). */
export const HOVER_DELAY_MS = 90;

/** The rail mini popup opening: from 94 % and transparent, on this spring; under reduced motion a fade of this long. */
export const POP_OPEN = { from: 0.94, spring: { type: "spring", visualDuration: 0.26, bounce: 0.18 } as Spring, reducedDuration: 0.15 };

/** The rail mini popup closing (not under reduced motion, and not on an outside click): to 97 % and transparent. */
export const POP_CLOSE = { to: 0.97, duration: 0.12, ease: [0.23, 1, 0.32, 1] as [number, number, number, number] };

/**
 * The elements that bounce as toolbar items: the design's selector list, with the nav card and the rail picked by their
 * id and class instead of their English names. The design picks them by aria-label ("Main", "Tools"), which the
 * Español words change to "Principal" and "Herramientas", so its motion is lost in Español (docs/plan/open-items.md,
 * row C8, closed by A5). tests/unit/motion-numbers.test.ts checks that this list picks the same elements as the
 * design's on the design's English markup, and the same again when the labels are in Español.
 */
export const TOOL_SELECTOR =
  'nav#sv-side a, nav#sv-side button, header a:not(.sv-logo), header button:not([role^="menuitem"]):not([role="switch"]), aside.sv-rail button, .sv-foot button';

/** A press inside a card on one of these does not squish the card (the design's list). */
const INNER = 'a:not(.sv-cl),button,input,select,textarea,label,summary,[role="menu"],[role^="menuitem"],[role="dialog"],[tabindex],[contenteditable]';

function matches(q: string): boolean {
  try {
    return window.matchMedia(q).matches;
  } catch {
    return false;
  }
}

/** The device asks for reduced motion. */
export function reducedMotion(): boolean {
  return matches("(prefers-reduced-motion: reduce)");
}

const finished = (a: unknown): Promise<unknown> | null => {
  const d = (a && typeof a === "object" && "finished" in a ? (a as { finished: unknown }).finished : a) as { then?: unknown } | null;
  return d && typeof d.then === "function" ? (d as Promise<unknown>) : null;
};

/**
 * Binds the springs to the toolbar items and the data-bounce cards on the page now. Returns the function that unbinds
 * them and puts every element back as it was. Nothing is bound under reduced motion. When the frame has not drawn its
 * toolbar yet, it tries again every 60 ms, up to 30 times (the design's own wait).
 */
export function bindBounce(): () => void {
  let off: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const tryBind = (n: number) => {
    if (stopped || reducedMotion()) return;
    const fine = matches("(hover: hover) and (pointer: fine)");
    let tools: HTMLElement[] = [];
    let cards: HTMLElement[] = [];
    try {
      tools = [...document.querySelectorAll<HTMLElement>(TOOL_SELECTOR)];
      cards = [...document.querySelectorAll<HTMLElement>("[data-bounce]")];
    } catch {
      return;
    }
    if (!tools.length) {
      if (n < 30) timer = setTimeout(() => tryBind(n + 1), 60);
      return;
    }
    const offs: (() => void)[] = [];
    const bind = (el: HTMLElement, k: BounceKind, skip?: (ev?: Event) => boolean) => {
      const dim = () => Math.max(el.offsetWidth, el.offsetHeight, 1);
      let over = false;
      const go = (scale: number, how: Spring) => {
        el.style.willChange = "transform";
        const d = finished(animate(el, { scale }, how));
        const s = () => {
          el.style.willChange = "";
          if (scale === 1) el.style.transform = "";
        };
        if (d) d.then(s, s);
      };
      const up = () => 1 + Math.min(k.upMax, k.upPx / dim());
      if (fine) {
        offs.push(
          hover(el, () => {
            if (skip && skip()) return;
            let wait: ReturnType<typeof setTimeout> | 0 = setTimeout(() => {
              wait = 0;
              over = true;
              el.setAttribute("data-lift", "");
              go(up(), k.lift);
            }, HOVER_DELAY_MS);
            return () => {
              if (wait) {
                clearTimeout(wait);
                wait = 0;
                return;
              }
              over = false;
              el.removeAttribute("data-lift");
              go(1, k.lift);
            };
          }),
        );
      }
      offs.push(
        press(el, (_t, ev) => {
          if (skip && skip(ev)) return;
          go(1 - Math.min(k.dnMax, k.dnPx / dim()), k.down);
          return () => go(over ? up() : 1, k.back);
        }),
      );
    };
    for (const el of tools) bind(el, TOOLS);
    for (const el of cards) {
      bind(el, CARDS, (ev) => {
        if (el.querySelector('[aria-expanded="true"]')) return true;
        const t = ev?.target as Element | null | undefined;
        if (!t || !t.closest) return false;
        const inner = t.closest(INNER);
        return !!(inner && inner !== el && el.contains(inner));
      });
    }
    off = () => {
      for (const f of offs) {
        try {
          f();
        } catch {
          // already unbound
        }
      }
      for (const el of [...tools, ...cards]) {
        el.style.transform = "";
        el.style.willChange = "";
        el.removeAttribute("data-lift");
      }
    };
  };
  tryBind(0);
  return () => {
    stopped = true;
    clearTimeout(timer);
    if (off) off();
    off = null;
  };
}

/**
 * Binds the springs now and again whenever the reduced-motion choice changes (unbinding them when it turns on).
 * Returns the function that stops both.
 */
export function watchBounce(): () => void {
  let unbind = bindBounce();
  let mq: MediaQueryList | null = null;
  const change = () => {
    unbind();
    unbind = bindBounce();
  };
  try {
    mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener("change", change);
  } catch {
    mq = null;
  }
  return () => {
    mq?.removeEventListener("change", change);
    unbind();
  };
}

/** The rail mini popup appearing: scale and fade on the design's spring, or a plain fade under reduced motion. */
export function popOpen(el: Element): void {
  if (reducedMotion()) animate(el, { opacity: [0, 1] }, { duration: POP_OPEN.reducedDuration });
  else animate(el, { opacity: [0, 1], scale: [POP_OPEN.from, 1] }, POP_OPEN.spring);
}

/** A closing animation: when it ends, and how to call it off (the element goes back to how it was before it). */
export interface Going {
  finished: Promise<unknown>;
  cancel(): void;
}

/** The rail mini popup going: the animation, or null when nothing animates (reduced motion). */
export function popClose(el: Element): Going | null {
  if (reducedMotion()) return null;
  const a = animate(el, { opacity: 0, scale: POP_CLOSE.to }, { duration: POP_CLOSE.duration, ease: POP_CLOSE.ease });
  const done = finished(a);
  if (!done) return null;
  return {
    finished: done,
    cancel: () => {
      try {
        a.cancel();
      } catch {
        // already ended
      }
      // What the closing animation wrote goes too, so the element is drawn as it was opened.
      (el as HTMLElement).style.removeProperty("opacity");
      (el as HTMLElement).style.removeProperty("transform");
    },
  };
}
