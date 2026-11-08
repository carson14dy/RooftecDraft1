import type { RoofSystem } from "@rooftec/domain";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { api } from "../lib/api";
import { createLatest } from "../lib/latest";
import { Icon } from "./Icon";

export interface PropertyDetail {
  id: string;
  address_line: string | null;
  unit: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  location_source: string;
  location_label: string | null;
  city_source_id: string | null;
  revision: number;
  structures: Array<{ id: string; name: string; kind: string; revision: number; sections: SectionSummary[] }>;
  /** The lead's fields come only with project.read; an Estimator gets id, work type and status (review F13). */
  projects: Array<{ id: string; work_type: string; status: string; next_action?: string; next_action_due?: string; repeat_of?: string | null }>;
  history: Array<{ id: string; year: string; work: string; sources: unknown[]; selected_source_id: string | null }>;
}

/** A roof section as the property route sends it: decimals as text, exactly as stored (T11). */
export interface SectionSummary {
  id: string;
  name: string;
  pitch: string | null;
  pitchLow: string | null;
  pitchHigh: string | null;
  pitchHighInclusive: boolean | null;
  pitchLabel: "measured" | "entered" | null;
  pitchSource: string | null;
  stories: number | null;
  layers: number | null;
  system: RoofSystem | null;
  excluded: boolean;
  exclusionReason: string | null;
  revision: number;
}

export const addressOf = (p: { address_line: string | null; unit?: string | null; lat: number | null; lng: number | null }) =>
  p.address_line ? [p.address_line, p.unit].filter(Boolean).join(", ") : p.lat !== null ? `Pin at ${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}` : "Unnamed property";

export function locationText(p: PropertyDetail): string {
  if (p.location_source === "manual_pin") return "Manual pin (entered)";
  if (p.location_source === "census_geocoder") return "Census point (draft)";
  if (p.location_source === "city_locator") return "City address match: source id kept, location not stored";
  return "No location yet";
}

/**
 * The selected property, loaded with the stale-response guard: only the newest selection's answer is shown,
 * so a slow answer for the previous property never appears (B1.1, FX01).
 */
export function PropertyPanel({ id }: { id: string }) {
  const [state, setState] = useState<{ status: "loading" } | { status: "ok"; data: PropertyDetail } | { status: "error"; message: string }>({ status: "loading" });
  const latest = useRef(createLatest());

  useEffect(() => {
    const ticket = latest.current.next();
    const ctrl = new AbortController();
    setState({ status: "loading" });
    api<PropertyDetail>("GET", `/api/properties/${id}`, undefined, ctrl.signal)
      .then((data) => {
        if (latest.current.isCurrent(ticket)) setState({ status: "ok", data });
      })
      .catch((e) => {
        if (latest.current.isCurrent(ticket) && !ctrl.signal.aborted) setState({ status: "error", message: e instanceof Error ? e.message : "Could not load." });
      });
    return () => ctrl.abort();
  }, [id]);

  if (state.status === "loading") return <p className="loading" role="status">Loading the property…</p>;
  if (state.status === "error") return <p className="error" role="alert">{state.message}</p>;
  const p = state.data;
  const open = p.projects.filter((x) => x.status === "open");
  return (
    <section aria-labelledby="property-h" className="sum-panel">
      <div className="sum-head">
        <span className="icon-tile"><Icon name="house" /></span>
        <div className="sum-title">
          <h2 id="property-h" data-testid="property-address">{addressOf(p)}</h2>
          {p.city ? <p className="muted">{p.city}</p> : null}
        </div>
        <Link className="btn" to={`/properties/${p.id}`}>Open property</Link>
      </div>
      <dl className="sum-facts">
        <div><dt>Location</dt><dd>{locationText(p)}</dd></div>
        <div><dt>Open projects</dt><dd>{open.length}</dd></div>
        <div><dt>Structures</dt><dd>{p.structures.length ? p.structures.map((s) => `${s.name} (${s.sections.length} sections)`).join(", ") : "None yet"}</dd></div>
        <div><dt>Roof history</dt><dd>{p.history.length} entries</dd></div>
      </dl>
      {open.length ? (
        <ul className="sum-projects" aria-label="Open projects">
          {open.map((x) => (
            <li key={x.id}>
              <div className="sum-project-text">
                <b>{x.work_type}{x.repeat_of ? " (repeat job)" : ""}</b>
                {x.next_action ? <span>{x.next_action}{x.next_action_due ? `, due ${x.next_action_due}` : ""}</span> : x.next_action_due ? <span>due {x.next_action_due}</span> : null}
              </div>
              <div className="row-links">
                <Link className="btn" to={`/projects/${x.id}/measurements`}>Measurements</Link>
                <Link className="btn" to={`/projects/${x.id}/quote`}>Quote</Link>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
