import { type FormEvent, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { api, ApiError } from "../lib/api";

export function meta() {
  return [{ title: "Set your password · Rooftec" }];
}

/** The invite's one-time link (T4): the member sets their own password; nobody else ever sees it. */
export default function SetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const a = String(f.get("password") ?? "");
    if (a !== String(f.get("again") ?? "")) {
      setError("The two passwords differ.");
      return;
    }
    try {
      await api("POST", "/api/auth/reset-password", { token, newPassword: a });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? "This link is used up or expired. Ask your Owner/Admin for a new invite." : "Could not save the password.");
    }
  };
  return (
    <main className="auth">
      <form className="panel form" onSubmit={submit} aria-label="Set your password">
        <img className="brand-mark" src="/brand/rooftec-lockup-light.svg" alt="Rooftec" width={139} height={40} />
        <h1>Set your password</h1>
        {done ? (
          <>
            <p className="ok-note" role="status">Password saved.</p>
            <Link className="btn primary" to="/sign-in">Sign in</Link>
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor="password">New password</label>
              <input id="password" name="password" className="input" type="password" autoComplete="new-password" minLength={8} required />
            </div>
            <div className="field">
              <label htmlFor="again">The same password again</label>
              <input id="again" name="again" className="input" type="password" autoComplete="new-password" minLength={8} required />
            </div>
            {error ? <p className="error" role="alert">{error}</p> : null}
            <button className="btn primary" type="submit" disabled={!token}>Save password</button>
          </>
        )}
      </form>
    </main>
  );
}
