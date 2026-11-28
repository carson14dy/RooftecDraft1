// The header bar (S1 to S8): the logo, search, the company and team switchers, the connection pill, help, notifications and the profile button.
// Ported from the pinned shell template (A4): the markup is the generated block, unchanged (app/ui/generated/_shell/),
// and the values come from the office layout's bag (./bag.ts). A part of the office frame (./Frame.tsx).
import type { ReactNode } from "react";

import { HeaderBar as Block } from "../ui/generated/_shell/Header";
import type { Bag } from "../ui/runtime";

export function Header({ bag }: { bag: Bag }): ReactNode {
  return Block(bag);
}
