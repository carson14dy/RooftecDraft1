import "maplibre-gl/dist/maplibre-gl.css";

// MapLibre 6 runs its tile work in a module worker; the build emits it as an asset and MapLibre is told where.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

import { useEffect, useRef, useState } from "react";

/**
 * The map (Dec. 3): MapLibre with OpenFreeMap streets, in Rooftec's own style (app/map/rooftec-style.ts, built on
 * OpenFreeMap's Liberty). OpenFreeMap's tiles carry the OpenStreetMap and OpenMapTiles attribution, which MapLibre
 * shows in its corner (§18). No imagery, tracing or extraction here.
 * MapLibre and the style load only in the browser. If WebGL is missing, the screen says so and pins can be typed in.
 */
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
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const lib = useRef<any>(null);
  const markers = useRef(new Map<string, any>());
  const previewMarker = useRef<any>(null);
  const onPick = useRef(props.onPick);
  const picking = useRef(props.picking);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  onPick.current = props.onPick;
  picking.current = props.picking;

  useEffect(() => {
    let disposed = false;
    Promise.all([import("maplibre-gl"), import("../map/rooftec-style")])
      .then(([m, { rooftecStreetStyle }]) => {
        if (disposed || !box.current) return;
        const maplibre = (m as any).default ?? m;
        maplibre.setWorkerUrl(workerUrl);
        lib.current = maplibre;
        try {
          const instance = new maplibre.Map({ container: box.current, style: rooftecStreetStyle(), center: SIOUX_FALLS, zoom: 11.5 });
          instance.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
          instance.on("click", (e: any) => {
            if (picking.current) onPick.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
          });
          map.current = instance;
          setReady(true);
        } catch {
          setFailed(true);
        }
      })
      .catch(() => setFailed(true));
    return () => {
      disposed = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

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
      {failed ? <p className="map-note">The map could not start on this device. Type the pin's coordinates instead.</p> : null}
      {props.picking && !failed ? <p className="map-note">Tap the roof to place the pin.</p> : null}
    </div>
  );
}
