// The job tabs row (the project frame's "Job tabs", .kit-tabs) scrolls sideways at phone width. The browser's own focus scroll leaves a
// tab that is only partly in view where it is (Payments at 390 px stood 39 px past the row's edge when focused), so a focused tab is
// scrolled in here: the whole tab inside the row. Draws nothing, and does nothing until a tab takes focus, so no page renders differently.
import { useEffect } from "react";

export function JobTabsFocus(): null {
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      const row = el?.closest('nav.kit-tabs[aria-label="Job tabs"]');
      const tab = el?.closest('nav.kit-tabs[aria-label="Job tabs"] a');
      if (!(row instanceof HTMLElement) || !(tab instanceof HTMLElement)) return;
      const r = row.getBoundingClientRect();
      const t = tab.getBoundingClientRect();
      const pad = 2;
      if (t.left < r.left + pad) row.scrollLeft -= r.left + pad - t.left;
      else if (t.right > r.right - pad) row.scrollLeft += t.right - (r.right - pad);
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);
  return null;
}
