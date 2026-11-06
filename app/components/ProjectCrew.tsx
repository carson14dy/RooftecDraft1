import { PHOTO_STAGES, type PhotoStage } from "@rooftec/domain";
import { useCallback, useEffect, useState } from "react";

import { api, ApiError } from "../lib/api";

interface CrewList {
  assigned: Array<{ userId: string; name: string; assignedAt: string }>;
  available: Array<{ userId: string; name: string }>;
}
interface PhotoRow {
  id: string;
  stage: PhotoStage;
  state: "pending" | "synced";
  sizeBytes: number;
  bytesReceived: number;
  originalStored: boolean | null;
  capturedAt: string;
  capturedBy: string;
  durableAt: string | null;
}

const when = (iso: string) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * One Project's crew and photos, for Owner/Admin (T8): who is assigned (Crew see only assigned jobs), and every
 * photo by stage with its upload and backup state. Originals open in a new tab.
 */
export function ProjectCrew({ projectId }: { projectId: string }) {
  const [crew, setCrew] = useState<CrewList | null>(null);
  const [photos, setPhotos] = useState<PhotoRow[]>([]);
  const [pick, setPick] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<CrewList>("GET", `/api/projects/${projectId}/crew`).then(setCrew).catch(() => setCrew(null));
    api<PhotoRow[]>("GET", `/api/projects/${projectId}/photos`).then(setPhotos).catch(() => setPhotos([]));
  }, [projectId]);
  useEffect(load, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      setPick("");
      load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That did not save.");
    }
  };

  const stages = Object.keys(PHOTO_STAGES) as PhotoStage[];
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div>
        <b>Crew</b>
        {crew?.assigned.length ? (
          <ul className="stack" style={{ gap: 4, marginTop: 4 }}>
            {crew.assigned.map((c) => (
              <li key={c.userId} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span>{c.name}</span>
                <button className="btn text" type="button" onClick={() => run(() => api("DELETE", `/api/projects/${projectId}/crew/${encodeURIComponent(c.userId)}`))}>
                  End assignment
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No crew assigned.</p>
        )}
        {crew?.available.length ? (
          <div className="row2" style={{ marginTop: 8 }}>
            <select className="input" aria-label="Crew member to assign" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Crew member</option>
              {crew.available.map((c) => (
                <option key={c.userId} value={c.userId}>
                  {c.name}
                </option>
              ))}
            </select>
            <button className="btn" type="button" disabled={!pick} onClick={() => run(() => api("POST", `/api/projects/${projectId}/crew`, { userId: pick }))}>
              Assign
            </button>
          </div>
        ) : null}
      </div>
      <div>
        <b>Photos</b>
        <p className="muted">
          {stages.map((s) => `${PHOTO_STAGES[s]}: ${photos.filter((p) => p.stage === s && p.state === "synced").length}`).join(" · ")}
        </p>
        {photos.length ? (
          <ul className="stack" style={{ gap: 4, marginTop: 4 }}>
            {photos.map((p) => (
              <li key={p.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span className="hint">
                  {PHOTO_STAGES[p.stage]} · {when(p.capturedAt)} · {p.capturedBy} ·{" "}
                  {p.state === "pending" ? `uploading (${Math.floor((p.bytesReceived / p.sizeBytes) * 100)}%)` : p.durableAt ? "backed up" : "synced, waiting for backup"}
                  {p.state === "synced" && p.originalStored === false ? " · original missing on the server; the phone resends it" : null}
                </span>
                {p.state === "synced" && p.originalStored ? (
                  <a className="btn text" href={`/api/photos/${p.id}/original`} target="_blank" rel="noreferrer">
                    Open original
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </div>
  );
}
