// The bottom-left card (S18, S19): the sidebar switch and Settings.
// Ported from the pinned shell template (A4): the markup is the generated block, unchanged (app/ui/generated/_shell/),
// and the values come from the office layout's bag (./bag.ts). A part of the office frame (./Frame.tsx).
import type { ReactNode } from "react";

import { Foot as Block } from "../ui/generated/_shell/Foot";
import type { Bag } from "../ui/runtime";

export function Foot({ bag }: { bag: Bag }): ReactNode {
  return Block(bag);
}
