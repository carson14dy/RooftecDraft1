// The "Leave the preview and do this" offer (Gates 3). While the Owner previews another person every write is refused by the server (403
// view_as_read_only; server/view-as.ts): a write would run under the previewed role, so the refusal stays. The screen offers one button that ends
// the preview (DELETE /api/view-as, the same call the view-as bar makes) and repeats the same request as the Owner. api() raises the offer for
// any call the server refused for that reason; a control that is already off while previewing (the Pricebook) raises it with nothing to repeat.
// Nothing extra is recorded: the preview's own stop row is written by that call.

export interface LeaveOffer {
  message: string;
  /** Repeats the refused request (as the Owner, after the preview ended); null when the control never sent one. */
  repeat: (() => Promise<unknown>) | null;
}

let current: LeaveOffer | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export const currentOffer = (): LeaveOffer | null => current;
export const subscribeOffer = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export function offerLeavePreview(offer: LeaveOffer): void {
  current = offer;
  changed();
}
export function dismissLeaveOffer(): void {
  if (current === null) return;
  current = null;
  changed();
}

/** Ends the preview, repeats the refused request (when there was one), and returns the page to the Owner's own view. Rejects with the failure's message. */
export async function leaveAndRepeat(offer: LeaveOffer, reload: () => void = () => window.location.reload()): Promise<void> {
  const res = await fetch("/api/view-as", { method: "DELETE", credentials: "same-origin", headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`The preview did not end (${res.status}).`);
  if (offer.repeat) await offer.repeat();
  dismissLeaveOffer();
  reload();
}
