// The right rail (S20): the five tools with their badges.
// Ported from the pinned shell template (A4): the markup is the generated block, unchanged (app/ui/generated/_shell/),
// and the values come from the office layout's bag (./bag.ts). A part of the office frame (./Frame.tsx).
import type { ReactNode } from "react";

import { Rail as Block } from "../ui/generated/_shell/Rail";
import type { Bag } from "../ui/runtime";

export function Rail({ bag }: { bag: Bag }): ReactNode {
  return Block(bag);
}
