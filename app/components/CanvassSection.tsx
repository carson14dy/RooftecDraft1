import { useEffect, useRef, useState } from "react";

import { api, ApiError, newKey } from "../lib/api";
import { createLatest } from "../lib/latest";
import { Icon } from "./Icon";

/**
 * The building drawer's canvass part (MX4): the company's status for the building, a note, its history, who it is
 * assigned to, and directions in the phone's own maps app. A status is the company's note, never a lead or a damage
 * report. Do not knock is permanent and needs a reason, Sign posted or Asked not to return (W20); a door-knock outcome
 * needs the canvasser's peddler licence on file (W6). The results and what each does come from the server (W19).
 */

type Status = "not_visited" | "no_answer" | "not_interested" | "interested" | "inspection_booked" | "do_not_knock" | "come_back";
type DnkReason = "sign_posted" | "asked_not_to_return";

interface Canvass {
  status: Status | null;
  statusWords: string;
  statusAt: string | null;
  dnkReasonWords: string | null;
  assignedTo: string | null;
  assignedName: string | null;
  history: Array<{ id: string; kind: "status" | "note" | "assign"; statusWords: string | null; dnkReasonWords: string | null; note: string | null; assignedName: string | null; assignedTo: string | null; by: string; at: string }>;
  directions: { apple: string; google: string };
  me: { licence: { onFile: boolean; number: string | null; expiresOn: string | null }; canManage: boolean };
  canvassers: Array<{ id: string; name: string; role: string }>;
  statuses: Array<{ id: Status; words: string; needsLicence: boolean; locksBuilding: boolean }>;
  dnkReasons: Array<{ id: DnkReason; words: string }>;
  words: { notALead: string; doNotKnock: string; licence: string; noContacts: string };
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

export function CanvassSection(props: { buildingId: string; onChange?: () => void }) {
  const [c, setC] = useState<Canvass | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [askReason, setAskReason] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const latest = useRef(createLatest());

  useEffect(() => {
    const ticket = latest.current.next();
    setC(null);
    setError(null);
    setSaved(null);
    setAskReason(false);
    api<Canvass>("GET", `/api/canvass/buildings/${props.buildingId}`)
      .then((d) => latest.current.isCurrent(ticket) && setC(d))
      .catch(() => latest.current.isCurrent(ticket) && setError("Canvassing could not be loaded."));
  }, [props.buildingId]);

  const record = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const r = await api<{ canvass: Omit<Canvass, "me" | "canvassers" | "statuses" | "dnkReasons" | "words"> }>("POST", `/api/canvass/buildings/${props.buildingId}/events`, { idempotencyKey: newKey(), ...body });
      setC((prev) => (prev ? { ...prev, ...r.canvass } : prev));
      setSaved(done);
      setAskReason(false);
      props.onChange?.();
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That could not be saved. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (error && !c) return <p className="error" role="alert">{error}</p>;
  if (!c) return <p className="loading" role="status">Loading canvassing…</p>;

  const locked = c.statuses.some((s) => s.id === c.status && s.locksBuilding);
  const needsLicence = !c.me.licence.onFile;
  return (
    <section className="canvass" aria-labelledby="canvass-head" data-testid="canvass-section">
      <h3 id="canvass-head">Canvassing</h3>
      <p className="canvass-now">
        <span className={`status-chip s-${c.status ?? "not_visited"}`}>{c.statusWords}</span>
        {c.dnkReasonWords ? <span className="muted"> · {c.dnkReasonWords}</span> : null}
        {c.statusAt ? <span className="muted"> since {when(c.statusAt)}</span> : null}
        {c.assignedName ? <span className="muted"> · assigned to {c.assignedName}</span> : null}
      </p>
      {locked ? (
        <p className="note-line"><Icon name="info" size={16} />{c.words.doNotKnock}</p>
      ) : (
        <div className="tile-group" role="group" aria-label="Set the canvass status">
          {c.statuses.map((s) => {
            const off = s.needsLicence && needsLicence;
            return (
              <button
                key={s.id}
                type="button"
                className="tile-choice"
                aria-pressed={c.status === s.id || (c.status === null && s.id === "not_visited")}
                aria-disabled={off || busy}
                title={off ? c.words.licence : undefined}
                onClick={() => {
                  if (off || busy) return;
                  if (s.locksBuilding) {
                    // Do not knock asks why first (W20), then confirms that it is permanent.
                    setAskReason(true);
                    return;
                  }
                  void record({ kind: "status", status: s.id }, `Status: ${s.words}`);
                }}
              >
                <span className={`swatch round s-${s.id}`} aria-hidden="true" />
                {s.words}
              </button>
            );
          })}
        </div>
      )}
      {askReason && !locked ? (
        <div className="tile-group" role="group" aria-label="Why is this a Do not knock?" data-testid="dnk-reasons">
          <p className="muted small">Why is this a Do not knock?</p>
          {c.dnkReasons.map((r) => (
            <button
              key={r.id}
              type="button"
              className="tile-choice"
              aria-disabled={busy}
              onClick={() => {
                if (busy) return;
                if (!window.confirm("Do not knock is permanent for this building. Record it?")) return;
                void record({ kind: "status", status: "do_not_knock", dnk_reason: r.id }, `Status: Do not knock (${r.words})`);
              }}
            >
              {r.words}
            </button>
          ))}
          <button type="button" className="btn" onClick={() => setAskReason(false)}>Cancel</button>
        </div>
      ) : null}
      {needsLicence && !locked ? <p className="muted small">{c.words.licence} Not visited and Do not knock need no licence.</p> : null}
      <form
        className="canvass-note"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!note.trim()) return;
          if (await record({ kind: "note", note }, "Note saved")) setNote("");
        }}
      >
        <div className="field">
          <label htmlFor={`note-${props.buildingId}`}>Note</label>
          <textarea id={`note-${props.buildingId}`} className="input" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          <span className="hint">{c.words.noContacts}</span>
        </div>
        <button className="btn" type="submit" disabled={busy || !note.trim()}>Save note</button>
      </form>
      {c.me.canManage ? (
        <div className="field">
          <label htmlFor={`assign-${props.buildingId}`}>Assigned to</label>
          <select
            id={`assign-${props.buildingId}`}
            className="input"
            value={c.assignedTo ?? ""}
            disabled={busy}
            onChange={(e) => void record({ kind: "assign", assignedTo: e.target.value || null }, e.target.value ? "Assigned" : "Assignment cleared")}
          >
            <option value="">Nobody</option>
            {c.canvassers.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </div>
      ) : null}
      <p className="directions">
        Directions: <a className="text-link" href={c.directions.apple} target="_blank" rel="noreferrer">Apple Maps</a> ·{" "}
        <a className="text-link" href={c.directions.google} target="_blank" rel="noreferrer">Google Maps</a>
        <span className="muted small"> (opens the maps app with the building's position only)</span>
      </p>
      {saved ? <p className="ok-note" role="status">{saved}</p> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
      {c.history.length ? (
        <ol className="history-list" aria-label="Canvass history">
          {c.history.slice(0, 10).map((h) => (
            <li key={h.id}>
              <b>{h.kind === "status" ? (h.dnkReasonWords ? `${h.statusWords} · Reason given: ${h.dnkReasonWords}` : h.statusWords) : h.kind === "note" ? h.note : h.assignedTo ? `Assigned to ${h.assignedName ?? "a member"}` : "Assignment cleared"}</b>
              <span>{h.kind === "note" ? "Note · " : ""}{h.by} · {when(h.at)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">No canvassing recorded here yet.</p>
      )}
      <p className="muted small">{c.words.notALead}</p>
    </section>
  );
}
