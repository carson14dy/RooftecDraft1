// The project frame (A6; plan 2.3): the part shared by the nine project pages, drawn above each page's own content:
// the breadcrumb, the job's title and sub line, the page's two context buttons and the More menu, the accountability
// strip (who is accountable, the next action, its due date), the eight job tabs and the 12-step track. Ported from the
// pinned shell template: the markup is the generated FRAME:PROJECT block, unchanged
// (app/ui/generated/_shell/ProjectFrame.tsx), and the page under it is the generated board's PageBody. The frame's
// behaviour that needs no data is here: the track's words, the due chip, the tab bar's current tab and dots, and the
// More menu through the frame's popup manager (K11). What the frame shows for a job (its steps' facts, the next action,
// who is accountable) stays on the design's logic in the sample test build until A28 ports the project frame's logic.
//
// Wired as the office frame was in A4: the sample test build draws each project design page inside it
// (app/sample/office.tsx); the production routes do not use it until A7b.
import type { ReactNode } from "react";

import { ProjectFrame as Block } from "../ui/generated/_shell/ProjectFrame";
import type { Bag } from "../ui/runtime";

/** One step of the 12-step track: its id, name and colour (the design's STEPS). */
export interface Step {
  id: string;
  name: string;
  color: string;
}

/** The step a job leaves the track by; it is never "Done" and never "Next". */
export const EXIT_STEP = "lost-dead";

/**
 * A step's word on the track for a job now at `now`: "Here now", "Done" (before it), "Next" (the one after it),
 * "Later", and "Exit" for Lost & Dead. A job in Lost & Dead has no Done or Next. `cls` is the step's class.
 */
export function trackWord(steps: readonly Step[], i: number, now: string): { word: string; cls: string; cur: boolean; done: boolean } {
  const s = steps[i]!;
  const at = steps.findIndex((x) => x.id === now);
  const exit = s.id === EXIT_STEP;
  const lost = now === EXIT_STEP;
  const done = !lost && i < at && !exit;
  const cur = s.id === now;
  const word = cur ? "Here now" : done ? "Done" : exit ? "Exit" : !lost && i === at + 1 ? "Next" : "Later";
  return { word, cls: "kit-trk-s" + (cur ? " is-cur" : done ? " is-done" : exit ? " is-exit" : ""), cur, done };
}

/**
 * The next action's due chip: "Due <when>" and its class; overdue ("now", or a date marked overdue) is drawn red; a next
 * action without a due date reads "unknown", never a date or zero (invariant 6).
 */
export function dueChip(due: string | null | undefined): { text: string; cls: string } {
  const d = String(due ?? "");
  const overdue = /^now$/i.test(d) || /overdue/i.test(d);
  return { text: d ? "Due " + d : "unknown", cls: "kit-due" + (overdue ? " is-ov" : d ? "" : " is-unk") };
}

/** Who is accountable, as the strip shows it: a person, or "Not assigned" with "?" when nobody is. */
export function accountable(p: { name: string; init: string } | null | undefined): { who: string; init: string } {
  return p ? { who: p.name, init: p.init } : { who: "Not assigned", init: "?" };
}

/** The tab bar: the current tab is marked `aria-current="page"`; a tab with something waiting on the person has a dot. */
export function frameTab(t: { id: string; label: string; href: string }, current: string | null, dots: readonly string[]) {
  const dot = dots.includes(t.id);
  return { label: t.label, href: t.href, cur: t.id === current ? "page" : null, dot, aria: t.label + (dot ? ", something here waits on you" : "") };
}

/** The page's context buttons: at most two; the first is the primary; a button that is off does nothing and says why. */
export function frameActions(acts: readonly { label: string; href?: string; go?: () => void; popup?: string; off?: boolean; why?: string }[]) {
  return acts.slice(0, 2).map((a, i) => ({
    label: a.label,
    href: a.href || "",
    isLink: !!a.href,
    isBtn: !a.href,
    popup: a.popup || "false",
    pri: i === 0 ? "sv-btn sv-pri sv-f" : "sv-btn sv-f",
    off: !!a.off,
    why: a.off ? a.why || "" : "",
    go: a.off ? () => {} : a.go || (() => {}),
  }));
}

/** The frame above a project page's own content (`children`), from the bag (`kitFrOn`, `kitFr…`). */
export function ProjectFrame({ bag, children }: { bag: Bag; children?: ReactNode }): ReactNode {
  return (
    <>
      {Block(bag)}
      {children}
    </>
  );
}
