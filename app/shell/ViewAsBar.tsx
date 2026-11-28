// The view-as bar (2.6): "Viewing as Gabe, Sales. Back to Carson", shown only while the viewer is previewing another person (A16b).
// Ported from the pinned shell template (A4): the markup is the generated block, unchanged (app/ui/generated/_shell/),
// and the values come from the office layout's bag (./bag.ts). A part of the office frame (./Frame.tsx).
import type { ReactNode } from "react";

import { ViewAsBar as Block } from "../ui/generated/_shell/Header";
import type { Bag } from "../ui/runtime";

export function ViewAsBar({ bag }: { bag: Bag }): ReactNode {
  return Block(bag);
}
