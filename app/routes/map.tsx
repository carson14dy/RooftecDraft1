import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { BuildingPanel } from "../components/BuildingPanel";
import { CanvassPanel, type MapViewBox } from "../components/CanvassPanel";
import { Icon } from "../components/Icon";
import { MapView, type MapPoint } from "../components/MapView";
import { NewLeadForm } from "../components/NewLeadForm";
import { PageHead } from "../components/PageHead";
import { addressOf, PropertyPanel } from "../components/PropertyPanel";
import { Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";
import { StormPanel } from "../components/StormPanel";
import { api } from "../lib/api";
import type { RadarGrid, ReportPoint } from "../map/layers";

export function meta() {
  return [{ title: "Map and properties · Rooftec" }];
}

interface ListedProperty {
  id: string;
  address_line: string | null;
  unit: string | null;
  lat: number | null;
  lng: number | null;
  location_label: string | null;
  open_projects: number;
  location_source?: string;
}

/**
 * The map workspace (T6; MX2). The selected property (?property=…) or index building (?building=…) lives in the
 * address bar, so it survives a reload; ?new=1 opens the new-lead form, from a building with ?new=1&building=….
 * The left column holds the saved properties or the storm panel; the shared building index shows as dots on the map.
 */
export default function MapPage() {
  return <Shell where="Map and properties">{(me) => <Workspace userId={me.userId} canCreate={me.role === "owner_admin"} />}</Shell>;
}

interface IndexSource {
  sources: Array<{ release: string; shown: number; residential: number; credit: string }>;
}

function Workspace({ userId, canCreate }: { userId: string; canCreate: boolean }) {
  const [params, setParams] = useSearchParams();
  const selected = params.get("property");
  const building = params.get("building");
  const creating = params.get("new") === "1";
  const tabParam = params.get("tab");
  const tab = tabParam === "storms" ? "storms" : tabParam === "canvass" ? "canvass" : "properties";
  const [buildingAt, setBuildingAt] = useState<{ id: string; lat: number; lng: number; label: string } | null>(null);
  const [storm, setStorm] = useState<{ reports: ReportPoint[]; radar: RadarGrid | null }>({ reports: [], radar: null });
  const [report, setReport] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ lat: number; lng: number } | null>(null);
  // MX4: the map's view, the company's canvass statuses on the dots in it, and a counter that refreshes both.
  const [view, setView] = useState<MapViewBox | null>(null);
  const [canvass, setCanvass] = useState<Record<string, string>>({});
  const [canvassTick, setCanvassTick] = useState(0);
  const canvassChanged = useCallback(() => setCanvassTick((n) => n + 1), []);
  useEffect(() => {
    // Dots show from zoom 14; below that there is nothing to colour.
    if (!view || view.zoom < 14 || view.east - view.west > 0.2 || view.north - view.south > 0.2) return;
    const ctl = new AbortController();
    api<{ buildings: Array<{ id: string; status: string | null }> }>(
      "GET",
      `/api/canvass?west=${view.west}&south=${view.south}&east=${view.east}&north=${view.north}`,
      undefined,
      ctl.signal,
    )
      .then((r) => setCanvass(Object.fromEntries(r.buildings.filter((b) => b.status).map((b) => [b.id, b.status!]))))
      .catch(() => {});
    return () => ctl.abort();
  }, [view?.west, view?.south, view?.east, view?.north, view?.zoom, canvassTick]);
  const [index, setIndex] = useState<IndexSource["sources"][number] | null | "none">(null);
  useEffect(() => {
    api<IndexSource>("GET", "/api/buildings-source")
      .then((s) => setIndex(s.sources[0] ?? "none"))
      .catch(() => setIndex("none"));
  }, []);
  const keep = (next: Record<string, string>) => setParams({ ...(tab !== "properties" ? { tab } : {}), ...next });
  const [list, setList] = useState<ListedProperty[]>([]);
  const [picking, setPicking] = useState(false);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [preview, setPreview] = useState<{ lat: number; lng: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(() => {
    api<ListedProperty[]>("GET", "/api/properties")
      .then((rows) => {
        setList(rows);
        setLoaded(true);
      })
      .catch(() => {
        setList([]);
        setLoaded(true);
      });
  }, []);
  useEffect(load, [load]);

  const select = useCallback(
    (id: string) => {
      setMessage(null);
      setParams({ ...(params.get("tab") === "storms" ? { tab: "storms" } : {}), property: id });
    },
    [setParams, params],
  );
  const selectBuilding = useCallback(
    (b: { id: string; lat: number; lng: number }) => {
      setMessage(null);
      setParams({ ...(params.get("tab") === "storms" ? { tab: "storms" } : {}), building: b.id });
    },
    [setParams, params],
  );

  const points: MapPoint[] = useMemo(
    () =>
      list
        .filter((p) => p.lat !== null && p.lng !== null)
        .map((p) => ({ id: p.id, lat: Number(p.lat), lng: Number(p.lng), label: addressOf(p), draft: p.location_label === "draft" })),
    [list],
  );

  const [q, setQ] = useState("");
  const listHead = useRef<HTMLHeadingElement>(null);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? list.filter((p) => addressOf(p).toLowerCase().includes(needle)) : list;
  }, [list, q]);
  const pinned = list.filter((p) => p.lat !== null && p.lng !== null).length;
  const openProjects = list.reduce((n, p) => n + p.open_projects, 0);

  return (
    <main className="canvas map-page">
      <PageHead
        crumbs={[{ label: "Maps" }]}
        title="Map and properties"
        actions={
          creating ? null : (
            <button className="btn" type="button" onClick={() => keep({ new: "1" })}>New lead</button>
          )
        }
      />
      {message ? <p className="ok-note" role="status">{message}</p> : null}
      {creating ? null : (
        <div className="map-search">
          <Icon name="pin" size={20} />
          <input
            type="search"
            aria-label="Find a saved property"
            placeholder="Find a saved property by address"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoComplete="off"
          />
        </div>
      )}
      <div className={`map-grid${creating ? " creating" : ""}${building && !creating ? " has-building" : ""}`}>
        <section className="map-results" aria-label="Properties">
          {creating ? (
            <div className="panel">
              <NewLeadForm
                userId={userId}
                pin={pin}
                picking={picking}
                setPicking={setPicking}
                setPreview={setPreview}
                building={building && buildingAt?.id === building ? buildingAt : null}
                onCancel={() => {
                  setPin(null);
                  keep(building ? { building } : {});
                }}
                onDone={(propertyId, msg) => {
                  setPin(null);
                  load();
                  setParams({ property: propertyId });
                  setMessage(msg);
                }}
              />
            </div>
          ) : (
            <div className="panel results-panel">
              <div className="map-tabs" role="tablist" aria-label="Map panel">
                <button type="button" role="tab" aria-selected={tab === "properties" && !building} onClick={() => setParams(selected ? { property: selected } : {})}>
                  Properties
                </button>
                <button type="button" role="tab" aria-selected={tab === "storms" && !building} onClick={() => setParams({ tab: "storms", ...(selected ? { property: selected } : {}) })}>
                  Storms
                </button>
                <button type="button" role="tab" aria-selected={tab === "canvass" && !building} onClick={() => setParams({ tab: "canvass", ...(selected ? { property: selected } : {}) })}>
                  Canvass
                </button>
              </div>
              {building ? (
                <div className="building-side">
                  <button type="button" className="text-link back-link" onClick={() => keep({})}>
                    <span aria-hidden="true">←</span> Back to {tab === "storms" ? "storms" : tab === "canvass" ? "canvassing" : "the list"}
                  </button>
                  <BuildingPanel
                    key={building}
                    id={building}
                    canCreate={canCreate}
                    onLocated={setFocus}
                    onCanvassChange={canvassChanged}
                    onNewLead={(b) => {
                      setBuildingAt(b);
                      setPin({ lat: b.lat, lng: b.lng });
                      setPreview({ lat: b.lat, lng: b.lng });
                      keep({ new: "1", building: b.id });
                    }}
                  />
                </div>
              ) : null}
              {/* The Storms tab stays mounted under an open building, so the chosen storm day stays on the map. */}
              <div hidden={!!building || tab !== "storms"}>
                <StormPanel onShow={setStorm} selectedReportId={report} />
              </div>
              <div hidden={!!building || tab !== "canvass"}>
                {tab === "canvass" ? (
                  <CanvassPanel view={view} canManage={canCreate} onOpenBuilding={(id) => keep({ building: id })} refreshKey={canvassTick} onChange={canvassChanged} />
                ) : null}
              </div>
              {building || tab !== "properties" ? null : (
              <>
              <h2 className="results-head" ref={listHead} tabIndex={-1}>Property results ({shown.length})</h2>
              {list.length === 0 && loaded ? (
                <StatePanel
                  kind="first-use"
                  title="No properties yet"
                  message="New lead adds the first one. An address search or a pin on the map both work."
                  headingLevel={3}
                />
              ) : shown.length === 0 && list.length ? (
                <p className="muted">No saved property matches that address.</p>
              ) : (
                <nav aria-label="Property list">
                  <ul className="prop-cards">
                    {shown.map((p) => {
                      const on = p.id === selected;
                      return (
                        <li key={p.id} className={`prop-card${on ? " selected" : ""}`}>
                          <button type="button" className="prop-select" aria-current={on ? "true" : undefined} onClick={() => select(p.id)}>
                            <span className="icon-tile sm"><Icon name="house" size={22} /></span>
                            <span className="prop-text">
                              <b>{addressOf(p)}</b>
                              <span className="fact"><Icon name="check" size={16} />Property record found</span>
                              <span className="fact"><Icon name="folder" size={16} />{p.open_projects} open</span>
                              {p.location_label === "draft" ? <span className="fact"><Icon name="warning" size={16} />Location is a draft</span> : null}
                            </span>
                          </button>
                          <Link className="text-link" to={`/properties/${p.id}`}>
                            Open property <span aria-hidden="true">→</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </nav>
              )}
              </>
              )}
            </div>
          )}
        </section>
        <div className="map-card">
          <MapView
            points={points}
            selectedId={selected}
            onSelect={select}
            picking={picking}
            onPick={(at) => {
              setPin(at);
              setPreview(at);
            }}
            preview={preview}
            onUseList={() => listHead.current?.focus()}
            buildings={{ selectedId: building, onSelect: selectBuilding }}
            focus={focus}
            canvass={canvass}
            onView={setView}
            storms={{ reports: tab === "storms" ? storm.reports : [], radar: tab === "storms" ? storm.radar : null, onSelectReport: setReport }}
          />
        </div>
        <section className="map-summary panel" aria-label="Selected property">
          {selected ? (
            <PropertyPanel key={selected} id={selected} />
          ) : (
            <div className="sum-none">
              <span className="icon-tile"><Icon name="pin" /></span>
              <div>
                <b>{list.length} {list.length === 1 ? "property" : "properties"} saved</b>
                <p className="muted">{pinned} with a map pin, {openProjects} open {openProjects === 1 ? "project" : "projects"}. {list.length ? "Pick a property on the map or in the list." : ""}</p>
              </div>
            </div>
          )}
        </section>
      </div>
      <p className="map-hint"><Icon name="info" size={20} />A map pin is not a verified building match.</p>
      <p className="map-hint" data-testid="index-line">
        <Icon name="house" size={20} />
        {index === null
          ? "Loading the building index…"
          : index === "none"
            ? "The building index has not been imported yet: properties and pins still work."
            : `Dots: ${index.residential.toLocaleString("en-US")} residential buildings from ${index.release}, incomplete and without addresses. Zoom in to see them one by one. ${index.credit}`}
      </p>
    </main>
  );
}
