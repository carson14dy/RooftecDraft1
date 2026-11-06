import { type FormEvent, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { api, ApiError } from "../lib/api";

export function meta() {
  return [{ title: "Sign in · Rooftec" }];
}

/** Invite-only sign-in (G11): there is no sign-up here; an Owner/Admin invites every member. */
export default function SignIn() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api("POST", "/api/auth/sign-in/email", { email: f.get("email"), password: f.get("password") });
      const next = params.get("next");
      if (next && next.startsWith("/") && !next.startsWith("//")) {
        navigate(next, { replace: true });
      } else {
        // Crew land on today's jobs; everyone else on the map.
        const me = await api<{ role: string }>("GET", "/api/me").catch(() => null);
        navigate(me?.role === "crew" ? "/crew" : "/map", { replace: true });
      }
    } catch (err) {
      setError(err instanceof ApiError && err.status < 500 ? "That email and password do not match a member." : "Sign-in is unavailable. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="auth">
      <form className="panel form" onSubmit={submit} aria-label="Sign in">
        <img className="brand-mark" src="/brand/rooftec-lockup-light.svg" alt="Rooftec" width={139} height={40} />
        <h1>Sign in</h1>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" className="input" type="email" autoComplete="username" required />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input id="password" name="password" className="input" type="password" autoComplete="current-password" required />
        </div>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <button className="btn primary" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="hint muted">New member? Use the link from your invite to set a password.</p>
      </form>
    </main>
  );
}
