// The production client of the sign-in module (app/paper/signin.ts): the calls the page makes to the server. The sample
// build's fixture client is in app/sample/ and never ships. A wrong password and a non-member read the same (401); a
// revoked member is told only after a right password, by `GET /api/me` (401, reason "access_ended"). The server holds the
// limits (its 429 answers "limited"); nothing is counted here.
import { landingFor, safeNext } from "./landing";
import { codePageAddress } from "./two-factor-live";
import type { SetPasswordResult, SignInClient, SignInResult } from "./signin";

type Call = { status: number; body: any };

async function call(method: string, path: string, body?: unknown): Promise<Call> {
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

/** `next` is the page `?next=` named, if any. */
export function liveSignInClient(next: string | null): SignInClient {
  return {
    async signIn(email, password): Promise<SignInResult> {
      const r = await call("POST", "/api/auth/sign-in/email", { email, password });
      // The sign-in lock (owner 9) answers 429 with code SIGN_IN_LOCKED; Better Auth's own short rate limit is a 429 without it.
      if (r.status === 429) return r.body?.code === "SIGN_IN_LOCKED" ? { kind: "locked" } : { kind: "limited" };
      if (r.status >= 500) return { kind: "unavailable" };
      // Owner-only mode: the right password of someone who is not the Owner is refused with 403 OWNER_ONLY and holds no session.
      if (r.status === 403 && r.body?.code === "OWNER_ONLY") return { kind: "ended" };
      if (r.status < 200 || r.status >= 300) return { kind: "wrong" };
      // Two-factor is on for this account (opt-in): the password was right but no session exists yet. The code page finishes the sign-in.
      if (r.body?.twoFactorRedirect === true) return { kind: "ok", go: codePageAddress(next) };
      const me = await call("GET", "/api/me");
      if (me.status === 401 && (me.body?.reason === "access_ended" || me.body?.reason === "owner_only")) return { kind: "ended" };
      if (me.status === 401) return { kind: "wrong" };
      if (me.status < 200 || me.status >= 300) return { kind: "unavailable" };
      return { kind: "ok", go: safeNext(next) ?? landingFor(me.body?.role) };
    },
    async setPassword(token, password): Promise<SetPasswordResult> {
      // No token is a link that cannot work: the same view as a used one.
      if (!token) return { kind: "used-or-expired" };
      const r = await call("POST", "/api/auth/reset-password", { token, newPassword: password });
      if (r.status >= 500) return { kind: "unavailable" };
      if (r.status < 200 || r.status >= 300) return { kind: "used-or-expired" };
      return { kind: "ok", go: "/sign-in" };
    },
  };
}
