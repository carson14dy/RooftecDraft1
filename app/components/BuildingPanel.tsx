import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { api } from "../lib/api";
import { createLatest } from "../lib/latest";
import { currentAreaId } from "../shell/current-area";
import { CanvassSection } from "./CanvassSection";
import { Icon } from "./Icon";
import { stormDayWords } from "./StormPanel";

/**
 * The building drawer (MX2): what the shared index says about one building, the caller's own properties at it, and its
 * storm history nearby. A dot is not a lead and not a damage report; the index holds no address. Owner/Admin may start
 * a lead from here, which goes through the one create-or-open path, so the same building never becomes two properties.
 */

interface BuildingDetail {
  id: string;
  occupancy: string | null;
  primaryUse: string | null;
  residential: boolean;
  sqFeet: number | null;
  validation: string | null;
  imageDate: string | null;
  lat: number;
  lng: number;
  release: string;
  goneAt: string | null;
  words: { use: string; classCheck: string; size: string; notALead: string; noAddress: string; incomplete: string; footprint: string };
  myProperties: Array<{ id: string; addressLine: string | null; match: string; matchWords: string; openProjects: number }>;
  credit: string;
}

interface History {
  from: string;
  reports: { withinKm: number; rows: Array<{ id: string; kind: "hail" | "wind" | "tornado"; magnitude: number | null; fScale: string | null; stormDay: string; metres: number; place: string | null; preliminary: boolean }> };
  radar: { words: string; binned: boolean; note: string | null; storedDays: number; estimates: Array<{ stormDay: string; mm: number }>; noCoverage: string[]; noEstimateDays: number; archiveStart: string; gap: string };
  sources: Array<{ source: string; ok: boolean; reason: string | null }>;
  credit: string;
}

const km = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);
const reportWords = (r: History["reports"]["rows"][number]) =>
  r.kind === "hail"
    ? r.magnitude === null ? "Hail, size not reported" : `Hail ${r.magnitude.toFixed(2)} in reported`
    : r.kind === "wind"
      ? r.magnitude === null ? "Wind, speed not reported" : `Wind ${r.magnitude} mph reported`
      : r.fScale ? `Tornado ${r.fScale} reported` : "Tornado reported";

export function BuildingPanel(props: {
  id: string;
  canCreate: boolean;
  onNewLead: (b: { id: string; lat: number; lng: number; label: string }) => void;
  /** Where the building is, once loaded, so the map can bring it into view. */
  onLocated?: (at: { lat: number; lng: number }) => void;
  /** A canvass status, note or assignment was saved (MX4): the map's dots refresh. */
  onCanvassChange?: () => void;
}) {
  const [b, setB] = useState<BuildingDetail | null>(null);
  const [history, setHistory] = useState<History | null | "unavailable">(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(createLatest());

  useEffect(() => {
    const ticket = latest.current.next();
    setB(null);
    setHistory(null);
    setError(null);
    api<BuildingDetail>("GET", `/api/buildings/${props.id}`)
      .then((d) => {
        if (!latest.current.isCurrent(ticket)) return;
        setB(d);
        props.onLocated?.({ lat: d.lat, lng: d.lng });
        return api<History>("GET", `/api/storms/history?lat=${d.lat}&lng=${d.lng}&km=3${currentAreaId() ? `&area=${encodeURIComponent(currentAreaId()!)}` : ""}`)
          .then((h) => latest.current.isCurrent(ticket) && setHistory(h))
          .catch(() => latest.current.isCurrent(ticket) && setHistory("unavailable"));
      })
      .catch(() => latest.current.isCurrent(ticket) && setError("This building could not be loaded."));
  }, [props.id]);

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!b) return <p className="loading" role="status">Loading the building…</p>;

  const mine = b.myProperties;
  return (
    <div className="sum-panel building-panel" data-testid="building-panel">
      <div className="sum-head">
        <span className="icon-tile"><Icon name="house" /></span>
        <div className="sum-title">
          <h2>Building from the public index</h2>
          <p className="muted">{b.words.use}</p>
        </div>
        {mine[0] ? (
          <Link className="btn" to={`/properties/${mine[0].id}`}>Open your property</Link>
        ) : props.canCreate ? (
          <button className="btn primary" type="button" onClick={() => props.onNewLead({ id: b.id, lat: b.lat, lng: b.lng, label: b.words.use })}>
            <Icon name="plus" size={20} />New lead at this building
          </button>
        ) : (
          <p className="muted btn-note">Only an Owner/Admin starts a lead.</p>
        )}
      </div>
      <dl className="sum-facts">
        <div><dt>Address</dt><dd>Not in the index</dd></div>
        <div><dt>Footprint</dt><dd>{b.words.size.replace(/^Footprint /, "").replace(/^./, (c) => c.toUpperCase())}</dd></div>
        <div><dt>Imagery date</dt><dd>{b.imageDate ?? "Not given"}</dd></div>
        <div><dt>Class</dt><dd>{b.words.classCheck}</dd></div>
      </dl>
      <div className="building-mine">
        <h3>Your properties here</h3>
        {mine.length ? (
          <ul className="sum-projects">
            {mine.map((p) => (
              <li key={p.id}>
                <span className="sum-project-text">
                  <b>{p.addressLine ?? "Pin-only property"}</b>
                  <span>{p.matchWords} · {p.openProjects} open</span>
                </span>
                <Link className="text-link" to={`/properties/${p.id}`}>Open property <span aria-hidden="true">→</span></Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">None of your properties is at this building.</p>
        )}
      </div>
      <CanvassSection buildingId={b.id} onChange={props.onCanvassChange} />
      <div className="building-storms">
        <h3>Storms near here</h3>
        {history === null ? (
          <p className="loading" role="status">Checking storm history…</p>
        ) : history === "unavailable" ? (
          <p className="muted">Storm history is unavailable right now. That is not the same as no storms.</p>
        ) : (
          <StormHistory h={history} />
        )}
      </div>
      <ul className="building-words">
        <li><Icon name="info" size={16} />{b.words.notALead}</li>
        <li><Icon name="info" size={16} />{b.words.noAddress}</li>
        <li><Icon name="info" size={16} />{b.words.footprint}</li>
        <li><Icon name="info" size={16} />{b.words.incomplete}</li>
      </ul>
      <p className="credit">{b.credit} Release: {b.release}.</p>
    </div>
  );
}

function StormHistory({ h }: { h: History }) {
  const failed = h.sources.filter((s) => !s.ok);
  const reports = h.reports.rows.slice(0, 6);
  return (
    <div className="history-cols">
      <div>
        <h4>Reported within {h.reports.withinKm} km</h4>
        {reports.length ? (
          <ul className="history-list">
            {reports.map((r) => (
              <li key={r.id}>
                <b>{reportWords(r)}</b>
                <span>{stormDayWords(r.stormDay)} · {km(r.metres)} away{r.preliminary ? " · preliminary" : ""}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No report in the stored data. Reports cover only what spotters and the NWS logged.</p>
        )}
      </div>
      <div>
        <h4>Radar estimates at this spot</h4>
        {h.radar.storedDays === 0 ? (
          <p className="muted">No radar estimates stored yet.</p>
        ) : h.radar.estimates.length ? (
          <>
            {h.radar.note ? <p className="muted small" data-testid="radar-note">{h.radar.note}</p> : null}
            <ul className="history-list">
              {h.radar.estimates.slice(0, 6).map((d) => (
                <li key={d.stormDay}>
                  <b>{stormDayWords(d.stormDay)}</b>
                  <span>{h.radar.words}</span>
                </li>
              ))}
            </ul>
            {h.radar.estimates.length > 6 ? <p className="muted small">{h.radar.estimates.length} storm days in all since {h.from}.</p> : null}
          </>
        ) : (
          <p className="muted">No radar estimate above zero on the {h.radar.storedDays} stored storm days.</p>
        )}
        {h.radar.noCoverage.length ? <p className="muted">Outside radar coverage on {h.radar.noCoverage.length} stored days.</p> : null}
        <p className="muted small">{h.radar.gap}</p>
      </div>
      {failed.length ? <p className="muted">Unavailable at the last check: {failed.map((s) => s.source).join(", ")}.</p> : null}
      <p className="credit">{h.credit} A storm near a building is a reason to look, not proof that any roof was damaged.</p>
    </div>
  );
}
