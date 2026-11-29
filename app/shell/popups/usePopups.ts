// The popup manager in React (A5): the document's keys, presses and resizes go to the manager while the frame is on
// screen, and after every render the manager does what follows from the change (focus in and out, the modal layer,
// the toast, the mini popup's opening). The springs of app/motion/bounce.ts are bound here too, again whenever the
// bounce key changes: the office layout keys them by the person on screen and the page's address, so a move between
// office pages (no full load) binds the new page's data-bounce cards, and a redrawn toolbar is bound again.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { watchBounce } from "../../motion/bounce";
import { PopupManager } from "./manager";
import { CLOSED_STATE, localStore, useLocalState, type LocalStore, type PopState } from "./state";

/** Wires `m` to the document for as long as the calling component is mounted, and runs its after-render step. */
export function usePopupEffects(m: PopupManager, opts: { bounceKey?: unknown; flush?: () => void } = {}): void {
  const prev = useRef<PopState>(CLOSED_STATE);
  useEffect(() => {
    const key = (e: KeyboardEvent) => m.keyDoc(e);
    const down = (e: Event) => m.pointerDoc(e);
    const resize = () => m.resized();
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", down, true);
      window.removeEventListener("resize", resize);
      m.unmount();
    };
  }, [m]);
  useLayoutEffect(() => {
    const cur = m.state;
    const p = prev.current;
    prev.current = cur;
    m.after(p, cur);
    opts.flush?.();
  });
  const bounceKey = opts.bounceKey;
  useEffect(() => watchBounce(), [bounceKey]);
}

/** The office layout's popup manager, on a store of its own. */
export function useOfficePopups(bounceKey: unknown): { m: PopupManager; state: PopState; store: LocalStore } {
  const [{ m, store }] = useState(() => {
    const store = localStore();
    return { store, m: new PopupManager(store) };
  });
  const state = useLocalState(store);
  usePopupEffects(m, { bounceKey, flush: store.flush });
  return { m, state, store };
}
