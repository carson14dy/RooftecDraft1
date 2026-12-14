// The second sign-in step (G11, migration 131): the live calls to Better Auth's two-factor routes and the plain sentences for what
// they answer. Used by /sign-in/code (app/paper/TwoFactorCodePage.tsx) and /account/two-factor (app/pages/account/TwoFactorPage.tsx).
// Live only: the sample build never draws these pages. Paths and answers are Better Auth 1.7.18's (plugins/two-factor): a wrong code
// is 401 INVALID_CODE or INVALID_BACKUP_CODE, a missing or spent challenge 401 INVALID_TWO_FACTOR_COOKIE, five wrong tries spend the
// challenge (400 TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE) and ten in a row lock the account for 15 minutes (429 ACCOUNT_TEMPORARILY_LOCKED).
import { landingFor, safeNext } from "./landing";

export type Call = { status: number; body: any };

export async function call(method: string, path: string, body?: unknown): Promise<Call> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: res.status, body: data };
}

/** The plain English of the second step. */
export const TF = {
  codeTitle: "Enter your code",
  codeHelp: "Open your authenticator app and type the 6-digit code for Rooftec.",
  backupHelp: "Type one of your backup codes. Each works once.",
  codeLabel: "Code",
  backupLabel: "Backup code",
  verify: "Verify",
  verifying: "Verifying…",
  useBackup: "Use a backup code",
  useApp: "Use the authenticator app",
  trust: "Trust this device for 30 days",
  back: "Back to sign in",
  need: "Enter the code.",
  wrong: "That code is not right. Check the code and try again.",
  wrongBackup: "That backup code is not right, or it was already used.",
  slow: "Too many tries. Wait a few seconds and try again.",
  limited: "Too many tries. Wait a few minutes, then sign in again.",
  expired: "This sign-in step has timed out. Go back to sign in and start again.",
  unavailable: "The code could not be checked right now. Try again in a minute.",
  setupTitle: "Two-factor sign-in",
  setupLead: "A code from an authenticator app is asked for after your password. It is off until you finish the steps below.",
  off: "Two-factor sign-in is off.",
  on: "Two-factor sign-in is on.",
  password: "Your password",
  turnOn: "Turn on",
  turnOff: "Turn off",
  newCodes: "New backup codes",
  keyTitle: "Setup key",
  keyHelp: "In your authenticator app, add an account by setup key and type this key, or open the link on your phone.",
  openLink: "Open in an authenticator app",
  codesTitle: "Backup codes",
  codesHelp: "Save these codes; each works once. They are not shown again.",
  finishTitle: "Finish turning it on",
  finishHelp: "Type the 6-digit code your app now shows.",
  finish: "Finish",
  wrongPassword: "That password is not right.",
  working: "Working…",
  doneOn: "Two-factor sign-in is on. Keep the backup codes somewhere safe.",
  doneOff: "Two-factor sign-in is off.",
  lost: "A lost phone is recovered on the server: node server/cli.js two-factor-off --email you@example.org",
  settingsLink: "Two-factor sign-in",
} as const;

/** What the person is told after a code was refused, by what Better Auth answered. */
export type CodeFailure = "wrong" | "slow" | "limited" | "expired" | "ended" | "unavailable";

export function codeFailure(status: number, body: any): CodeFailure {
  const code = body?.code;
  if (code === "OWNER_ONLY" || ((status === 401 || status === 403) && body?.reason === "owner_only")) return "ended";
  if (code === "ACCOUNT_TEMPORARILY_LOCKED") return "limited";
  if (status === 429) return "slow";
  if (code === "INVALID_TWO_FACTOR_COOKIE" || code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE") return "expired";
  if (status >= 500) return "unavailable";
  return "wrong";
}

export type CodeResult = { kind: "ok"; go: string } | { kind: "fail"; why: CodeFailure };

/** The second step of sign-in: the 6-digit code, or a backup code. On success the session exists, and /api/me lands the person as sign-in does. */
export async function submitCode(code: string, opts: { backup: boolean; trust: boolean; next: string | null }): Promise<CodeResult> {
  const clean = opts.backup ? code.trim() : code.replace(/\s+/g, "");
  const r = await call("POST", opts.backup ? "/api/auth/two-factor/verify-backup-code" : "/api/auth/two-factor/verify-totp", { code: clean, trustDevice: opts.trust });
  if (r.status < 200 || r.status >= 300) return { kind: "fail", why: codeFailure(r.status, r.body) };
  const me = await call("GET", "/api/me");
  if (me.status === 401 && (me.body?.reason === "access_ended" || me.body?.reason === "owner_only")) return { kind: "fail", why: "ended" };
  if (me.status === 401) return { kind: "fail", why: "expired" };
  if (me.status < 200 || me.status >= 300) return { kind: "fail", why: "unavailable" };
  return { kind: "ok", go: safeNext(opts.next) ?? landingFor(me.body?.role) };
}

/** The setup key from an otpauth link, in groups of four to read aloud or type. Empty when the link holds none. */
export function setupKey(totpURI: string): string {
  try {
    const key = new URL(totpURI).searchParams.get("secret") ?? "";
    return key.replace(/(.{4})/g, "$1 ").trim();
  } catch {
    return "";
  }
}

/** The address of the code page, keeping the page `next` named. */
export function codePageAddress(next: string | null): string {
  const n = safeNext(next);
  return n ? `/sign-in/code?next=${encodeURIComponent(n)}` : "/sign-in/code";
}
