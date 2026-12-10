// Maps (A41b): the production map host. Mount spec: types.ts, MapHostMount. It draws app/components/MapView.tsx (unedited) through a
// portal into the board's div#kit-map, and covers the design's sample art with an opaque box. The sample build keeps the design's KitMap.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { MapView, type MapPoint } from "../../components/MapView";
import type { RadarGrid, ReportPoint } from "../../map/layers";
import type { MapFailure, MapHostProps, StormReportRow } from "./types";

/**
 * What the contract lacks (reported, not edited into types.ts): the watched addresses' points, and the radar grid. Both are optional, so a
 * page that passes only MapHostProps still works: nothing is drawn for them.
 */
export interface MapHostExtras {
  /** The watched addresses (and, with layers.props, the company's property points), drawn as MapView's markers. */
  points?: readonly MapPoint[];
  radar?: RadarGrid | null;
}

export const HOST_BOX_ID = "kit-map";

export const HOST_STYLE = { position: "absolute", inset: 0, zIndex: 1, background: "var(--well)" } as const;

export function reportPoint(r: StormReportRow): ReportPoint {
  return { id: r.id, kind: r.kind, lat: r.lat, lon: r.lon, magnitude: r.magnitude, fScale: r.fScale, occurredAt: r.occurredAt, place: r.place, preliminary: r.preliminary };
}

/** MapHostProps (and extras) as MapView's props. A tap handler reaches the page; nothing here opens tel:, sms: or mailto:. */
export function mapViewProps(props: MapHostProps & MapHostExtras): Parameters<typeof MapView>[0] {
  const reports = props.layers.reports ? props.reports.map(reportPoint) : [];
  return {
    points: props.layers.props && props.points ? [...props.points] : [],
    selectedId: null,
    onSelect: () => {},
    picking: props.picking,
    // The nearest building within a finger's width is not known to MapView's pick: null (the page treats it as none).
    onPick: (at) => props.onPick({ lat: at.lat, lng: at.lng, buildingId: null }),
    preview: null,
    buildings: { selectedId: props.selectedBuildingId, onSelect: (b) => props.onBuilding(b) },
    storms: { reports, radar: props.layers.radar ? (props.radar ?? null) : null, onSelectReport: (id) => props.onReport(id) },
    focus: props.focus,
  };
}

/** The board's box, or null when the board is not drawing it. */
export function findHostBox(doc: Pick<Document, "getElementById">): HTMLElement | null {
  return doc.getElementById(HOST_BOX_ID);
}

/**
 * MapView shows its own "map down" panel when MapLibre cannot start; the host reports that to the page (which shows pgMapDown) instead.
 * Watches the container for it; returns the stop function.
 */
export function watchForFailure(
  box: Pick<HTMLElement, "querySelector">,
  onFail: (reason: Exclude<MapFailure, null>) => void,
  make: (cb: () => void) => { observe(n: Node, o: MutationObserverInit): void; disconnect(): void } = (cb) => new MutationObserver(cb),
): () => void {
  let done = false;
  const look = () => {
    if (done) return;
    const down = box.querySelector(".map-down");
    if (!down) return;
    done = true;
    const text = box.querySelector(".map-down-detail")?.textContent ?? "";
    onFail(/could not start on this device/i.test(text) ? "device" : "style");
  };
  const watcher = make(look);
  watcher.observe(box as unknown as Node, { childList: true, subtree: true });
  look();
  return () => {
    done = true;
    watcher.disconnect();
  };
}

/** The credit lines, word for word from the page, inside the map area, as one link to /maps/credits. */
export function HostCredits({ credits }: { credits: MapHostProps["credits"] }): ReactNode {
  if (credits.length === 0) return null;
  return (
    <a href="/maps/credits" className="pg-mapcredits" style={{ position: "absolute", left: 0, bottom: 0, zIndex: 2, maxWidth: "70%", fontSize: 11, lineHeight: 1.3, padding: "2px 6px", background: "var(--well)", color: "inherit", pointerEvents: "auto" }}>
      {credits.map((c) => (
        <span key={c.id} style={{ display: "block" }}>
          {c.credit}
        </span>
      ))}
    </a>
  );
}

export function HostBody(props: MapHostProps & MapHostExtras): ReactNode {
  return (
    <div className="pg-maphost" data-testid="maphost" style={HOST_STYLE}>
      <MapView {...mapViewProps(props)} />
      <HostCredits credits={props.credits} />
    </div>
  );
}

export function MapHost(props: MapHostProps & MapHostExtras): ReactNode {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const latest = useRef(props.onFail);
  latest.current = props.onFail;
  const onFail = (reason: Exclude<MapFailure, null>) => latest.current(reason);

  // After mount: the server and the first client render match (nothing), then the box is found.
  useEffect(() => {
    const found = findHostBox(document);
    if (!found) {
      onFail("device");
      return;
    }
    setBox(found);
    return () => setBox(null);
  }, []);

  useEffect(() => {
    if (!box) return;
    return watchForFailure(box, (r) => latest.current(r));
  }, [box]);

  if (!box) return null;
  return createPortal(<HostBody {...props} />, box);
}
