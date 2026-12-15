import { useCallback, useEffect, useState } from "react";

import { api, ApiError } from "../../lib/api";
import { t, tp } from "./words";

// Settings, Areas: "Import storms" for one area (A60e, docs/briefs/a60e-missoula-follow-ups.md item 4). The Owner/Admin presses it; the server
// imports the last 30 days of NOAA storm reports and radar for the area's data region. Nothing here runs on a timer or schedule: while a run is
// running the status is read again every 2.5 s, and that read starts nothing. Unknown is not zero: a source that did not answer is counted as
// "unavailable", never as "no storms".

export interface StormRun {
  id: string;
  state: "running" | "done" | "failed";
  from: string;
  to: string;
  reportsStored: number;
  meshDays: number;
  sourceDaysUnavailable: number;
  failure: string | null;
}

/** The words under the button for the last run of an area's region, one part per sentence (each part is looked up on its own); `typed` is text the server wrote. */
export function runParts(run: StormRun | null): Array<{ text: string; typed?: boolean }> {
  if (!run) return [{ text: t("No storm import yet.") }];
  if (run.state === "running") return [{ text: tp("Importing storms for {1} to {2}…", run.from, run.to) }];
  if (run.state === "failed") return [{ text: t("Last storm import failed.") }, ...(run.failure ? [{ text: run.failure, typed: true }] : [])];
  return [
    { text: tp("Last storm import: {1} to {2}. {3} reports and {4} radar days stored.", run.from, run.to, run.reportsStored, run.meshDays) },
    ...(run.sourceDaysUnavailable > 0 ? [{ text: tp("{1} source days unavailable.", run.sourceDaysUnavailable) }] : []),
  ];
}

/** The same words as one English line. */
export function runWords(run: StormRun | null): string {
  return runParts(run).map((p) => p.text).join(" ").trim();
}

const message = (e: unknown) => (e instanceof ApiError ? e.message : t("Could not reach the server. Try again."));

export function StormImport({ areaId, areaName, online }: { areaId: string; areaName: string; online: boolean }) {
  const [run, setRun] = useState<StormRun | null | undefined>(undefined);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  const read = useCallback(async () => {
    try {
      setRun((await api<{ run: StormRun | null }>("GET", `/api/areas/${areaId}/storm-import`)).run);
    } catch {
      // keep what is drawn; the next read tries again
    }
  }, [areaId]);
  useEffect(() => {
    void read();
  }, [read]);
  const running = run?.state === "running";
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => void read().then(() => setTick((n) => n + 1)), 2500);
    return () => clearTimeout(t);
  }, [running, tick, read]);

  const press = () => {
    setErr("");
    api("POST", `/api/areas/${areaId}/storm-import`, {}).then(read, (e) => {
      setErr(message(e));
      void read();
    });
  };
  return (
    <div data-testid="storm-import" data-area={areaName}>
      <div className="kit-row">
        <button type="button" className="kit-act sv-f" aria-label={tp("Import storms for {1}", areaName)} disabled={!online || running} onClick={press}>{t("Import storms")}</button>
      </div>
      {err ? <p className="pg-warn" role="alert" data-testid="storm-import-error">{err}</p> : null}
      {run === undefined ? null : <p className="kit-p kit-muted" data-testid="storm-import-state">
          {runParts(run).map((p, i) => (p.typed ? <span key={i} data-sh-nw>{p.text}</span> : <span key={i}>{p.text}</span>)).flatMap((x, i) => (i ? [" ", x] : [x]))}
        </p>}
    </div>
  );
}
