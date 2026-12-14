import { PHOTO_STAGES, type PhotoStage } from "@rooftec/domain";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";

import { api, ApiError } from "../lib/api";
import { Icon } from "./Icon";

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

const when = (iso: string) =>
  new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/**
 * One Project's crew and photos, for Owner/Admin (T8): who is assigned (Crew see only assigned jobs), and every
 * photo by stage with its upload and backup state. Originals open in a new tab.
 */
export function ProjectCrew({ projectId }: { projectId: string }) {
  const [crew, setCrew] = useState<CrewList | null>(null);
  const [photos, setPhotos] = useState<PhotoRow[]>([]);
  const [pick, setPick] = useState("");
  const [error, setError] = useState<string | null>(null);
  // "Open crew view" is for Owner/Admin only (decision 14): the role comes from the existing GET /api/me.
  const [isOwner, setIsOwner] = useState(false);
  useEffect(() => {
    let live = true;
    api<{ role: string }>("GET", "/api/me")
      .then((me) => live && setIsOwner(me.role === "owner_admin"))
      .catch(() => live && setIsOwner(false));
    return () => {
      live = false;
    };
  }, []);

  const load = useCallback(() => {
    api<CrewList>("GET", `/api/projects/${projectId}/crew`)
      .then(setCrew)
      .catch(() => setCrew(null));
    api<PhotoRow[]>("GET", `/api/projects/${projectId}/photos`)
      .then(setPhotos)
      .catch(() => setPhotos([]));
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
    <section className="project-crew" aria-label="Crew and photos">
      <div className="pc-head">
        <span className="icon-tile sm">
          <Icon name="user" size={22} />
        </span>
        <h3>Crew and photos</h3>
        {/* Carson, 2026-12-14: the Owner is not sent to the old crew phone. The link stays in the code (other roles may use it again). */}
        {false && isOwner ? (
          <Link className="text-link pc-open" to="/crew">
            Open crew view <span aria-hidden="true">→</span>
          </Link>
        ) : null}
      </div>
      <div className="pc-block">
        <h4>Crew</h4>
        {crew?.assigned.length ? (
          <ul className="pc-list">
            {crew.assigned.map((c) => (
              <li key={c.userId}>
                <span>{c.name}</span>
                <button
                  className="btn text"
                  type="button"
                  onClick={() => run(() => api("DELETE", `/api/projects/${projectId}/crew/${encodeURIComponent(c.userId)}`))}
                >
                  End assignment
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No crew assigned.</p>
        )}
        {crew?.available.length ? (
          <div className="pc-assign">
            <select className="input" aria-label="Crew member to assign" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Crew member</option>
              {crew.available.map((c) => (
                <option key={c.userId} value={c.userId}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              className="btn"
              type="button"
              disabled={!pick}
              onClick={() =>
                run(() =>
                  api("POST", `/api/projects/${projectId}/crew`, {
                    userId: pick,
                  }),
                )
              }
            >
              Assign
            </button>
          </div>
        ) : null}
      </div>
      <div className="pc-block">
        <h4>Photos</h4>
        <p className="muted">{stages.map((s) => `${PHOTO_STAGES[s]}: ${photos.filter((p) => p.stage === s && p.state === "synced").length}`).join(" · ")}</p>
        {photos.length ? (
          <ul className="pc-list">
            {photos.map((p) => (
              <li key={p.id}>
                <span className="hint">
                  {PHOTO_STAGES[p.stage]} · {when(p.capturedAt)} · {p.capturedBy} ·{" "}
                  {p.state === "pending"
                    ? `uploading (${Math.floor((p.bytesReceived / p.sizeBytes) * 100)}%)`
                    : p.durableAt
                      ? "backed up"
                      : "synced, waiting for backup"}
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
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
