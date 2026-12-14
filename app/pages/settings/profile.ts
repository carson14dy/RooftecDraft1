// Your profile (Settings): a member changes their own name and password through Better Auth's own routes (server/api.ts mounts
// them at /api/auth). The name is the account's `auth_user.name`, which the app reads back (company_member_names(), GET /api/me), so
// `update-user` is the whole write. These are pure helpers: the request bodies and the checks that run before anything is sent.
// The server checks everything again; a refusal comes back as its own sentence.
import { t } from "./words";

/** Better Auth's configured rule (server/auth.ts leaves its defaults): 8 to 128 characters. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const NAME_MAX = 100;

export const UPDATE_USER = "/api/auth/update-user";
export const CHANGE_PASSWORD = "/api/auth/change-password";

export type Checked<B> = { ok: true; body: B } | { ok: false; message: string };

/** The body of the name change: trimmed, one to 100 characters. */
export function nameRequest(raw: string): Checked<{ name: string }> {
  const name = raw.trim();
  if (!name) return { ok: false, message: t("Type the name to show.") };
  if (name.length > NAME_MAX) return { ok: false, message: t("The name is at most 100 characters.") };
  return { ok: true, body: { name } };
}

/**
 * The body of the password change. The current password is required; the new one is typed twice and must match; `revokeOtherSessions`
 * ends every other sign-in of this person, so a session stolen on another device stops working.
 */
export function passwordRequest(current: string, next: string, again: string): Checked<{ currentPassword: string; newPassword: string; revokeOtherSessions: true }> {
  if (!current) return { ok: false, message: t("Type your current password.") };
  if (next.length < PASSWORD_MIN) return { ok: false, message: t("The new password needs at least 8 characters.") };
  if (next.length > PASSWORD_MAX) return { ok: false, message: t("The new password is at most 128 characters.") };
  if (next !== again) return { ok: false, message: t("The two new passwords do not match.") };
  return { ok: true, body: { currentPassword: current, newPassword: next, revokeOtherSessions: true } };
}
