import "maplibre-gl/dist/maplibre-gl.css";

// MapLibre 6 runs its tile work in a module worker; the build emits it as an asset and MapLibre is told where.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { StatePanel } from "./StatePanel";

/**
 * The map (Dec. 3): MapLibre with OpenFreeMap streets. The style carries the OpenStreetMap and OpenMapTiles
 * attribution, which MapLibre shows in its corner (§18). No imagery, tracing or extraction here.
 * MapLibre loads only in the browser. If WebGL is missing, the screen says so and pins can be typed in.
 */
export const MAP_STYLE = "https://tiles.openfreemap.org/styles/positron";
const SIOUX_FALLS: [number, number] = [-96.73, 43.545];

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  label: string;
  draft: boolean;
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
  onPick.current = props.onPick;
  picking.current = props.picking;

  useEffect(() => {
    let disposed = false;
    let loaded = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let observer: ResizeObserver | undefined;
    setFailed(null);
    setTileTrouble(false);
    import("maplibre-gl")
      .then((m) => {
        if (disposed || !box.current) return;
        const maplibre = (m as any).default ?? m;
        maplibre.setWorkerUrl(workerUrl);
        lib.current = maplibre;
        try {
          const instance = new maplibre.Map({ container: box.current, style: MAP_STYLE, center: SIOUX_FALLS, zoom: 11.5 });
          instance.addControl(new maplibre.NavigationControl({ showCompass: false }), "bottom-right");
          instance.on("click", (e: any) => {
            if (picking.current) onPick.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
          });
          // The style is the map's source: if it does not come (blocked, down, offline), the page says so and the
          // list stays usable. Tiles that fail later leave the pins and the list working, with a note.
          instance.on("load", () => {
            loaded = true;
            if (timer) clearTimeout(timer);
          });
          instance.on("error", (e: any) => {
            if (disposed) return;
            if (!loaded) setFailed("style");
            else if (e?.sourceId) setTileTrouble(true);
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

  return (
    <div className="map-wrap">
      <div ref={box} className="map" data-testid="map" />
      {props.picking && !failed ? <p className="map-note">Tap the roof to place the pin.</p> : null}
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
