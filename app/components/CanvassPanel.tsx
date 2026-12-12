import { useEffect, useRef, useState } from "react";

import { api, ApiError, newKey } from "../lib/api";
import { createLatest } from "../lib/latest";
import { CANVASS_COLOURS } from "../map/layers";
import { Icon } from "./Icon";

/**
 * The Canvass tab (MX4): pick buildings by the map's view, a territory or a storm day's reports; filter by status; open
 * one; and, for Owner/Admin, assign the selection, save the view as a territory, keep canvassers' peddler licences
 * (W6) and download the company's canvass CSV. A selection is a list to look at: it never creates leads.
 */

type Status = keyof typeof CANVASS_COLOURS;
const STATUS_WORDS: Record<Status, string> = {
  not_visited: "Not visited",
  no_answer: "No answer",
  not_interested: "Not interested",
  interested: "Interested",
  inspection_booked: "Inspection booked",
  do_not_knock: "Do not knock",
  come_back: "Come back",
};
const STATUSES = Object.keys(STATUS_WORDS) as Status[];

export interface MapViewBox {
  west: number;
  south: number;
  east: number;
  north: number;
  zoom: number;
}

interface Selection {
  label: string;
  buildings: Array<{ id: string; primaryUse: string | null; sqFeet: number | null; status: Status | null; statusWords: string; assignedTo: string | null; notes: number }>;
  shown: number;
  total: number;
  byStatus: Partial<Record<Status, number>>;
  limit: number;
  words: { selection: string; notALead: string };
  credit: string;
}
interface Territory { id: string; name: string; assignedTo: string | null; assignedName: string | null; buildings: number; revision: number }
interface Canvasser { id: string; name: string; role: string; licenceNumber: string | null; expiresOn: string | null }

type Source = { kind: "view" } | { kind: "territory"; id: string } | { kind: "storm"; day: string; km: number };

/** The view box the API accepts: at most 0.2° each way. */
const tooBig = (v: MapViewBox) => v.east - v.west > 0.2 || v.north - v.south > 0.2;

export function CanvassPanel(props: { view: MapViewBox | null; canManage: boolean; onOpenBuilding: (id: string) => void; refreshKey: number; onChange: () => void }) {
  const [source, setSource] = useState<Source>({ kind: "view" });
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [sel, setSel] = useState<Selection | null>(null);
  const [selError, setSelError] = useState<string | null>(null);
  const [territories, setTerritories] = useState<Territory[]>([]);
  const [canvassers, setCanvassers] = useState<Canvasser[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stormDay, setStormDay] = useState("");
  const [assignee, setAssignee] = useState("");
  const [territoryName, setTerritoryName] = useState("");
  const latest = useRef(createLatest());

  const loadLists = () => {
    api<{ territories: Territory[] }>("GET", "/api/territories").then((r) => setTerritories(r.territories)).catch(() => setTerritories([]));
    if (props.canManage) api<{ canvassers: Canvasser[] }>("GET", "/api/canvass/licences").then((r) => setCanvassers(r.canvassers)).catch(() => setCanvassers([]));
  };
  useEffect(loadLists, [props.canManage]);

  // The selection follows its source, the status filter and every saved change.
  const v = props.view;
  const viewKey = v ? [v.west, v.south, v.east, v.north].map((n) => n.toFixed(4)).join(",") : "";
  useEffect(() => {
    let q: string;
    if (source.kind === "view") {
      if (!v || tooBig(v)) {
        setSel(null);
        setSelError(null);
        return;
      }
      q = `west=${v.west}&south=${v.south}&east=${v.east}&north=${v.north}`;
    } else if (source.kind === "territory") q = `territory=${source.id}`;
    else q = `stormDay=${source.day}&km=${source.km}&kinds=hail`;
    if (statuses.length) q += `&status=${statuses.join(",")}`;
    const ticket = latest.current.next();
    setSelError(null);
    api<Selection>("GET", `/api/canvass/selection?${q}`)
      .then((r) => latest.current.isCurrent(ticket) && setSel(r))
      .catch((e) => latest.current.isCurrent(ticket) && setSelError(e instanceof ApiError ? e.message : "The selection could not be loaded."));
  }, [source.kind === "view" ? viewKey : "", JSON.stringify(source), statuses.join(","), props.refreshKey]);

  const act = async (fn: () => Promise<string>) => {
    setError(null);
    setMessage(null);
    try {
      setMessage(await fn());
      props.onChange();
      loadLists();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That could not be saved. Try again.");
    }
  };

  const toggle = (s: Status) => setStatuses((xs) => (xs.includes(s) ? xs.filter((x) => x !== s) : [...xs, s]));
  const unlicensed = canvassers.filter((m) => !m.licenceNumber);

  return (
    <div className="canvass-panel" data-testid="canvass-panel">
      <fieldset className="tile-fieldset">
        <legend>Select buildings</legend>
        <div className="tile-group">
          <button type="button" className="tile-choice" aria-pressed={source.kind === "view"} onClick={() => setSource({ kind: "view" })}>This map view</button>
          <button type="button" className="tile-choice" aria-pressed={source.kind === "storm"} onClick={() => stormDay && setSource({ kind: "storm", day: stormDay, km: 1 })} aria-disabled={!stormDay}>
            Near a storm day's hail reports
          </button>
        </div>
        <div className="row-inline">
          <label htmlFor="canvass-storm-day">Storm day</label>
          <input id="canvass-storm-day" className="input" type="date" value={stormDay} onChange={(e) => {
            setStormDay(e.target.value);
            if (e.target.value) setSource({ kind: "storm", day: e.target.value, km: source.kind === "storm" ? source.km : 1 });
          }} />
        </div>
        {source.kind === "storm" ? (
          <div className="tile-group" role="group" aria-label="Distance from the reports">
            {[0.5, 1, 3].map((km) => (
              <button key={km} type="button" className="tile-choice" aria-pressed={source.km === km} onClick={() => setSource({ ...source, km })}>Within {km} km</button>
            ))}
          </div>
        ) : null}
        {territories.length ? (
          <div className="field">
            <label htmlFor="canvass-territory">Territory</label>
            <select id="canvass-territory" className="input" value={source.kind === "territory" ? source.id : ""} onChange={(e) => setSource(e.target.value ? { kind: "territory", id: e.target.value } : { kind: "view" })}>
              <option value="">None</option>
              {territories.map((t) => (
                <option key={t.id} value={t.id}>{t.name} ({t.buildings} buildings{t.assignedName ? `, ${t.assignedName}` : ""})</option>
              ))}
            </select>
          </div>
        ) : null}
      </fieldset>

      <fieldset className="tile-fieldset">
        <legend>Status</legend>
        <div className="tile-group">
          {STATUSES.map((s) => (
            <button key={s} type="button" className="tile-choice" aria-pressed={statuses.includes(s)} onClick={() => toggle(s)}>
              <span className="swatch round" style={{ background: CANVASS_COLOURS[s] }} aria-hidden="true" />
              {STATUS_WORDS[s]}{sel ? ` ${sel.byStatus[s] ?? 0}` : ""}
            </button>
          ))}
        </div>
      </fieldset>

      {source.kind === "view" && (!v || tooBig(v)) ? (
        <p className="muted" role="status">Zoom in to select the buildings in view: the view can be at most 0.2° each way (about 16 km across here).</p>
      ) : selError ? (
        <p className="error" role="alert">{selError}</p>
      ) : !sel ? (
        <p className="loading" role="status">Selecting…</p>
      ) : (
        <>
          <p className="canvass-count" role="status">
            <b>{sel.label}:</b> {sel.total.toLocaleString("en-US")} residential {sel.total === 1 ? "building" : "buildings"}{statuses.length ? " with those statuses" : ""}
            {sel.total > sel.shown ? `, the first ${sel.shown} listed` : ""}.
          </p>
          <ul className="canvass-list" aria-label="Selected buildings">
            {sel.buildings.slice(0, 100).map((b) => (
              <li key={b.id}>
                <button type="button" className="canvass-row" onClick={() => props.onOpenBuilding(b.id)}>
                  <span className="swatch round" style={{ background: CANVASS_COLOURS[b.status ?? "not_visited"] }} aria-hidden="true" />
                  <span>
                    <b>{b.statusWords}</b>
                    <span className="muted"> · {b.primaryUse ?? "Residential"}{b.sqFeet ? ` · ${b.sqFeet.toLocaleString("en-US")} sq ft footprint` : ""}{b.notes ? ` · ${b.notes} ${b.notes === 1 ? "note" : "notes"}` : ""}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {sel.shown > 100 ? <p className="muted small">The list shows 100; assigning covers all {sel.shown} selected.</p> : null}
          <p className="muted small">{sel.words.selection} {sel.words.notALead}</p>
        </>
      )}

      {props.canManage ? (
        <div className="canvass-manage">
          <h3>Owner/Admin</h3>
          {sel && sel.shown ? (
            <div className="row-inline">
              <label htmlFor="canvass-assignee">Assign the {sel.shown} selected to</label>
              <select id="canvass-assignee" className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                <option value="">Nobody (clear)</option>
                {canvassers.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
              <button className="btn" type="button" onClick={() => void act(async () => {
                const r = await api<{ assigned: number }>("POST", "/api/canvass/assign", { idempotencyKey: newKey(), buildingIds: sel.buildings.map((b) => b.id), assignedTo: assignee || null });
                return `${r.assigned} ${r.assigned === 1 ? "building" : "buildings"} ${assignee ? "assigned" : "cleared"}.`;
              })}>Assign</button>
            </div>
          ) : null}
          {v && !tooBig(v) ? (
            <form className="row-inline" onSubmit={(e) => {
              e.preventDefault();
              if (!territoryName.trim()) return;
              void act(async () => {
                await api("POST", "/api/territories", { name: territoryName, west: v.west, south: v.south, east: v.east, north: v.north, assignedTo: assignee || null });
                setTerritoryName("");
                return "Territory saved from this view.";
              });
            }}>
              <label htmlFor="canvass-territory-name">Save this view as a territory</label>
              <input id="canvass-territory-name" className="input" maxLength={80} value={territoryName} onChange={(e) => setTerritoryName(e.target.value)} placeholder="Name" />
              <button className="btn" type="submit" disabled={!territoryName.trim()}>Save territory</button>
            </form>
          ) : null}
          {source.kind === "territory" ? (
            <button className="btn text" type="button" onClick={() => {
              const t = territories.find((x) => x.id === source.id);
              if (!t || !window.confirm(`Retire ${t.name}? It stays in the records but leaves the list.`)) return;
              void act(async () => {
                await api("PATCH", `/api/territories/${t.id}`, { revision: t.revision, retired: true });
                setSource({ kind: "view" });
                return `${t.name} retired.`;
              });
            }}>Retire this territory</button>
          ) : null}
          <details className="canvass-licences">
            <summary>Peddler licences (W6){unlicensed.length ? `: ${unlicensed.length} without one` : ""}</summary>
            <p className="muted small">Anyone who knocks needs a City peddler licence on file first. Without one, a door-knock outcome is refused.</p>
            <ul className="canvass-list">
              {canvassers.map((m) => (
                <li key={m.id}>
                  <LicenceRow m={m} onSave={(number, expiresOn) => act(async () => {
                    await api("POST", "/api/canvass/licences", { membershipId: m.id, licenceNumber: number, expiresOn });
                    return number ? `Licence saved for ${m.name}.` : `Licence withdrawn for ${m.name}.`;
                  })} />
                </li>
              ))}
            </ul>
          </details>
          <p><a className="btn" href="/api/canvass/export.csv" download="rooftec-canvass.csv"><Icon name="export" size={18} />Download the canvass CSV</a></p>
          <p className="muted small">Your company's statuses, assignments and note counts, with each building's position and the index's credit. No address or contact is in it.</p>
        </div>
      ) : null}
      {message ? <p className="ok-note" role="status">{message}</p> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
      <ul className="storm-legend" aria-label="Canvass legend">
        {STATUSES.map((s) => (
          <li key={s}><span className="swatch round" style={{ background: CANVASS_COLOURS[s] }} aria-hidden="true" />{STATUS_WORDS[s]}{s === "do_not_knock" ? " (permanent)" : ""}</li>
        ))}
      </ul>
    </div>
  );
}

function LicenceRow({ m, onSave }: { m: Canvasser; onSave: (number: string | null, expiresOn: string | null) => Promise<void> }) {
  const [number, setNumber] = useState(m.licenceNumber ?? "");
  const [expires, setExpires] = useState(m.expiresOn ?? "");
  return (
    <form className="row-inline" onSubmit={(e) => {
      e.preventDefault();
      void onSave(number.trim() || null, number.trim() && expires ? expires : null);
    }}>
      <b>{m.name}</b>
      <label className="visually-hidden" htmlFor={`lic-${m.id}`}>Licence number for {m.name}</label>
      <input id={`lic-${m.id}`} className="input" value={number} maxLength={40} placeholder="Licence number" onChange={(e) => setNumber(e.target.value)} />
      <label className="visually-hidden" htmlFor={`lic-exp-${m.id}`}>Licence end date for {m.name}</label>
      <input id={`lic-exp-${m.id}`} className="input" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
      <button className="btn" type="submit">{number.trim() ? "Save" : "Withdraw"}</button>
    </form>
  );
}
