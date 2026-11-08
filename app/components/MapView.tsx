import "maplibre-gl/dist/maplibre-gl.css";

// MapLibre 6 runs its tile work in a module worker; the build emits it as an asset and MapLibre is told where.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { AERIAL_LAYER_ID, flightWords, photoQueryUrl, readPhotoAnswer, type PhotoFlight } from "../map/aerial";
import { StatePanel } from "./StatePanel";

/**
 * The map (Dec. 3): MapLibre with OpenFreeMap streets, in Rooftec's own style (app/map/rooftec-style.ts, built on
 * OpenFreeMap's Liberty). OpenFreeMap's tiles carry the OpenStreetMap and OpenMapTiles attribution, which MapLibre
 * shows in its corner (§18).
 * The Aerial photo view (app/map/aerial.ts) shows USDA NAIP 2023 for viewing only, with its flight date for the place
 * in view and a reminder to check the building (Dec. 3). Nothing is traced, measured or stored from it.
 * MapLibre and the style load only in the browser. If WebGL is missing, or the tile source cannot be reached, the
 * screen says so and the property list and typed pins keep working.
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
}) {
  const box = useRef<HTMLDivElement>(null);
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
  onPick.current = props.onPick;
  picking.current = props.picking;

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
          const instance = new maplibre.Map({ container: box.current, style: withAerial(rooftecStreetStyle()), center: SIOUX_FALLS, zoom: 11.5 });
          instance.addControl(new maplibre.NavigationControl({ showCompass: false }), "bottom-right");
          instance.on("click", (e: any) => {
            if (picking.current) onPick.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
          });
          // The style is built in; its tile source is the map's source. If that source cannot be reached (blocked,
          // down, offline) or WebGL is missing, the page says so and the list stays usable. Tiles that fail later
          // leave the pins and the list working, with a note. Sprite and font errors never take the map down.
          instance.on("load", () => {
            loaded = true;
            if (timer) clearTimeout(timer);
          });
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
      setReady(false);
    };
  }, [attempt]);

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

  return (
    <div className="map-wrap">
      <div ref={box} className="map" data-testid="map" />
      <div className="map-overlay">
        {ready && !failed ? (
          <div className="map-mode" role="group" aria-label="Map view">
            <button type="button" aria-pressed={!aerial} onClick={() => setAerial(false)}>
              Street
            </button>
            <button type="button" aria-pressed={aerial} onClick={() => setAerial(true)}>
              Aerial photo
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
