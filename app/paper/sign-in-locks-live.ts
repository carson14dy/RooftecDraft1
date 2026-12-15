// The Owner's sign-in locks page (owner 9): the plain words, and what the server's answers become. Live only.
// GET /api/account/sign-in-locks and POST /api/account/sign-in-locks/clear (server/sign-in-lock.ts); Owner/Admin only.

export const LK = {
  settingsLink: "Sign-in locks",
  title: "Sign-in locks",
  lead: "Too many wrong passwords pause sign-in for a few minutes. Here is what is paused now.",
  loading: "Loading…",
  ownFree: "Your own email is not locked.",
  ownLocked: (until: string) => `Your own email is locked until ${until}.`,
  others: (n: number) => (n === 1 ? "1 other email is locked now." : `${n} other emails are locked now.`),
  addresses: (n: number) => (n === 1 ? "1 address is locked now." : `${n} addresses are locked now.`),
  clear: "Clear sign-in locks",
  clearing: "Clearing…",
  cleared: (emails: number, addresses: number) => (emails + addresses === 0 ? "Nothing was locked." : `Cleared ${emails === 1 ? "1 email" : `${emails} emails`} and ${addresses === 1 ? "1 address" : `${addresses} addresses`}.`),
  signedOut: "You are signed out. Sign in again.",
  denied: "Only the Owner or an Admin can see or clear sign-in locks.",
  unavailable: "The sign-in locks could not be read or cleared right now. Try again in a minute.",
} as const;

export type LocksView = { ownLocked: boolean; ownLockedUntil: string | null; otherEmailsLocked: number; addressesLocked: number };
export type LocksFailure = "signedOut" | "denied" | "unavailable";

/** What the person is told when the server refused: by status. */
export function locksFailure(status: number): LocksFailure {
  if (status === 401) return "signedOut";
  if (status === 403) return "denied";
  return "unavailable";
}

/** The server's read, or null when it is not the shape of one. */
export function locksView(body: any): LocksView | null {
  if (typeof body?.ownLocked !== "boolean" || typeof body.otherEmailsLocked !== "number" || typeof body.addressesLocked !== "number") return null;
  return { ownLocked: body.ownLocked, ownLockedUntil: typeof body.ownLockedUntil === "string" ? body.ownLockedUntil : null, otherEmailsLocked: body.otherEmailsLocked, addressesLocked: body.addressesLocked };
}
