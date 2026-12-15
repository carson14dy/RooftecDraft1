import { LEAD_SOURCES, WORK_TYPES } from "@rooftec/domain";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { api, ApiError, newKey } from "../lib/api";
import { createLatest } from "../lib/latest";
import { censusCityState, placeArea, type AreaLike } from "../shell/lead-sheets/place";
import { useCurrentArea } from "../shell/current-area";
import { Icon } from "./Icon";

export interface CityCandidate {
  address: string;
  score: number;
  sourceId: string | null;
  display: { lat: number; lng: number };
}
export interface Geocode {
  city: { status: "ok" | "no_match" | "unavailable"; candidates: CityCandidate[] };
  census: { status: "ok" | "no_match" | "unavailable"; match: { address: string; point: { lat: number; lng: number }; sourceId: string | null } | null };
  notice: string;
}

export type Place =
  | { kind: "city"; candidate: CityCandidate; census: Geocode["census"]["match"] }
  | { kind: "census"; match: NonNullable<Geocode["census"]["match"]> }
  | { kind: "pin" };

/** The address search both forms use (F1, A23): the City locator first, the Census Geocoder second. Only the newest answer counts. */
export function useAddressSearch() {
  const { area } = useCurrentArea();
  const [query, setQuery] = useState("");
  const [geo, setGeo] = useState<Geocode | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(createLatest());
  const search = async () => {
    const ticket = latest.current.next();
    setSearching(true);
    setError(null);
    try {
      const g = await api<Geocode>("GET", `/api/geocode?q=${encodeURIComponent(query)}${area ? `&area=${encodeURIComponent(area.id)}` : ""}`);
      if (latest.current.isCurrent(ticket)) setGeo(g);
    } catch (e) {
      if (latest.current.isCurrent(ticket)) setError(e instanceof Error ? e.message : "Search failed.");
    } finally {
      if (latest.current.isCurrent(ticket)) setSearching(false);
    }
  };
  return { query, setQuery, geo, searching, error, setError, search };
}

/** The Property part of the POST /api/projects body for a chosen place, or null when none is usable yet. */
export function propertyFor(place: Place | null, query: string, pinPoint: { lat: number; lng: number } | null, areaIn?: AreaLike | null): Record<string, unknown> | null {
  const area = placeArea(areaIn);
  const city = area ? area.name.split(",")[0]!.trim() : "Sioux Falls";
  if (place?.kind === "city") {
    const property: Record<string, unknown> = { addressLine: place.candidate.address, city: "Sioux Falls", state: "SD", citySourceId: place.candidate.sourceId ?? undefined };
    if (place.census) Object.assign(property, { lat: place.census.point.lat, lng: place.census.point.lng, locationSource: "census_geocoder" });
    return property;
  }
  if (place?.kind === "census") {
    const at = area ? censusCityState(place.match.address, area) : { city, state: "SD" };
    return { addressLine: place.match.address.split(",")[0], city: at.city, state: at.state, lat: place.match.point.lat, lng: place.match.point.lng, locationSource: "census_geocoder" };
  }
  if (place?.kind === "pin" && pinPoint && Number.isFinite(pinPoint.lat) && Number.isFinite(pinPoint.lng)) {
    return { addressLine: query.trim() || undefined, city: query.trim() ? city : undefined, lat: pinPoint.lat, lng: pinPoint.lng, locationSource: "manual_pin" };
  }
  return null;
}

/** The POST /api/projects body: one idempotency key per form, the person in the form, the signed-in user as owner. */
export function projectBody(key: string, f: FormData, userId: string, property: Record<string, unknown>, areaId?: string) {
  const name = String(f.get("contactName") ?? "").trim();
  return {
    idempotencyKey: key,
    workType: f.get("workType"),
    leadSource: f.get("leadSource"),
    leadSourceOther: String(f.get("leadSourceOther") ?? "").trim() || undefined,
    accountableUserId: userId,
    nextAction: f.get("nextAction"),
    nextActionDue: f.get("nextActionDue"),
    property,
    ...(areaId ? { areaId } : {}),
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
}

export interface CreateOut {
  created: boolean;
  reason?: string;
  project: { id: string; property_id: string };
  warnings: Array<{ detail: string }>;
}

const tomorrow = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10);

/**
 * The fields both forms send: work type, lead source, next action and due date, and the optional person with a
 * consent per channel. `owner` is shown between the due date and the person (the new-project page shows the signed-in user).
 */
export function LeadFields({ owner }: { owner?: ReactNode }) {
  const today = tomorrow();
  return (
    <>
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
      {owner}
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
    </>
  );
}

/**
 * New lead on the map (T7, Dec. 19). The address comes from the City locator first, the Census Geocoder second, or a
 * manual pin (F1, A23). One idempotency key per form, so a double tap or a retry makes one Project; the same address
 * opens the existing Project. The /projects/new page (NewProjectForm below) sends the same body.
 */
export function NewLeadForm(props: {
  userId: string;
  pin: { lat: number; lng: number } | null;
  picking: boolean;
  setPicking: (on: boolean) => void;
  setPreview: (p: { lat: number; lng: number } | null) => void;
  onDone: (propertyId: string, message: string) => void;
  onCancel: () => void;
  /** A building from the shared index (MX2): the pin starts at it, and its id goes with the property. */
  building?: { id: string; lat: number; lng: number; label: string } | null;
}) {
  const [key] = useState(newKey);
  const { area } = useCurrentArea();
  const { query, setQuery, geo, searching, error: searchError, setError: setSearchError, search } = useAddressSearch();
  const [place, setPlace] = useState<Place | null>(props.building ? { kind: "pin" } : null);
  const [typed, setTyped] = useState({ lat: "", lng: "" });
  const [formError, setError] = useState<string | null>(null);
  const error = formError ?? searchError;
  const [busy, setBusy] = useState(false);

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
    setSearchError(null);
    const property = propertyFor(place, query, pinPoint, area);
    if (!property) {
      setError("Choose an address from the search, or place a pin.");
      return;
    }
    if (props.building) property.buildingId = props.building.id;
    setBusy(true);
    try {
      const out = await api<CreateOut>("POST", "/api/projects", projectBody(key, f, props.userId, property, area?.id));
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

  const geoDown = geo && geo.city.status === "unavailable" && geo.census.status === "unavailable";
  return (
    <form className="form" onSubmit={submit} aria-label="New lead">
      <div className="title-row">
        <h2 className="section-title">New lead</h2>
      </div>
      {props.building ? (
        <p className="hint" data-testid="lead-building">
          From the building index: {props.building.label}. The index has no address: search for one, or save with the building's pin.
        </p>
      ) : null}
      <div className="field">
        <label htmlFor="q">Address</label>
        <div style={{ display: "flex", gap: 8 }}>
          <input id="q" className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="1420 Example Ave" autoComplete="off" />
          <button className="btn" type="button" onClick={() => { setError(null); void search(); }} disabled={query.trim().length < 3 || searching}>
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
      <LeadFields />
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="actions">
        <button className="btn" type="button" onClick={() => { props.setPicking(false); props.setPreview(null); props.onCancel(); }}>Cancel</button>
        <button className="btn primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save lead"}</button>
      </div>
    </form>
  );
}

interface SavedProperty {
  id: string;
  address_line: string | null;
  unit: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  open_projects: number;
}
type Source = "search" | "existing" | "manual";

const propertyName = (p: SavedProperty) =>
  p.address_line ? `${p.address_line}${p.unit ? `, ${p.unit}` : ""}` : p.lat !== null && p.lng !== null ? `Pin at ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : "A saved property";

/**
 * The /projects/new form (template 27): the same Property choices and the same POST /api/projects body as the map's
 * New lead form, laid out as source tiles (a real radio group), the fields, a "Before creating" rail and a bar with
 * Create. Create stays unavailable, with its reason beside it, until an address or pin and the required fields are
 * set. One idempotency key per form: a double tap, a retry or two tabs make one Project. A response with possible
 * duplicates, or one that opened an existing Project, is shown in a caution box with a link instead of moving on.
 */
export function NewProjectForm(props: { userId: string; roleLabel: string; onCreated: (projectId: string) => void }) {
  const [key] = useState(newKey);
  const [source, setSource] = useState<Source>("search");
  const { area } = useCurrentArea();
  const { query, setQuery, geo, searching, error: searchError, setError: setSearchError, search } = useAddressSearch();
  const [place, setPlace] = useState<Place | null>(null);
  const [typed, setTyped] = useState({ lat: "", lng: "", address: "" });
  const [saved, setSaved] = useState<SavedProperty[] | null>(null);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [existingId, setExistingId] = useState<string | null>(null);
  const [fields, setFields] = useState({ nextAction: true, due: true, otherOk: true });
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [result, setResult] = useState<CreateOut | null>(null);

  useEffect(() => {
    if (source !== "existing" || saved) return;
    let alive = true;
    api<SavedProperty[]>("GET", "/api/properties")
      .then((rows) => alive && setSaved(rows))
      .catch((e) => alive && setSavedError(e instanceof Error ? e.message : "The property list could not be loaded."));
    return () => {
      alive = false;
    };
  }, [source, saved]);

  const pinPoint = typed.lat.trim() && typed.lng.trim() ? { lat: Number(typed.lat), lng: Number(typed.lng) } : null;
  const pinOk = !!pinPoint && Number.isFinite(pinPoint.lat) && Number.isFinite(pinPoint.lng) && Math.abs(pinPoint.lat) <= 90 && Math.abs(pinPoint.lng) <= 180;
  const existing = saved?.find((p) => p.id === existingId) ?? null;
  const pinBad = !!(typed.lat.trim() && typed.lng.trim() && !pinOk);
  const pinProps = pinBad ? ({ "aria-invalid": true, "aria-describedby": "np-pin-error" } as const) : {};
  const propertyChosen = source === "search" ? place !== null && place.kind !== "pin" : source === "existing" ? existing !== null : pinOk;
  const reason = !propertyChosen
    ? source === "existing"
      ? "Choose a saved property first"
      : source === "manual"
        ? "Enter a latitude and longitude first"
        : "Choose an address or a pin first"
    : !fields.nextAction
      ? "Enter the next action first"
      : !fields.due
        ? "Choose the due date first"
        : !fields.otherOk
          ? "Name the lead source first"
          : null;

  const read = (form: HTMLFormElement) => {
    const f = new FormData(form);
    setFields({
      nextAction: String(f.get("nextAction") ?? "").trim().length > 0,
      due: String(f.get("nextActionDue") ?? "").length > 0,
      otherOk: f.get("leadSource") !== "other" || String(f.get("leadSourceOther") ?? "").trim().length > 0,
    });
  };

  const choosePlace = (p: Place) => {
    setPlace(p);
    setResult(null);
  };
  const pick = (s: Source) => {
    setSource(s);
    setResult(null);
    setFormError(null);
  };

  const selectedTitle =
    source === "search"
      ? place?.kind === "city"
        ? place.candidate.address
        : place?.kind === "census"
          ? place.match.address
          : null
      : source === "existing"
        ? existing
          ? propertyName(existing)
          : null
        : pinOk
          ? `Pin at ${pinPoint!.lat.toFixed(5)}, ${pinPoint!.lng.toFixed(5)}`
          : null;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (inFlight.current || reason || result) return;
    const f = new FormData(e.currentTarget);
    let property: Record<string, unknown> | null = null;
    if (source === "existing") property = existing ? { id: existing.id } : null;
    else if (source === "manual") property = propertyFor({ kind: "pin" }, typed.address, pinOk ? pinPoint : null, area);
    else property = propertyFor(place, query, null, area);
    if (!property) {
      setFormError("Choose an address from the search, or place a pin.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setFormError(null);
    try {
      const out = await api<CreateOut>("POST", "/api/projects", projectBody(key, f, props.userId, property, area?.id));
      if (out.created && out.warnings.length === 0) props.onCreated(out.project.id);
      else setResult(out);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not create the project.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const shown = (saved ?? []).filter((p) => propertyName(p).toLowerCase().includes(filter.trim().toLowerCase())).slice(0, 40);
  const geoDown = geo && geo.city.status === "unavailable" && geo.census.status === "unavailable";
  const error = formError ?? searchError;
  const tiles: Array<{ key: Source; label: string; icon: "pin" | "folder" | "plus"; hint: string }> = [
    { key: "search", label: "Search address", icon: "pin", hint: "City locator, then Census" },
    { key: "existing", label: "Existing property", icon: "folder", hint: "A property already saved" },
    { key: "manual", label: "Add manually", icon: "plus", hint: "Type the pin's coordinates" },
  ];
  const done = result !== null;

  return (
    <form className="np-form" onSubmit={submit} onChange={(e) => read(e.currentTarget)} onInput={(e) => read(e.currentTarget)} aria-label="New project" noValidate>
      <div className="np-grid">
        <div className="panel np-main">
          <fieldset className="np-sources">
            <legend>Where is the property?</legend>
            <div className="np-tiles">
              {tiles.map((t) => (
                <label key={t.key} className={`sel-tile${source === t.key ? " on" : ""}`}>
                  <input type="radio" name="source" value={t.key} checked={source === t.key} onChange={() => pick(t.key)} />
                  <span className="icon-tile sm"><Icon name={t.icon} size={20} /></span>
                  <span className="sel-text">
                    <b>{t.label}</b>
                    <small>{t.hint}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {source === "search" ? (
            <div className="np-block">
              <div className="field">
                <label htmlFor="np-q">Address</label>
                <div className="np-search">
                  <input
                    id="np-q"
                    className="input"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (query.trim().length >= 3 && !searching) { setSearchError(null); void search(); }
                      }
                    }}
                    autoComplete="off"
                  />
                  <button className="btn" type="button" onClick={() => { setSearchError(null); void search(); }} disabled={query.trim().length < 3 || searching}>
                    {searching ? "Searching…" : "Search"}
                  </button>
                </div>
              </div>
              {geoDown ? <p className="error" role="status">Address search is unavailable right now. Use Add manually to enter a pin; the project saves either way.</p> : null}
              {geo ? (
                <div className="field" role="group" aria-label="Search results">
                  {geo.city.candidates.map((c) => (
                    <button key={`${c.address}-${c.sourceId}`} type="button" className="choice" aria-pressed={place?.kind === "city" && place.candidate === c} onClick={() => choosePlace({ kind: "city", candidate: c, census: geo.census.match })}>
                      <span aria-hidden="true">◎</span>
                      <span>
                        <b>{c.address}</b>
                        <small>City address point · score {c.score}. Its location is shown, not stored.</small>
                      </span>
                    </button>
                  ))}
                  {geo.city.candidates.length === 0 && geo.census.match ? (
                    <button type="button" className="choice" aria-pressed={place?.kind === "census"} onClick={() => choosePlace({ kind: "census", match: geo.census.match! })}>
                      <span aria-hidden="true">◎</span>
                      <span>
                        <b>{geo.census.match.address}</b>
                        <small>Census match, saved as a draft location.</small>
                      </span>
                    </button>
                  ) : null}
                  {geo.city.status === "no_match" && geo.census.status !== "ok" ? <p className="hint">No match. Use Add manually to enter a pin.</p> : null}
                  {geo.census.status === "ok" ? <p className="hint">{geo.notice}</p> : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {source === "existing" ? (
            <div className="np-block">
              <div className="field">
                <label htmlFor="np-find">Find a saved property</label>
                <input id="np-find" className="input" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} autoComplete="off" />
              </div>
              {savedError ? <p className="error" role="alert">{savedError}</p> : null}
              {!saved && !savedError ? <p className="hint" role="status">Loading your records...</p> : null}
              {saved && saved.length === 0 ? <p className="empty"><b>No saved properties yet</b>Search an address or add one manually.</p> : null}
              {saved && saved.length > 0 && shown.length === 0 ? <p className="hint">No saved property matches that.</p> : null}
              {shown.length > 0 ? (
                <div className="np-props" role="radiogroup" aria-label="Saved properties">
                  {shown.map((p) => (
                    <label key={p.id} className={`np-prop${existingId === p.id ? " on" : ""}`}>
                      <input type="radio" name="property" value={p.id} checked={existingId === p.id} onChange={() => { setExistingId(p.id); setResult(null); }} />
                      <span>
                        <b>{propertyName(p)}</b>
                        <small>{p.open_projects === 1 ? "1 open project" : `${p.open_projects} open projects`}</small>
                      </span>
                    </label>
                  ))}
                </div>
              ) : null}
              {existing && existing.open_projects > 0 ? (
                <div className="notice caution" role="status">
                  <Icon name="warning" />
                  <p>
                    <b>This property already has {existing.open_projects === 1 ? "an open project" : `${existing.open_projects} open projects`}.</b> A new project for the same work type opens the existing one instead of making a second.
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          {source === "manual" ? (
            <div className="np-block">
              <p className="hint">A map pin is not a verified building match. Type the coordinates of the roof.</p>
              <div className="row2">
                <div className="field">
                  <label htmlFor="np-lat">Latitude</label>
                  <input id="np-lat" className="input" inputMode="decimal" {...pinProps} value={typed.lat} onChange={(e) => setTyped({ ...typed, lat: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="np-lng">Longitude</label>
                  <input id="np-lng" className="input" inputMode="decimal" {...pinProps} value={typed.lng} onChange={(e) => setTyped({ ...typed, lng: e.target.value })} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="np-addr">Address (optional)</label>
                <input id="np-addr" className="input" value={typed.address} onChange={(e) => setTyped({ ...typed, address: e.target.value })} autoComplete="off" />
              </div>
              {pinBad ? <p id="np-pin-error" className="field-error-line" role="alert"><Icon name="alert" size={16} /> Latitude is between -90 and 90 and longitude between -180 and 180.</p> : null}
            </div>
          ) : null}

          <h2 className="np-selected" aria-live="polite">{selectedTitle ?? "No property chosen yet"}</h2>

          {result ? (
            <div className="notice caution" role="status" data-testid="duplicate-warning">
              <Icon name="warning" />
              <div>
                <p>
                  <b>{result.created ? "Project created. Possible duplicates found." : result.reason === "open_project_exists" ? "This property already has an open project; it was opened instead of making a second." : "Already saved; this is the project that request made."}</b>
                </p>
                {result.warnings.length ? <ul>{result.warnings.map((w) => <li key={w.detail}>{w.detail}</li>)}</ul> : null}
                <Link className="btn" to={`/projects/${result.project.id}`}>Open project</Link>
              </div>
            </div>
          ) : null}

          <div className="form">
            <LeadFields
              owner={
                <div className="field">
                  <span className="label" id="np-owner-l">Project owner</span>
                  <div className="np-owner" aria-labelledby="np-owner-l">You · {props.roleLabel}</div>
                  <span className="hint">The signed-in user owns the project; it is shown, not chosen.</span>
                </div>
              }
            />
          </div>
        </div>

        <aside className="panel np-rail" aria-label="Before creating">
          <h2>Before creating</h2>
          <ul className="np-checks">
            <li className={propertyChosen ? "done" : ""}>
              <span className="np-tick" aria-hidden="true">{propertyChosen ? <Icon name="check" size={16} /> : null}</span>
              <span><b>Address or pin</b><small>{propertyChosen ? (selectedTitle ?? "Chosen") : "Choose one of the three ways above."}</small></span>
            </li>
            <li className={fields.nextAction && fields.due ? "done" : ""}>
              <span className="np-tick" aria-hidden="true">{fields.nextAction && fields.due ? <Icon name="check" size={16} /> : null}</span>
              <span><b>Next action and due date</b><small>Every open project needs both.</small></span>
            </li>
            <li className={fields.otherOk ? "done" : ""}>
              <span className="np-tick" aria-hidden="true">{fields.otherOk ? <Icon name="check" size={16} /> : null}</span>
              <span><b>Lead source</b><small>Name the source when it is Other.</small></span>
            </li>
          </ul>
          <div className="notice info">
            <Icon name="info" />
            <p>One property, one project folder. A second project for the same property and work type opens the existing one.</p>
          </div>
        </aside>
      </div>

      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="np-bar">
        <p className="np-reason" id="np-reason" role="status">
          <Icon name="info" size={20} />
          <span>{done ? "Done. Open the project to continue." : (reason ?? "Ready to create.")}</span>
        </p>
        <div className="actions">
          <Link className="btn" to="/pipeline">Cancel</Link>
          <button className="btn primary" type="submit" aria-disabled={reason !== null || busy || done} aria-describedby="np-reason" data-testid="create-project">
            {busy ? "Creating…" : "Create project"}
          </button>
        </div>
      </div>
    </form>
  );
}
