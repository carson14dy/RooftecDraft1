import { type FormEvent, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { Icon } from "../components/Icon";
import { api, ApiError } from "../lib/api";

export function meta() {
  return [{ title: "Set your password · Rooftec" }];
}

const EXPIRED = "This link is used up or expired. Ask your Owner/Admin for a new invite.";

function Rule({ met, children }: { met: boolean; children: string }) {
  return (
    <li className={met ? "met" : "unmet"}>
      <span className="rule-glyph" aria-hidden="true">{met ? <Icon name="check" size={16} /> : null}</span>
      <span>{children}</span>
      <span className="rule-state">{met ? "Met" : "Not met"}</span>
    </li>
  );
}

const MISMATCH = "The two passwords differ.";

/** The invite's one-time link (T4): the member sets their own password; nobody else ever sees it. */
export default function SetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [first, setFirst] = useState("");
  const [again, setAgain] = useState("");
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const a = String(f.get("password") ?? "");
    if (a !== String(f.get("again") ?? "")) {
      setError(MISMATCH);
      return;
    }
    setError(null);
    try {
      await api("POST", "/api/auth/reset-password", { token, newPassword: a });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError) setExpired(true);
      else setError("Could not save the password.");
    }
  };
  // Uncontrolled inputs keep what was typed before the page woke up; read it once on mount.
  useEffect(() => {
    setFirst((document.getElementById("password") as HTMLInputElement | null)?.value ?? "");
    setAgain((document.getElementById("again") as HTMLInputElement | null)?.value ?? "");
  }, []);
  const lengthMet = first.length >= 8;
  const matchMet = first.length > 0 && first === again;
  return (
    <main className="auth auth-set">
      <header className="auth-bar">
        <img className="auth-logo" src="/brand/rooftec-logo.png" alt="Rooftec" width={96} height={39} />
      </header>
      <form className="panel auth-card" onSubmit={submit} aria-label="Set your password">
        <span className="icon-tile"><Icon name="lock" /></span>
        <h1>Set your password</h1>
        {done ? (
          <>
            <p className="ok-note" role="status">Password saved.</p>
            <Link className="btn primary" to="/sign-in">Sign in</Link>
          </>
        ) : expired ? (
          <>
            <p className="error" role="alert">{EXPIRED}</p>
            <Link className="btn" to="/sign-in">Back to sign in</Link>
          </>
        ) : (
          <>
            {token ? null : <p className="hint muted">Open the link from your invite to set a password.</p>}
            <div className="field">
              <label htmlFor="password">New password</label>
              <input id="password" name="password" className="input" type="password" autoComplete="new-password" minLength={8} required onInput={(e) => setFirst(e.currentTarget.value)} />
            </div>
            <div className="field">
              <label htmlFor="again">The same password again</label>
              <input id="again" name="again" className="input" type="password" autoComplete="new-password" minLength={8} required aria-invalid={error === MISMATCH ? true : undefined} aria-describedby={error === MISMATCH ? "again-error" : undefined} onInput={(e) => setAgain(e.currentTarget.value)} />
            </div>
            <ul className="checklist" aria-live="polite" aria-label="Password checks">
              <Rule met={lengthMet}>At least 8 characters</Rule>
              <Rule met={matchMet}>Passwords match</Rule>
            </ul>
            {error ? <p id={error === MISMATCH ? "again-error" : undefined} className="error" role="alert">{error}</p> : null}
            <div className="auth-actions">
              <button className="btn primary" type="submit" disabled={!token}>Save password</button>
              <Link className="btn text" to="/sign-in">Back to sign in</Link>
            </div>
          </>
        )}
      </form>
    </main>
  );
}
