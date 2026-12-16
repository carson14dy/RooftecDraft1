// The office frame (A4; plan 1.1): the one shared layout drawn around every office page. The pinned shell template's
// frame, element for element: the symbols, then the app column with the header bar, the view-as bar, the left column
// (nav card and bottom-left card), the page in <main>, and the right rail; then the popups (A5: the rail mini popups,
// the New menu, Settings, the sheets, the discard question and the toast). The office layout (app/routes/_office.tsx)
// draws it around its pages; the sample test build draws it around each design page on sample data, which is where
// the pixel gate compares it with the design (tests/visual).
import type { ReactNode } from "react";

import { Symbols } from "../ui/generated/_shell/Symbols";
import { cat, type Bag } from "../ui/runtime";
import { Foot } from "./Foot";
import { Header } from "./Header";
import { JobTabsFocus } from "./JobTabsFocus";
import { Nav } from "./Nav";
import { Popups } from "./popups/Popups";
import { Rail } from "./Rail";
import { LeavePreview } from "../kit/LeavePreview";
import { ViewAsBar } from "./ViewAsBar";

export function OfficeFrame({ bag, children, after }: { bag: Bag; children: ReactNode; after?: ReactNode }): ReactNode {
  return (
    <>
      {Symbols(bag)}
      <div className="sv-app">
        <Header bag={bag} />
        <ViewAsBar bag={bag} />
        <div className="sv-shell">
          <div className={cat("sv-sidecol", bag.shSideCls)}>
            <Nav bag={bag} />
            <Foot bag={bag} />
          </div>
          <main className="sv-main" id="sv-main">
            {children}
          </main>
          <Rail bag={bag} />
        </div>
      </div>
      <Popups bag={bag} />
      <JobTabsFocus />
      <LeavePreview />
      {after}
    </>
  );
}
