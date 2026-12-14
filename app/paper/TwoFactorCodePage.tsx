// The second sign-in step (G11): one code field after a right password. Live only; plain markup on the shell's field and button classes.
import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";

import { SignInPage } from "./SignInPage";
import { submitCode, TF, type CodeFailure } from "./two-factor-live";

const MESSAGE: Record<Exclude<CodeFailure, "ended">, string> = { wrong: TF.wrong, slow: TF.slow, limited: TF.limited, expired: TF.expired, unavailable: TF.unavailable };

export function TwoFactorCodePage({ next }: { next: string | null }) {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState(false);
  const [trust, setTrust] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Exclude<CodeFailure, "ended"> | "need" | null>(null);
  const [ended, setEnded] = useState(false);
  // The password was right but this account may not hold a session (owner-only mode, or access ended): the sign-in page's own ended view.
  if (ended) return <SignInPage initial="ended" />;

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!code.trim()) {
      setProblem("need");
      input.current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    const r = await submitCode(code, { backup, trust, next });
    setBusy(false);
    if (r.kind === "ok") return void navigate(r.go, { replace: true });
    if (r.why === "ended") return setEnded(true);
    setProblem(r.why);
    input.current?.focus();
  };
  const message = problem === null ? "" : problem === "need" ? TF.need : problem === "wrong" && backup ? TF.wrongBackup : MESSAGE[problem];
  const gone = problem === "expired" || problem === "limited";

  return (
    <main style={{ maxWidth: 420, margin: "64px auto", padding: "0 16px" }}>
      <h1 id="pg-h1" tabIndex={-1} style={{ fontSize: 22, margin: "0 0 8px" }}>{TF.codeTitle}</h1>
      <p style={{ margin: "0 0 16px" }}>{backup ? TF.backupHelp : TF.codeHelp}</p>
      <form onSubmit={send} noValidate style={{ display: "grid", gap: 12 }}>
        <label style={{ display: "grid", gap: 4 }}>
          <span>{backup ? TF.backupLabel : TF.codeLabel}</span>
          <input
            ref={input}
            className="sv-fld"
            name="code"
            autoComplete="one-time-code"
            inputMode={backup ? "text" : "numeric"}
            autoFocus
            value={code}
            aria-invalid={problem !== null}
            aria-describedby={problem ? "tf-problem" : undefined}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        {message ? <p id="tf-problem" role="alert" style={{ margin: 0, color: "var(--alert-ink)" }}>{message}</p> : null}
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} />
          <span>{TF.trust}</span>
        </label>
        <button type="submit" className="sv-btn sv-pri" disabled={busy || gone}>{busy ? TF.verifying : TF.verify}</button>
        <button
          type="button"
          className="sv-btn"
          onClick={() => {
            setBackup(!backup);
            setCode("");
            setProblem(null);
            input.current?.focus();
          }}
        >
          {backup ? TF.useApp : TF.useBackup}
        </button>
      </form>
      <p style={{ marginTop: 16 }}>
        <Link to={next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in"}>{TF.back}</Link>
      </p>
    </main>
  );
}
