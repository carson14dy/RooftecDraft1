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
  return (
    <>
      {Block(bag)}
      <RevenueConfirm bag={bag} />
    </>
  );
}

/**
 * "Show revenue totals to <role>?" (P-118, A16a): the design's confirm sheet, drawn here because the office frame does not carry
 * the kit's sheets. Drawn only in the office layout (the sample build keeps the design's own logic and has no shRevOpen).
 */
function RevenueConfirm({ bag }: { bag: Bag }): ReactNode {
  if (!bag.shRevOpen) return null;
  return (
    <div className="sh-modal">
      <div className="sh-scrim" aria-hidden="true" onClick={bag.shScrim} />
      <div id="sh-rev" className="sh-dlg kit-dlg" role="dialog" aria-modal="true" aria-labelledby="sh-rev-h" style={{ width: "400px" }} data-sh-pop="P-118">
        <div className="sh-dlgh">
          <h2 id="sh-rev-h" tabIndex={-1}>{bag.shRevTitle}</h2>
          <button type="button" className="sh-x sv-f" aria-label="Close" onClick={bag.shCloseBtn}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <p className="kit-p">Everyone with this role will see company paid and outstanding totals on the Dashboard and in Reports.</p>
        <div className="sh-acts">
          <button type="button" className="sv-btn sv-f" onClick={bag.shCloseBtn}>Cancel</button>
          <button type="button" className="sv-btn sv-pri sv-f" disabled={bag.shRevBusy} onClick={bag.shRevOn}>Turn on</button>
        </div>
      </div>
    </div>
  );
}
