// The one button of a refused write while previewing (Gates 3; app/lib/view-as-retry.ts). It shows only when a write was refused with 403
// view_as_read_only, so no default screen changes. "Leave the preview and do this" ends the preview and repeats the same request as the Owner.
import { useState, useSyncExternalStore } from "react";

import { currentOffer, dismissLeaveOffer, leaveAndRepeat, subscribeOffer } from "../lib/view-as-retry";
import type { Language } from "../lib/people";
import type { Words } from "../lib/words";

export function leavePreviewWords(words: Words | undefined, language: Language = "en") {
  return { button: words ? words.wordFor("app.leave-the-preview-and-do-this", language) : "Leave the preview and do this" };
}

export function LeavePreview({ words, language = "en" }: { words?: Words; language?: Language }) {
  const offer = useSyncExternalStore(subscribeOffer, currentOffer, () => null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  if (!offer) return null;
  const w = leavePreviewWords(words, language);
  return (
    <div data-leave-preview role="alert" className="state-body" style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 1000, background: "#fff", borderTop: "1px solid #ccc", padding: 12 }}>
      <p className="state-message">{failed || offer.message}</p>
      <div className="state-actions">
        <button
          type="button"
          className="kit-act"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setFailed("");
            leaveAndRepeat(offer)
              .catch((e: unknown) => setFailed(e instanceof Error ? e.message : String(e)))
              .finally(() => setBusy(false));
          }}
        >
          {w.button}
        </button>
        <button type="button" className="kit-act" disabled={busy} onClick={dismissLeaveOffer}>
          Close
        </button>
      </div>
    </div>
  );
}
