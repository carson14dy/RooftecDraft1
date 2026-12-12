import { useEffect, useRef } from "react";

// The page's one status line (role=status). It sits at the top of the page's content, in the flow, and the office layout scrolls: a button far down a
// long page (Lead's Book visit) said "not built yet" above the viewport, where nobody saw it. A new sentence is scrolled into view, so the answer to a
// press is always on screen. It is not sticky: nothing clears a status, so a pinned line would stay over the page for the rest of the visit.

/** Bring the line into view if it is not; the least scroll that does it. */
export function revealStatus(el: { scrollIntoView?: (o: { block: "nearest" }) => void } | null): void {
  el?.scrollIntoView?.({ block: "nearest" });
}

export function StatusLine({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (text) revealStatus(ref.current);
  }, [text]);
  if (!text) return null;
  return (
    <p ref={ref} className="kit-p kit-status" role="status">
      {text}
    </p>
  );
}
