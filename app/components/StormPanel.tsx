import { useEffect, useRef, useState } from "react";

import { api } from "../lib/api";
import { createLatest } from "../lib/latest";
import { useCurrentArea } from "../shell/current-area";
import { type RadarGrid, type ReportPoint, RADAR_FILL, STORM_COLOURS } from "../map/layers";

/**
 * The storm panel (MX2 over MX3's data): visible tiles for the storm kinds and the period, a list of storm days, and,
 * for the chosen day, its reports and radar estimate on the map. A storm day runs 12:00 to 12:00 UTC (6 or 7 a.m. in
 * Sioux Falls), as SPC's report files and MRMS's daily grids do, and is named by the day it starts.
 * Reports and radar estimates are kept apart and labelled; a source that did not answer reads "unavailable", never
 * "no storms"; nothing here says a roof was damaged.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Storm day Jul 9, 2025". */
export function stormDayWords(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return `Storm day ${MONTHS[(m ?? 1) - 1]} ${d}, ${y}`;
}

interface StormDay {
  day: string;
  hail: number;
  wind: number;
  tornado: number;
  largestHail: number | null;
  radarValidAt: string | null;
  radarMaxMm: number | null;
}
interface Source {
  source: string;
  checkedAt: string;
  ok: boolean;
  reason: string | null;
  holdsFrom: string | null;
  holdsTo: string | null;
}

const KINDS = [
  { id: "hail", words: "Hail" },
  { id: "wind", words: "Wind" },
  { id: "tornado", words: "Tornado" },
] as const;
const PERIODS = [
  { id: "30d", words: "Last 30 days", days: 30 },
  { id: "1y", words: "Last 12 months", days: 365 },
  { id: "5y", words: "Last 5 years", days: 5 * 365 },
] as const;
const SIZES = [
  { id: "any", words: "Any size", min: null },
  { id: "1", words: "1 in or more", min: 1 },
  { id: "1.75", words: "1.75 in or more", min: 1.75 },
] as const;
const SOURCE_WORDS: Record<string, string> = { spc_daily: "SPC daily reports", spc_database: "SPC final reports", mrms_mesh_max_1440: "MRMS radar hail" };

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
function ago(iso: string) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} days ago`;
}

export function StormPanel(props: { onShow: (storm: { reports: ReportPoint[]; radar: RadarGrid | null }) => void; selectedReportId: string | null }) {
  const [kinds, setKinds] = useState<string[]>(["hail", "wind", "tornado"]);
  const [period, setPeriod] = useState<(typeof PERIODS)[number]["id"]>("5y");
  const [size, setSize] = useState<(typeof SIZES)[number]["id"]>("any");
  const [days, setDays] = useState<StormDay[] | null>(null);
  const [sources, setSources] = useState<Source[] | null>(null);
  const [failed, setFailed] = useState(false);
  const areaId = useCurrentArea().area?.id;
  const areaQ = areaId ? `&area=${encodeURIComponent(areaId)}` : "";
  const [day, setDay] = useState<StormDay | null>(null);
  const [reports, setReports] = useState<ReportPoint[]>([]);
  const [radarNote, setRadarNote] = useState<string | null>(null);
  const latest = useRef(createLatest());

  const range = () => {
    const to = new Date();
    const from = new Date(to.getTime() - PERIODS.find((p) => p.id === period)!.days * 86_400_000);
    return { from: isoDay(from), to: isoDay(to) };
  };

  useEffect(() => {
    const { from, to } = range();
    setDays(null);
    setFailed(false);
    Promise.all([api<{ days: StormDay[] }>("GET", `/api/storms/days?from=${from}&to=${to}${areaQ}`), api<{ sources: Source[] }>("GET", `/api/storms/sources${areaQ.replace("&", "?")}`)])
      .then(([d, s]) => {
        setDays(d.days);
        setSources(s.sources);
      })
      .catch(() => setFailed(true));
  }, [period, areaId]);

  // The chosen day's reports (by kind and least hail size) and its radar grid, shown on the map.
  useEffect(() => {
    if (!day) {
      props.onShow({ reports: [], radar: null });
      return;
    }
    const ticket = latest.current.next();
    const min = SIZES.find((s) => s.id === size)!.min;
    const q = `from=${day.day}&to=${day.day}${areaQ}&kinds=${kinds.join(",") || "none"}${min !== null ? `&minHail=${min}` : ""}`;
    setRadarNote(null);
    Promise.all([
      kinds.length ? api<{ reports: ReportPoint[] }>("GET", `/api/storms/reports?${q}`) : Promise.resolve({ reports: [] as ReportPoint[] }),
      day.radarValidAt ? api<RadarGrid>("GET", `/api/storms/radar?validAt=${encodeURIComponent(day.radarValidAt)}${areaQ}`).catch(() => null) : Promise.resolve(null),
    ]).then(([r, grid]) => {
      if (!latest.current.isCurrent(ticket)) return;
      setReports(r.reports);
      props.onShow({ reports: r.reports, radar: grid });
      setRadarNote(grid ? null : "No radar estimate is stored for this storm day.");
    });
  }, [day, kinds, size, areaId]);

  const toggleKind = (k: string) => setKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]));
  const selected = reports.find((r) => r.id === props.selectedReportId) ?? null;
  const shownDays = (days ?? []).filter((d) => (kinds.includes("hail") && d.hail) || (kinds.includes("wind") && d.wind) || (kinds.includes("tornado") && d.tornado) || d.radarMaxMm);

  return (
    <div className="storm-panel" data-testid="storm-panel">
      <fieldset className="tile-group">
        <legend>Storm kinds</legend>
        {KINDS.map((k) => (
          <button key={k.id} type="button" className="tile-choice" aria-pressed={kinds.includes(k.id)} onClick={() => toggleKind(k.id)}>
            <span className="swatch" style={{ background: STORM_COLOURS[k.id] }} aria-hidden="true" />
            {k.words}
          </button>
        ))}
      </fieldset>
      <fieldset className="tile-group">
        <legend>Period</legend>
        {PERIODS.map((p) => (
          <button key={p.id} type="button" className="tile-choice" aria-pressed={period === p.id} onClick={() => setPeriod(p.id)}>{p.words}</button>
        ))}
      </fieldset>
      <fieldset className="tile-group">
        <legend>Reported hail size</legend>
        {SIZES.map((s) => (
          <button key={s.id} type="button" className="tile-choice" aria-pressed={size === s.id} onClick={() => setSize(s.id)}>{s.words}</button>
        ))}
      </fieldset>

      <h3 className="storm-days-head">Storm days{days ? ` (${shownDays.length})` : ""}</h3>
      {failed ? (
        <p className="error" role="status">Storm data is unavailable right now. That is not the same as no storms.</p>
      ) : days === null ? (
        <p className="loading" role="status">Loading storm days…</p>
      ) : shownDays.length === 0 ? (
        <p className="muted">
          {sources && sources.length === 0 ? "No storm data has been imported yet." : "No stored storm in this period for these kinds. Stored data covers only what has been imported; see the sources below."}
        </p>
      ) : (
        <ul className="storm-days" aria-label="Storm days">
          {shownDays.map((d) => (
            <li key={d.day}>
              <button type="button" className="storm-day" aria-pressed={day?.day === d.day} onClick={() => setDay(day?.day === d.day ? null : d)}>
                <b>{stormDayWords(d.day)}</b>
                <span>
                  {[d.hail ? `${d.hail} hail${d.largestHail ? ` (largest ${d.largestHail.toFixed(2)} in reported)` : ""}` : "", d.wind ? `${d.wind} wind` : "", d.tornado ? `${d.tornado} tornado` : ""].filter(Boolean).join(" · ") || "No reports"}
                  {d.radarMaxMm ? " · radar estimate above zero" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {day ? (
        <div className="storm-chosen" role="status">
          <b>{stormDayWords(day.day)}:</b> {reports.length} {reports.length === 1 ? "report" : "reports"} shown{radarNote ? `. ${radarNote}` : "; radar estimates above zero shaded, any size, even a trace, until the hail bins are set (WX-1)."} Building counts step aside while a storm day is shown; zoom in for single buildings.
        </div>
      ) : null}
      {selected ? (
        <div className="storm-report" data-testid="storm-report">
          <b>{selected.kind === "hail" ? (selected.magnitude === null ? "Hail, size not reported" : `Hail ${selected.magnitude.toFixed(2)} in reported`) : selected.kind === "wind" ? (selected.magnitude === null ? "Wind, speed not reported" : `Wind ${selected.magnitude} mph reported`) : `Tornado ${selected.fScale ?? "(not rated)"} reported`}</b>
          <span>{selected.place ?? "Place not given"} · {new Date(selected.occurredAt).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} Central{selected.preliminary ? " · preliminary" : ""}</span>
        </div>
      ) : null}

      <ul className="storm-legend" aria-label="Legend">
        {KINDS.map((k) => (
          <li key={k.id}><span className="swatch round" style={{ background: STORM_COLOURS[k.id] }} aria-hidden="true" />{k.words} report (a spotter or the NWS)</li>
        ))}
        <li><span className="swatch" style={{ background: RADAR_FILL, opacity: 0.5 }} aria-hidden="true" />Radar estimate above zero (NOAA MRMS): any size, even a trace, until the hail bins are set (WX-1). Not a hail report</li>
        <li><span className="swatch" style={{ background: "#8A8172", opacity: 0.5 }} aria-hidden="true" />Outside radar coverage: no estimate, not "no hail"</li>
      </ul>
      {sources ? (
        <ul className="storm-sources" aria-label="Storm sources">
          {sources.map((s) => (
            <li key={s.source}>
              {SOURCE_WORDS[s.source] ?? s.source}: {s.ok ? `checked ${ago(s.checkedAt)}${s.holdsFrom && s.holdsTo ? `, holds ${s.holdsFrom} to ${s.holdsTo}` : ""}` : `unavailable at the last check (${s.reason ?? "no reason given"})`}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="credit">Source: NOAA/NWS Storm Prediction Center; NOAA MRMS. Not endorsed by NOAA. A storm near a building is a reason to look, not proof that any roof was damaged.</p>
    </div>
  );
}
