// The office frame's popups (A5): the rail mini popups (P-10 to P-14), the New menu (P-09), the Dashboard's period and
// leaderboard menus (P-21, P-22), the company and team sheets (P-03a, P-03b, P-04a, P-04b), Settings (P-08), the
// "Discard what you typed?" question and the toast. The header's own popups (P-01 to P-07 and the connection popup)
// are drawn by the header bar's block (../Header.tsx). Ported from the pinned shell template: the markup is the
// generated block, unchanged (app/ui/generated/_shell/Popups.tsx), and the values come from the frame's bag
// (../bag.ts with ./values.ts). A part of the office frame (../Frame.tsx).
import type { ReactNode } from "react";

import { Popups as Block } from "../../ui/generated/_shell/Popups";
import type { Bag } from "../../ui/runtime";

export function Popups({ bag }: { bag: Bag }): ReactNode {
  return Block(bag);
}
