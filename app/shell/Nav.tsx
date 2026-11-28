// The left nav card (S9 to S17): New and the eight tabs, the current one marked.
// Ported from the pinned shell template (A4): the markup is the generated block, unchanged (app/ui/generated/_shell/),
// and the values come from the office layout's bag (./bag.ts). A part of the office frame (./Frame.tsx).
import type { ReactNode } from "react";

import { Nav as Block } from "../ui/generated/_shell/Nav";
import type { Bag } from "../ui/runtime";

export function Nav({ bag }: { bag: Bag }): ReactNode {
  return Block(bag);
}
