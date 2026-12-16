// The sample job, for the Owner or an Admin (Sample 2): whether it is there, Add and Remove. The server does the work (server/sample-job.ts)
// and answers each step in words; this page shows them. Anyone else is sent to /.
import { useCallback, useEffect, useState } from "react";
import { Link, Navigate } from "react-router";

import { useViewer } from "../../lib/viewer";
import { alreadyNote, lotHeading, resumeNote, sampleFailure, sampleLots, sampleView, SJ, stepLine, type SampleLot, type SampleStep, type SampleView } from "../../paper/sample-job-live";
import { call } from "../../paper/two-factor-live";

export function SampleJobPage() {
  const viewer = useViewer();
  const allowed = viewer.role === "owner_admin" && !viewer.previewing;
  const [view, setView] = useState<SampleView | null>(null);
  const [busy, setBusy] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState("");
  const [steps, setSteps] = useState<SampleStep[]>([]);
  const [lots, setLots] = useState<SampleLot[]>([]);
  const [problem, setProblem] = useState("");

  const read = useCallback(async (): Promise<boolean> => {
    const r = await call("GET", "/api/sample-job").catch(() => ({ status: 0, body: null }));
    const v = r.status === 200 ? sampleView(r.body) : null;
    if (v) setView(v);
    else setProblem(sampleFailure(r.status, r.body?.error, r.body?.message));
    return v !== null;
  }, []);

  useEffect(() => {
    if (allowed) void read();
  }, [allowed, read]);
  if (!allowed) return <Navigate to="/" replace />;

  const add = async () => {
    if (busy) return;
    setBusy("add");
    setProblem("");
    setNote("");
    setSteps([]);
    setLots([]);
    try {
      const r = await call("POST", "/api/sample-job").catch(() => ({ status: 0, body: null }));
      if (r.status !== 200 && r.status !== 201) {
        setProblem(sampleFailure(r.status, r.body?.error, r.body?.message));
        return;
      }
      setNote(r.body?.status === "added" ? SJ.added : alreadyNote(r.body));
      setSteps(Array.isArray(r.body?.steps) ? r.body.steps : []);
      setLots(sampleLots(r.body));
      await read();
    } finally {
      setBusy("");
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy("remove");
    setProblem("");
    setNote("");
    setSteps([]);
    setConfirming(false);
    try {
      const r = await call("DELETE", "/api/sample-job").catch(() => ({ status: 0, body: null }));
      if (r.status !== 200) {
        setProblem(sampleFailure(r.status, r.body?.error, r.body?.message));
        return;
      }
      setNote(`${SJ.removed} ${SJ.tilesNote}`);
      setLots([]);
      await read();
    } finally {
      setBusy("");
    }
  };

  return (
    <div style={{ maxWidth: 560, padding: "24px 16px", display: "grid", gap: 16 }}>
      <h1 style={{ fontSize: 22, margin: 0 }}>{SJ.title}</h1>
      <p style={{ margin: 0 }}>{SJ.lead}</p>
      {note ? <p role="status" data-testid="sample-note" style={{ margin: 0 }}>{note}</p> : null}
      {problem ? <p role="alert" data-testid="sample-problem" style={{ margin: 0, color: "var(--alert-ink)" }}>{problem}</p> : null}
      {view ? (
        <p data-testid="sample-status" style={{ margin: 0 }}>
          {view.present && view.projectId ? (
            <>
              {SJ.present} <Link data-testid="sample-job-link" to={`/projects/${view.projectId}`}>{view.jobNumber ?? "Open it"}</Link>
            </>
          ) : (
            SJ.absent
          )}
        </p>
      ) : problem ? null : <p style={{ margin: 0 }}>{SJ.loading}</p>}
      {lots.length > 0 ? (
        <div>
          <h2 style={{ fontSize: 16, margin: "0 0 4px" }}>{SJ.lotsTitle}</h2>
          {resumeNote(lots) ? <p data-testid="sample-resume" style={{ margin: "0 0 4px" }}>{resumeNote(lots)}</p> : null}
          <ul data-testid="sample-lots" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 8 }}>
            {lots.map((l) => (
              <li key={l.lot} data-testid={`sample-lot-${l.lot}`}>
                {lotHeading(l)}
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {l.steps.map((s) => (
                    <li key={s.step}>{stepLine(s)}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      ) : steps.length > 0 ? (
        <div>
          <h2 style={{ fontSize: 16, margin: "0 0 4px" }}>{SJ.stepsTitle}</h2>
          <ul data-testid="sample-steps" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
            {steps.map((s) => (
              <li key={s.step}>{stepLine(s)}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="sv-btn sv-pri" onClick={add} disabled={!!busy}>{busy === "add" ? SJ.adding : SJ.add}</button>
        {view?.present ? (
          confirming ? (
            <>
              <span data-testid="sample-confirm">{SJ.confirm}</span>
              <button type="button" className="sv-btn" onClick={remove} disabled={!!busy}>{busy === "remove" ? SJ.removing : SJ.confirmYes}</button>
              <button type="button" className="sv-btn" onClick={() => setConfirming(false)}>{SJ.confirmNo}</button>
            </>
          ) : (
            <button type="button" className="sv-btn" onClick={() => setConfirming(true)} disabled={!!busy}>{SJ.remove}</button>
          )
        ) : null}
      </div>
    </div>
  );
}
