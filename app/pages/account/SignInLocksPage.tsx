// Sign-in locks, for the Owner or an Admin (owner 9): who is paused now, and one button that clears every lock. The server counts and
// clears (server/sign-in-lock.ts); it names no email and no address. Anyone else is sent to /.
import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router";

import { useViewer } from "../../lib/viewer";
import { LK, locksFailure, locksView, type LocksView } from "../../paper/sign-in-locks-live";
import { call } from "../../paper/two-factor-live";

export function SignInLocksPage() {
  const viewer = useViewer();
  const allowed = viewer.role === "owner_admin" && !viewer.previewing;
  const [view, setView] = useState<LocksView | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");

  const read = useCallback(async (): Promise<boolean> => {
    const r = await call("GET", "/api/account/sign-in-locks").catch(() => ({ status: 0, body: null }));
    const v = r.status === 200 ? locksView(r.body) : null;
    if (v) setView(v);
    else setProblem(LK[locksFailure(r.status)]);
    return v !== null;
  }, []);

  useEffect(() => {
    if (allowed) void read();
  }, [allowed, read]);
  if (!allowed) return <Navigate to="/" replace />;

  const clear = async () => {
    if (busy) return;
    setBusy(true);
    setProblem("");
    setNote("");
    try {
      const r = await call("POST", "/api/account/sign-in-locks/clear").catch(() => ({ status: 0, body: null }));
      if (r.status !== 200) {
        setProblem(LK[locksFailure(r.status)]);
        return;
      }
      const said = LK.cleared(Number(r.body?.lockedEmails) || 0, Number(r.body?.lockedAddresses) || 0);
      // The locks are cleared even if the fresh read fails, so the note shows either way.
      setNote(said);
      await read();
    } finally {
      setBusy(false);
    }
  };

  const until = view?.ownLockedUntil ? new Date(view.ownLockedUntil).toLocaleString() : "";
  return (
    <div style={{ maxWidth: 560, padding: "24px 16px", display: "grid", gap: 16 }}>
      <h1 style={{ fontSize: 22, margin: 0 }}>{LK.title}</h1>
      <p style={{ margin: 0 }}>{LK.lead}</p>
      {note ? <p role="status" data-testid="locks-note" style={{ margin: 0 }}>{note}</p> : null}
      {problem ? <p role="alert" style={{ margin: 0, color: "var(--alert-ink)" }}>{problem}</p> : null}
      {view ? (
        <ul data-testid="locks-counts" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
          <li data-testid="locks-own">{view.ownLocked ? LK.ownLocked(until) : LK.ownFree}</li>
          <li data-testid="locks-others">{LK.others(view.otherEmailsLocked)}</li>
          <li data-testid="locks-addresses">{LK.addresses(view.addressesLocked)}</li>
        </ul>
      ) : problem ? null : <p style={{ margin: 0 }}>{LK.loading}</p>}
      <button type="button" className="sv-btn sv-pri" style={{ justifySelf: "start" }} onClick={clear} disabled={busy}>{busy ? LK.clearing : LK.clear}</button>
    </div>
  );
}
