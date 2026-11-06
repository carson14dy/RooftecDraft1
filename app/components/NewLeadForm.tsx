import { LEAD_SOURCES, WORK_TYPES } from "@rooftec/domain";
import { type FormEvent, useRef, useState } from "react";

import { api, ApiError, newKey } from "../lib/api";
import { createLatest } from "../lib/latest";

interface CityCandidate {
  address: string;
  score: number;
  sourceId: string | null;
  display: { lat: number; lng: number };
}
interface Geocode {
  city: { status: "ok" | "no_match" | "unavailable"; candidates: CityCandidate[] };
  census: { status: "ok" | "no_match" | "unavailable"; match: { address: string; point: { lat: number; lng: number }; sourceId: string | null } | null };
  notice: string;
}

type Place =
  | { kind: "city"; candidate: CityCandidate; census: Geocode["census"]["match"] }
  | { kind: "census"; match: NonNullable<Geocode["census"]["match"]> }
  | { kind: "pin" };

/**
 * New lead and + Project in one form (T7, Dec. 19). The address comes from the City locator first, the Census
 * Geocoder second, or a manual pin (F1, A23). One idempotency key per form, so a double tap or a retry makes one
 * Project; the same address opens the existing Project.
 */
export function NewLeadForm(props: {
  userId: string;
  pin: { lat: number; lng: number } | null;
  picking: boolean;
  setPicking: (on: boolean) => void;
  setPreview: (p: { lat: number; lng: number } | null) => void;
  onDone: (propertyId: string, message: string) => void;
  onCancel: () => void;
}) {
  const [key] = useState(newKey);
  const [query, setQuery] = useState("");
  const [geo, setGeo] = useState<Geocode | null>(null);
  const [searching, setSearching] = useState(false);
  const [place, setPlace] = useState<Place | null>(null);
  const [typed, setTyped] = useState({ lat: "", lng: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(createLatest());

  const search = async () => {
    const ticket = latest.current.next();
    setSearching(true);
    setError(null);
    try {
      const g = await api<Geocode>("GET", `/api/geocode?q=${encodeURIComponent(query)}`);
      if (latest.current.isCurrent(ticket)) setGeo(g);
    } catch (e) {
      if (latest.current.isCurrent(ticket)) setError(e instanceof Error ? e.message : "Search failed.");
    } finally {
      if (latest.current.isCurrent(ticket)) setSearching(false);
    }
  };

  const choose = (p: Place) => {
    setPlace(p);
    props.setPicking(p.kind === "pin");
    props.setPreview(p.kind === "city" ? p.candidate.display : p.kind === "census" ? p.match.point : props.pin);
  };

  const pinPoint = props.pin ?? (typed.lat && typed.lng ? { lat: Number(typed.lat), lng: Number(typed.lng) } : null);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(null);
    let property: Record<string, unknown>;
    if (place?.kind === "city") {
      property = { addressLine: place.candidate.address, city: "Sioux Falls", state: "SD", citySourceId: place.candidate.sourceId ?? undefined };
      if (place.census) Object.assign(property, { lat: place.census.point.lat, lng: place.census.point.lng, locationSource: "census_geocoder" });
    } else if (place?.kind === "census") {
      property = { addressLine: place.match.address.split(",")[0], city: "Sioux Falls", state: "SD", lat: place.match.point.lat, lng: place.match.point.lng, locationSource: "census_geocoder" };
    } else if (place?.kind === "pin" && pinPoint && Number.isFinite(pinPoint.lat) && Number.isFinite(pinPoint.lng)) {
      property = { addressLine: query.trim() || undefined, city: query.trim() ? "Sioux Falls" : undefined, lat: pinPoint.lat, lng: pinPoint.lng, locationSource: "manual_pin" };
    } else {
      setError("Choose an address from the search, or place a pin.");
      return;
    }
    const name = String(f.get("contactName") ?? "").trim();
    const body = {
      idempotencyKey: key,
      workType: f.get("workType"),
      leadSource: f.get("leadSource"),
      leadSourceOther: String(f.get("leadSourceOther") ?? "").trim() || undefined,
      accountableUserId: props.userId,
      nextAction: f.get("nextAction"),
      nextActionDue: f.get("nextActionDue"),
      property,
      contact: name
        ? {
            name,
            phone: String(f.get("phone") ?? "").trim() || undefined,
            email: String(f.get("email") ?? "").trim() || undefined,
            consentCall: f.get("consentCall") === "on",
            consentText: f.get("consentText") === "on",
            consentEmail: f.get("consentEmail") === "on",
          }
        : undefined,
    };
    setBusy(true);
    try {
      const out = await api<{ created: boolean; reason?: string; project: { property_id: string }; warnings: Array<{ detail: string }> }>("POST", "/api/projects", body);
      const warn = out.warnings.length ? ` Possible duplicates: ${out.warnings.map((w) => w.detail).join("; ")}.` : "";
      const msg = out.created ? `Lead saved.${warn}` : out.reason === "open_project_exists" ? `This property already has an open project; opened it.${warn}` : "Already saved; opened it.";
      props.setPicking(false);
      props.setPreview(null);
      props.onDone(out.project.property_id, msg);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the lead.");
    } finally {
      setBusy(false);
    }
  };

  const today = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const geoDown = geo && geo.city.status === "unavailable" && geo.census.status === "unavailable";
  return (
    <form className="form" onSubmit={submit} aria-label="New lead">
      <div className="title-row">
        <h1>New lead</h1>
      </div>
      <div className="field">
        <label htmlFor="q">Address</label>
        <div style={{ display: "flex", gap: 8 }}>
          <input id="q" className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="1420 Example Ave" autoComplete="off" />
          <button className="btn" type="button" onClick={search} disabled={query.trim().length < 3 || searching}>
            {searching ? "Searching…" : "Search"}
          </button>
        </div>
      </div>
      {geoDown ? <p className="error" role="status">Address search is unavailable right now. Place a pin instead; the lead saves either way.</p> : null}
      {geo ? (
        <div className="field" role="group" aria-label="Search results">
          {geo.city.candidates.map((c) => (
            <button key={`${c.address}-${c.sourceId}`} type="button" className="choice" aria-pressed={place?.kind === "city" && place.candidate === c} onClick={() => choose({ kind: "city", candidate: c, census: geo.census.match })}>
              <span aria-hidden="true">◎</span>
              <span>
                <b>{c.address}</b>
                <small>City address point · score {c.score}. Its location is shown, not stored.</small>
              </span>
            </button>
          ))}
          {geo.city.candidates.length === 0 && geo.census.match ? (
            <button type="button" className="choice" aria-pressed={place?.kind === "census"} onClick={() => choose({ kind: "census", match: geo.census.match! })}>
              <span aria-hidden="true">◎</span>
              <span>
                <b>{geo.census.match.address}</b>
                <small>Census match, saved as a draft location.</small>
              </span>
            </button>
          ) : null}
          {geo.city.status === "no_match" && geo.census.status !== "ok" ? <p className="hint">No match. Place a pin instead.</p> : null}
          {geo.census.status === "ok" ? <p className="hint">{geo.notice}</p> : null}
        </div>
      ) : null}
      <button type="button" className="choice" aria-pressed={place?.kind === "pin"} onClick={() => choose({ kind: "pin" })}>
        <span aria-hidden="true">⌖</span>
        <span>
          <b>Place a pin</b>
          <small>{props.pin ? `Pin at ${props.pin.lat.toFixed(5)}, ${props.pin.lng.toFixed(5)}` : "Tap the roof on the map, or type the coordinates."}</small>
        </span>
      </button>
      {place?.kind === "pin" && !props.pin ? (
        <div className="row2">
          <div className="field">
            <label htmlFor="lat">Latitude</label>
            <input id="lat" className="input" inputMode="decimal" value={typed.lat} onChange={(e) => setTyped({ ...typed, lat: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="lng">Longitude</label>
            <input id="lng" className="input" inputMode="decimal" value={typed.lng} onChange={(e) => setTyped({ ...typed, lng: e.target.value })} />
          </div>
        </div>
      ) : null}
      <div className="row2">
        <div className="field">
          <label htmlFor="workType">Work type</label>
          <select id="workType" name="workType" className="input" defaultValue="replacement">
            {Object.entries(WORK_TYPES).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="leadSource">Lead source</label>
          <select id="leadSource" name="leadSource" className="input" defaultValue="phone_call">
            {Object.entries(LEAD_SOURCES).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="leadSourceOther">If Other, what source</label>
        <input id="leadSourceOther" name="leadSourceOther" className="input" />
      </div>
      <div className="row2">
        <div className="field">
          <label htmlFor="nextAction">Next action</label>
          <input id="nextAction" name="nextAction" className="input" required defaultValue="Call back with an inspection time" />
        </div>
        <div className="field">
          <label htmlFor="nextActionDue">Due</label>
          <input id="nextActionDue" name="nextActionDue" className="input" type="date" required defaultValue={today} />
        </div>
      </div>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label">Person (optional)</legend>
        <input aria-label="Name" name="contactName" className="input" placeholder="Name" />
        <div className="row2">
          <input aria-label="Phone" name="phone" className="input" placeholder="Phone" inputMode="tel" />
          <input aria-label="Email" name="email" className="input" placeholder="Email" inputMode="email" />
        </div>
        <label className="check"><input type="checkbox" name="consentCall" /> May call</label>
        <label className="check"><input type="checkbox" name="consentText" /> May text</label>
        <label className="check"><input type="checkbox" name="consentEmail" /> May email</label>
      </fieldset>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="actions">
        <button className="btn" type="button" onClick={() => { props.setPicking(false); props.setPreview(null); props.onCancel(); }}>Cancel</button>
        <button className="btn primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save lead"}</button>
      </div>
    </form>
  );
}
