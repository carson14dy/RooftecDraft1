// Two-factor sign-in, for the Owner or an Admin (G11, migration 131): turn it on with an authenticator app, keep the backup codes, turn it
// off, or make new backup codes. Better Auth does the work (/api/auth/two-factor/*); no QR code, no new dependency: the setup key and
// the otpauth link are enough for an authenticator app. Anyone else is sent to /.
import { useEffect, useState } from "react";
import { Navigate } from "react-router";

import { call, setupKey, TF } from "../../paper/two-factor-live";
import { useViewer } from "../../lib/viewer";

type Submit = { preventDefault(): void };
type Stage = "loading" | "off" | "setup" | "on";

export function TwoFactorPage() {
  const viewer = useViewer();
  const [stage, setStage] = useState<Stage>("loading");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [uri, setUri] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const allowed = viewer.role === "owner_admin" && !viewer.previewing;

  useEffect(() => {
    if (!allowed) return;
    void call("GET", "/api/auth/get-session").then((r) => setStage(r.body?.user?.twoFactorEnabled === true ? "on" : "off"));
  }, [allowed]);
  if (!allowed) return <Navigate to="/" replace />;

  const run = async (e: Submit, work: () => Promise<void>) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem("");
    setNote("");
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };
  const refuse = (status: number, body: any) =>
    setProblem(body?.code === "INVALID_PASSWORD" ? TF.wrongPassword : status === 429 ? (body?.code === "ACCOUNT_TEMPORARILY_LOCKED" ? TF.limited : TF.slow) : body?.code === "INVALID_CODE" ? TF.wrong : TF.unavailable);

  const turnOn = (e: Submit) =>
    run(e, async () => {
      const r = await call("POST", "/api/auth/two-factor/enable", { password });
      if (r.status !== 200 || !r.body?.totpURI) return refuse(r.status, r.body);
      setPassword("");
      setUri(r.body.totpURI);
      setCodes(r.body.backupCodes ?? []);
      setStage("setup");
    });
  const finish = (e: Submit) =>
    run(e, async () => {
      const r = await call("POST", "/api/auth/two-factor/verify-totp", { code: code.replace(/\s+/g, "") });
      if (r.status !== 200) return refuse(r.status, r.body);
      setCode("");
      setStage("on");
      setNote(TF.doneOn);
    });
  const turnOff = (e: Submit) =>
    run(e, async () => {
      const r = await call("POST", "/api/auth/two-factor/disable", { password });
      if (r.status !== 200) return refuse(r.status, r.body);
      setPassword("");
      setCodes([]);
      setStage("off");
      setNote(TF.doneOff);
    });
  const newCodes = (e: Submit) =>
    run(e, async () => {
      const r = await call("POST", "/api/auth/two-factor/generate-backup-codes", { password });
      if (r.status !== 200 || !Array.isArray(r.body?.backupCodes)) return refuse(r.status, r.body);
      setPassword("");
      setCodes(r.body.backupCodes);
    });

  const passwordField = (
    <label style={{ display: "grid", gap: 4, maxWidth: 320 }}>
      <span>{TF.password}</span>
      <input className="sv-fld" type="password" name="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
    </label>
  );
  const backupList = codes.length ? (
    <section aria-labelledby="tf-codes">
      <h2 id="tf-codes" style={{ fontSize: 16 }}>{TF.codesTitle}</h2>
      <p>{TF.codesHelp}</p>
      <ul style={{ columns: 2, maxWidth: 320, fontFamily: "monospace", paddingLeft: 18 }}>{codes.map((c) => <li key={c}>{c}</li>)}</ul>
    </section>
  ) : null;

  return (
    <div style={{ maxWidth: 560, padding: "24px 16px", display: "grid", gap: 16 }}>
      <h1 style={{ fontSize: 22, margin: 0 }}>{TF.setupTitle}</h1>
      <p style={{ margin: 0 }}>{TF.setupLead}</p>
      {note ? <p role="status" style={{ margin: 0 }}>{note}</p> : null}
      {problem ? <p role="alert" style={{ margin: 0, color: "var(--alert-ink)" }}>{problem}</p> : null}
      {stage === "off" ? (
        <form onSubmit={turnOn} style={{ display: "grid", gap: 12 }}>
          <p style={{ margin: 0 }}>{TF.off}</p>
          {passwordField}
          <button type="submit" className="sv-btn sv-pri" style={{ justifySelf: "start" }} disabled={busy || !password}>{busy ? TF.working : TF.turnOn}</button>
        </form>
      ) : null}
      {stage === "setup" ? (
        <>
          <section aria-labelledby="tf-key">
            <h2 id="tf-key" style={{ fontSize: 16 }}>{TF.keyTitle}</h2>
            <p>{TF.keyHelp}</p>
            <p style={{ fontFamily: "monospace", fontSize: 16, letterSpacing: 1 }}>{setupKey(uri)}</p>
            <p><a href={uri}>{TF.openLink}</a></p>
          </section>
          {backupList}
          <form onSubmit={finish} style={{ display: "grid", gap: 12 }}>
            <h2 style={{ fontSize: 16, margin: 0 }}>{TF.finishTitle}</h2>
            <p style={{ margin: 0 }}>{TF.finishHelp}</p>
            <label style={{ display: "grid", gap: 4, maxWidth: 200 }}>
              <span>{TF.codeLabel}</span>
              <input className="sv-fld" name="code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
            <button type="submit" className="sv-btn sv-pri" style={{ justifySelf: "start" }} disabled={busy || !code.trim()}>{busy ? TF.working : TF.finish}</button>
          </form>
        </>
      ) : null}
      {stage === "on" ? (
        <>
          <p style={{ margin: 0 }}>{TF.on}</p>
          {backupList}
          <form style={{ display: "grid", gap: 12 }}>
            {passwordField}
            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" className="sv-btn" onClick={newCodes} disabled={busy || !password}>{TF.newCodes}</button>
              <button type="submit" className="sv-btn" onClick={turnOff} disabled={busy || !password}>{TF.turnOff}</button>
            </div>
          </form>
          <p style={{ margin: 0 }}>{TF.lost}</p>
        </>
      ) : null}
    </div>
  );
}
