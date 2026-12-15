import "maplibre-gl/dist/maplibre-gl.css";

// MapLibre 6 runs its tile work in a module worker; the build emits it as an asset and MapLibre is told where.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { AERIAL_LAYER_ID, flightWords, photoQueryUrl, readPhotoAnswer, type PhotoFlight } from "../map/aerial";
import {
  addBuildingLayers,
  addStormLayers,
  BUILDING_LAYERS,
  nearestFeature,
  radarCells,
  type RadarGrid,
  reportFeatures,
  type ReportPoint,
  setBuildingsVisible,
  setCanvassStatuses,
  setSelectedBuilding,
  setStormVisible,
  STORM_LAYERS,
  STORM_RADAR,
  STORM_REPORTS,
} from "../map/layers";
import { chooseCurrentArea, useCurrentArea } from "../shell/current-area";
import { StatePanel } from "./StatePanel";

/**
 * The map (Dec. 3): MapLibre with OpenFreeMap streets, in Rooftec's own style (app/map/rooftec-style.ts, built on
 * OpenFreeMap's Liberty). OpenFreeMap's tiles carry the OpenStreetMap and OpenMapTiles attribution, which MapLibre
 * shows in its corner (§18).
 * The Aerial photo view (app/map/aerial.ts) shows USDA NAIP 2023 for viewing only, with its flight date for the place
 * in view and a reminder to check the building (Dec. 3). Nothing is traced, measured or stored from it.
 * MapLibre and the style load only in the browser. If WebGL is missing, or the tile source cannot be reached, the
 * screen says so and the property list and typed pins keep working.
 * MX2 (2026-11-08): the shared building index as dots (clusters to zoom 13, one dot per residential building from 14),
 * tapped within a finger's width; storm reports and the radar estimate for a chosen storm day; a Layers menu; Locate
 * me (the browser's own permission, nothing stored); and Full screen, with a fill-the-window mode where the browser has
 * no full screen for a page element (iPhone Safari). Esc or the same button returns to the normal screen.
 */
const SIOUX_FALLS: [number, number] = [-96.73, 43.545];

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  label: string;
  draft: boolean;
}

/** The aerial photo's flight date for the place in view: still being asked, known, or unknown. */
type Flight = { status: "checking" } | { status: "known"; flight: PhotoFlight } | { status: "unknown" };

const feet = (metres: number) => Math.max(1, Math.round(metres * 3.28084));

function AerialCaption({ flight }: { flight: Flight }) {
  const check = "Check the pin is on the right building: roofs changed since then will not show.";
  if (flight.status === "known") {
    const size = flight.flight.metresPerPixel;
    return (
      <p className="map-caption" role="status" data-testid="aerial-caption">
        <strong>Aerial photo flown {flightWords(flight.flight)}</strong> (USDA NAIP{size ? `, about ${feet(size)} ft per pixel` : ""}). {check}
      </p>
    );
  }
  return (
    <p className="map-caption" role="status" data-testid="aerial-caption">
      <strong>Aerial photo, USDA NAIP 2023.</strong>{" "}
      {flight.status === "checking" ? "Checking when it was flown here." : "When it was flown here is unknown: the photo service did not answer."} {check}
    </p>
  );
}

export function MapView(props: {
  points: MapPoint[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  picking: boolean;
  onPick: (at: { lat: number; lng: number }) => void;
  /** A point shown but not stored: a new pin, or a City match's display location. */
  preview: { lat: number; lng: number } | null;
  /** "Use property list" in the source-down panel: the page moves focus to its list. */
  onUseList?: () => void;
  /** Shown over the canvas (the page's own notes). */
  children?: ReactNode;
  /** The shared building index (MX2): the selected building, and what a tap on a dot does. */
  buildings?: { selectedId: string | null; onSelect: (b: { id: string; lat: number; lng: number }) => void };
  /** The chosen storm day's reports and radar grid (MX2/MX3), and what a tap on a report does. */
  storms?: { reports: ReportPoint[]; radar: RadarGrid | null; onSelectReport?: (id: string) => void };
  /** A place to bring into view at roof zoom (an opened building link). */
  focus?: { lat: number; lng: number } | null;
  /** The company's canvass status per building id, drawn on the dots (MX4). */
  canvass?: Record<string, string>;
  /** The map's view after each move: its box and zoom (MX4: the canvass layer and "this view" selections). */
  onView?: (v: { west: number; south: number; east: number; north: number; zoom: number }) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // The current area (A60b): null in the sample build and for a company with no areas, so the map starts exactly where it always did.
  const { area, areas } = useCurrentArea();
  const areaRef = useRef(area);
  areaRef.current = area;
  const placedAt = useRef<string | null>(null);
  const map = useRef<any>(null);
  const lib = useRef<any>(null);
  const markers = useRef(new Map<string, any>());
  const previewMarker = useRef<any>(null);
  const onPick = useRef(props.onPick);
  const picking = useRef(props.picking);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<null | "style" | "device">(null);
  const [attempt, setAttempt] = useState(0);
  const [tileTrouble, setTileTrouble] = useState(false);
  const [aerial, setAerial] = useState(false);
  const [flight, setFlight] = useState<Flight>({ status: "checking" });
  const [layers, setLayers] = useState({ buildings: true, reports: true, radar: true });
  const [layersOpen, setLayersOpen] = useState(false);
  const [layersReady, setLayersReady] = useState(0);
  const [full, setFull] = useState<"off" | "screen" | "window">("off");
  const wrap = useRef<HTMLDivElement>(null);
  const onBuilding = useRef(props.buildings?.onSelect);
  const onReport = useRef(props.storms?.onSelectReport);
  const onView = useRef(props.onView);
  const canvassSet = useRef<Set<string>>(new Set());
  onView.current = props.onView;
  onPick.current = props.onPick;
  picking.current = props.picking;
  onBuilding.current = props.buildings?.onSelect;
  onReport.current = props.storms?.onSelectReport;

  useEffect(() => {
    let disposed = false;
    let loaded = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let observer: ResizeObserver | undefined;
    setFailed(null);
    setTileTrouble(false);
    Promise.all([import("maplibre-gl"), import("../map/rooftec-style"), import("../map/aerial")])
      .then(([m, { rooftecStreetStyle }, { withAerial }]) => {
        if (disposed || !box.current) return;
        const maplibre = (m as any).default ?? m;
        maplibre.setWorkerUrl(workerUrl);
        lib.current = maplibre;
        try {
          const start = areaRef.current;
          placedAt.current = start?.id ?? null;
          const instance = new maplibre.Map({ container: box.current, style: withAerial(rooftecStreetStyle()), center: start ? [start.centre.lon, start.centre.lat] : SIOUX_FALLS, zoom: start ? start.zoom : 11.5 });
          instance.addControl(new maplibre.NavigationControl({ showCompass: false }), "bottom-right");
          // Locate me: the browser asks first; the position is shown, never stored or sent.
          instance.addControl(new maplibre.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false }), "bottom-right");
          instance.on("click", (e: any) => {
            if (picking.current) {
              onPick.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
              return;
            }
            // A tap picks the nearest dot, cluster or report within a finger's width.
            const hit = nearestFeature(instance, e.point, [STORM_LAYERS.reports, BUILDING_LAYERS.dots, BUILDING_LAYERS.clusters]);
            if (!hit) return;
            const [lng, lat] = hit.geometry.coordinates as [number, number];
            if (hit.layer.id === BUILDING_LAYERS.clusters) instance.easeTo({ center: [lng, lat], zoom: Math.min(instance.getZoom() + 2, 15), duration: 300 });
            else if (hit.layer.id === BUILDING_LAYERS.dots) onBuilding.current?.({ id: String(hit.properties.id), lat, lng });
            else if (hit.layer.id === STORM_LAYERS.reports) onReport.current?.(String(hit.properties.id));
          });
          instance.on("mousemove", (e: any) => {
            if (picking.current) return;
            const hit = nearestFeature(instance, e.point, [STORM_LAYERS.reports, BUILDING_LAYERS.dots, BUILDING_LAYERS.clusters], 10);
            instance.getCanvas().style.cursor = hit ? "pointer" : "";
          });
          // The style is built in; its tile source is the map's source. If that source cannot be reached (blocked,
          // down, offline) or WebGL is missing, the page says so and the list stays usable. Tiles that fail later
          // leave the pins and the list working, with a note. Sprite and font errors never take the map down.
          instance.on("load", () => {
            loaded = true;
            if (timer) clearTimeout(timer);
            addStormLayers(instance);
            addBuildingLayers(instance, window.location.origin);
            canvassSet.current = new Set();
            setLayersReady((n) => n + 1);
            reportView();
          });
          const reportView = () => {
            const b = instance.getBounds();
            onView.current?.({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(), zoom: instance.getZoom() });
          };
          instance.on("moveend", reportView);
          instance.on("error", (e: any) => {
            if (disposed) return;
            const text = String(e?.error?.message ?? e?.message ?? "");
            if (/webgl/i.test(text)) setFailed("device");
            else if (!loaded && e?.sourceId && !e?.tile) setFailed("style");
            else if (loaded && e?.tile) setTileTrouble(true);
          });
          timer = setTimeout(() => {
            if (!loaded && !disposed) setFailed("style");
          }, 15000);
          // The canvas follows its box (the sidebar folding, the window turning), not just the window.
          if (typeof ResizeObserver !== "undefined") {
            observer = new ResizeObserver(() => instance.resize());
            observer.observe(box.current);
          }
          map.current = instance;
          setReady(true);
        } catch {
          setFailed("device");
        }
      })
      .catch(() => setFailed("device"));
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      observer?.disconnect();
      map.current?.remove();
      map.current = null;
      previewMarker.current = null;
      markers.current.clear();
      placedAt.current = null;
      setReady(false);
    };
  }, [attempt]);

  // The area is known after the map started (or the viewer chose another): the map moves to its centre, unless a place was asked for.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !area || placedAt.current === area.id) return;
    placedAt.current = area.id;
    if (props.focus) return;
    m.jumpTo({ center: [area.centre.lon, area.centre.lat], zoom: area.zoom });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, area?.id]);

  // One marker per stored point; the selected one stands out.
  useEffect(() => {
    if (!ready || !lib.current || !map.current) return;
    const keep = new Set(props.points.map((p) => p.id));
    for (const [id, marker] of markers.current) {
      if (!keep.has(id)) {
        marker.remove();
        markers.current.delete(id);
      }
    }
    for (const p of props.points) {
      let marker = markers.current.get(p.id);
      if (!marker) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = `marker${p.draft ? " draft" : ""}`;
        el.setAttribute("aria-label", p.label);
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          props.onSelect(p.id);
        });
        marker = new lib.current.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(map.current);
        markers.current.set(p.id, marker);
      }
      marker.setLngLat([p.lng, p.lat]);
      const el = marker.getElement() as HTMLElement;
      if (p.id === props.selectedId) el.setAttribute("aria-current", "true");
      else el.removeAttribute("aria-current");
    }
    const selected = props.points.find((p) => p.id === props.selectedId);
    if (selected) map.current.easeTo({ center: [selected.lng, selected.lat], duration: 0 });
  }, [ready, props.points, props.selectedId, props.onSelect]);

  useEffect(() => {
    if (!ready || !lib.current || !map.current) return;
    previewMarker.current?.remove();
    previewMarker.current = null;
    if (props.preview) {
      const el = document.createElement("div");
      el.className = "marker pin";
      el.setAttribute("aria-hidden", "true");
      previewMarker.current = new lib.current.Marker({ element: el }).setLngLat([props.preview.lng, props.preview.lat]).addTo(map.current);
      map.current.easeTo({ center: [props.preview.lng, props.preview.lat], duration: 0 });
    }
  }, [ready, props.preview]);

  useEffect(() => {
    if (map.current) map.current.getCanvas().style.cursor = props.picking ? "crosshair" : "";
  }, [props.picking, ready]);

  // The company's canvass statuses on the dots.
  useEffect(() => {
    const m = map.current;
    if (!m || !layersReady) return;
    canvassSet.current = setCanvassStatuses(m, props.canvass ?? {}, canvassSet.current);
  }, [layersReady, props.canvass]);

  // An opened building link: bring it into view at roof zoom, so a reload or a shared link lands on it.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !props.focus) return;
    m.easeTo({ center: [props.focus.lng, props.focus.lat], zoom: Math.max(m.getZoom(), 16), duration: 0 });
  }, [ready, props.focus?.lat, props.focus?.lng]);

  // The building dots: shown or hidden, and the selected one ringed.
  useEffect(() => {
    const m = map.current;
    if (!m || !layersReady) return;
    const stormShown = (props.storms?.reports.length ?? 0) > 0 || !!props.storms?.radar;
    setBuildingsVisible(m, layers.buildings, !stormShown);
    setSelectedBuilding(m, props.buildings?.selectedId ?? null);
  }, [layersReady, layers.buildings, props.buildings?.selectedId, props.storms?.reports, props.storms?.radar]);

  // The chosen storm day: reports and the radar grid, each shown or hidden.
  useEffect(() => {
    const m = map.current;
    if (!m || !layersReady) return;
    m.getSource(STORM_REPORTS)?.setData(reportFeatures(props.storms?.reports ?? []));
    m.getSource(STORM_RADAR)?.setData(props.storms?.radar ? radarCells(props.storms.radar) : { type: "FeatureCollection", features: [] });
    // A layer with nothing to show stays hidden, so its source's credit leaves the map's corner until a storm day is chosen.
    setStormVisible(m, { reports: layers.reports && (props.storms?.reports.length ?? 0) > 0, radar: layers.radar && !!props.storms?.radar });
  }, [layersReady, props.storms?.reports, props.storms?.radar, layers.reports, layers.radar]);

  // Full screen and back: the browser's full screen where it has one for a page element; otherwise the map fills the
  // window (iPhone Safari). Esc or the button returns; the canvas follows its box.
  useEffect(() => {
    const sync = () => setFull((f) => (document.fullscreenElement ? "screen" : f === "screen" ? "off" : f));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  useEffect(() => {
    if (full !== "window") return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setFull("off");
    document.addEventListener("keydown", esc);
    document.body.classList.add("map-filling-window");
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.classList.remove("map-filling-window");
    };
  }, [full]);
  const toggleFull = async () => {
    if (full === "screen") {
      await document.exitFullscreen?.().catch(() => {});
      setFull("off");
      return;
    }
    if (full === "window") {
      setFull("off");
      return;
    }
    const el = wrap.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
    try {
      if (el?.requestFullscreen) {
        await el.requestFullscreen();
        setFull("screen");
        return;
      }
    } catch {
      // Refused or unsupported: fill the window instead.
    }
    setFull("window");
  };

  // The aerial photo shows only while Aerial photo is picked; its flight date is asked for the place in view, again
  // after each move, and an answer for an earlier place is dropped (as B1.1 drops a late property).
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const show = () => m.setLayoutProperty(AERIAL_LAYER_ID, "visibility", aerial ? "visible" : "none");
    if (m.getLayer(AERIAL_LAYER_ID)) show();
    else m.once("style.load", show);
    if (!aerial) return;
    let asked = 0;
    let live: AbortController | null = null;
    const ask = () => {
      const turn = ++asked;
      live?.abort();
      live = new AbortController();
      const timeout = setTimeout(() => live?.abort(), 8000);
      setFlight({ status: "checking" });
      const { lat, lng } = m.getCenter();
      fetch(photoQueryUrl({ lat, lng }), { signal: live.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => {
          const read = body ? readPhotoAnswer(body) : null;
          if (turn === asked) setFlight(read ? { status: "known", flight: read } : { status: "unknown" });
        })
        .catch(() => {
          if (turn === asked) setFlight({ status: "unknown" });
        })
        .finally(() => clearTimeout(timeout));
    };
    ask();
    m.on("moveend", ask);
    return () => {
      asked++;
      live?.abort();
      m.off("moveend", ask);
    };
  }, [ready, aerial]);

  const fullLabel = full === "off" ? "Full screen" : "Exit full screen";
  return (
    <div ref={wrap} className={`map-wrap${full === "window" ? " fill-window" : ""}${full !== "off" ? " is-full" : ""}`}>
      <div ref={box} className="map" data-testid="map" />
      <div className="map-overlay">
        {ready && !failed ? (
          <div className="map-tools">
            <div className="map-mode" role="group" aria-label="Map view">
              <button type="button" aria-pressed={!aerial} onClick={() => setAerial(false)}>
                Street
              </button>
              <button type="button" aria-pressed={aerial} onClick={() => setAerial(true)}>
                Aerial photo
              </button>
            </div>
            {areas && areas.length >= 2 && area ? (
              <select className="map-tool" aria-label="Map area" data-testid="map-area" value={area.id} onChange={(e) => chooseCurrentArea(e.target.value)}>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            ) : null}
            <div className="map-layers">
              <button type="button" className="map-tool" aria-expanded={layersOpen} aria-controls="map-layers-menu" onClick={() => setLayersOpen((o) => !o)}>
                Layers
              </button>
              {layersOpen ? (
                <fieldset id="map-layers-menu" className="map-layers-menu">
                  <legend>Show on the map</legend>
                  <label className="check">
                    <input type="checkbox" checked={layers.buildings} onChange={(e) => setLayers({ ...layers, buildings: e.target.checked })} />
                    Building dots (residential)
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={layers.reports} onChange={(e) => setLayers({ ...layers, reports: e.target.checked })} />
                    Storm reports
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={layers.radar} onChange={(e) => setLayers({ ...layers, radar: e.target.checked })} />
                    Radar estimates
                  </label>
                </fieldset>
              ) : null}
            </div>
            <button type="button" className="map-tool" aria-pressed={full !== "off"} onClick={() => void toggleFull()}>
              {fullLabel}
            </button>
          </div>
        ) : null}
        {aerial && !failed ? <AerialCaption flight={flight} /> : null}
        {props.picking && !failed ? <p className="map-note">Tap the roof to place the pin.</p> : null}
      </div>
      {tileTrouble && !failed ? <p className="map-note caution">Some map tiles did not load. The pins and the property list still work.</p> : null}
      {props.children}
      {failed ? (
        <div className="map-down">
          <StatePanel
            kind="unavailable"
            title="Source unavailable"
            message="Map preview unavailable"
            actions={
              <>
                <button className="btn primary" type="button" onClick={() => setAttempt((a) => a + 1)}>
                  Retry
                </button>
                <button className="btn" type="button" onClick={() => props.onUseList?.()}>
                  Use property list
                </button>
              </>
            }
          >
            <p className="map-down-detail">
              {failed === "device"
                ? "The map could not start on this device. Type the pin's coordinates instead."
                : "The map did not load. The property list still works, and a pin's coordinates can be typed in."}
            </p>
          </StatePanel>
        </div>
      ) : null}
    </div>
  );
}
