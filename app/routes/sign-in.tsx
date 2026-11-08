import { type FormEvent, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { Icon, type IconName } from "../components/Icon";
import { api, ApiError } from "../lib/api";

export function meta() {
  return [{ title: "Sign in · Rooftec" }];
}

// What the app does today (approved decision 12): no feature that is not built is named here.
const BENEFITS: { icon: IconName; text: string }[] = [
  { icon: "folder", text: "Measurements, quote and agreement kept together" },
  { icon: "image", text: "Photos wait on the phone until there is signal" },
  { icon: "calendar", text: "Paperwork clocks and holds, kept in view" },
];

/** Invite-only sign-in (G11): there is no sign-up here; an Owner/Admin invites every member. */
export default function SignIn() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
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
        // Crew land on today's jobs, an Estimator on Maps (the project list is for owners), the Owner/Admin on the Pipeline.
        const me = await api<{ role: string }>("GET", "/api/me").catch(() => null);
        navigate(me?.role === "crew" ? "/crew" : me?.role === "estimator" ? "/map" : "/pipeline", { replace: true });
      }
    } catch (err) {
      setError(err instanceof ApiError && err.status < 500 ? "That email and password do not match a member." : "Sign-in is unavailable. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="auth auth-signin">
      <div className="auth-grid">
        <div className="auth-brand">
          <img className="auth-logo" src="/brand/rooftec-logo.png" alt="Rooftec" width={192} height={78} />
          <div className="auth-head">
            <p className="display">Your workday, organized.</p>
            <p className="lede">Projects, plans and paperwork in one place.</p>
          </div>
          <ul className="benefits">
            {BENEFITS.map((b) => (
              <li key={b.text}>
                <span className="icon-tile"><Icon name={b.icon} /></span>
                <span>{b.text}</span>
              </li>
            ))}
          </ul>
        </div>
        <form className="panel auth-card" onSubmit={submit} aria-label="Sign in">
          <h1>Sign in</h1>
          <p className="muted">Use the email and password for your workspace.</p>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" className="input" type="email" autoComplete="username" required />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <div className="with-toggle">
              <input id="password" name="password" className="input" type={shown ? "text" : "password"} autoComplete="current-password" required />
              <button type="button" className="show-toggle" aria-pressed={shown} aria-controls="password" onClick={() => setShown((s) => !s)}>
                {shown ? "Hide" : "Show"}
              </button>
            </div>
          </div>
          {error ? <p className="error" role="alert">{error}</p> : null}
          <button className="btn primary" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          <p className="owner-reset muted">Forgot your password? Ask your workspace owner for a new set-password link.</p>
          <div className="invite-only">
            <span className="icon-tile"><Icon name="lock" /></span>
            <div>
              <strong>Invite-only access.</strong>
              <p className="hint muted">New member? Use the link from your invite to set a password.</p>
            </div>
          </div>
        </form>
      </div>
    </main>
  );
}
