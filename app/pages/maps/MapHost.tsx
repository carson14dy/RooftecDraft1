// Maps (A41b): the production map host. Mount spec: types.ts, MapHostMount. It draws app/components/MapView.tsx (unedited) through a
// portal into the board's div#kit-map, and covers the design's sample art with an opaque box. The sample build keeps the design's KitMap.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { MapView } from "../../components/MapView";
import type { ReportPoint } from "../../map/layers";
import type { MapFailure, MapHostExtras, MapHostProps, StormReportRow } from "./types";

export type { MapHostExtras };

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
    onSelect: (id) => props.onPoint?.(id),
    // No pin placement on /maps (review round 1): MapView never picks a point.
    picking: false,
    onPick: () => {},
    preview: null,
    buildings: { selectedId: props.selectedBuildingId, onSelect: (b) => props.onBuilding(b) },
    storms: { reports, radar: props.layers.radar ? (props.radar ?? null) : null, onSelectReport: (id) => props.onReport(id) },
    focus: props.focus,
    ...(props.canvass ? { canvass: props.canvass } : {}),
    ...(props.onView ? { onView: props.onView } : {}),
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

/**
 * The credit lines, word for word from the page, inside the map area: each distinct line once, joined with " · ", in one compact strip along the bottom
 * (two lines tall; the whole strip opens on hover or focus) that is itself the link to /maps/credits. MapView's own attribution control is hidden in
 * HOST_CSS, so this is the one credit area: every line the control shows is one of these lines.
 */
export function HostCredits({ credits }: { credits: MapHostProps["credits"] }): ReactNode {
  const lines = credits.map((c) => c.credit).filter((c, i, all) => all.indexOf(c) === i);
  if (lines.length === 0) return null;
  return (
    <a href="/maps/credits" className="pg-mapcredits" style={{ position: "absolute", left: 0, bottom: 0, zIndex: 2, maxWidth: "calc(100% - 52px)" }}>
      {lines.map((c, i) => (
        <span key={c}>
          {i > 0 ? " · " : ""}
          {c}
        </span>
      ))}
    </a>
  );
}

/**
 * The look of MapView's own controls in this page. MapView's sheet (app/styles/old/map.css) belongs to the old screens and is not loaded in the
 * office layout, and the page's own sheet is frozen: the few rules the map needs are here, scoped to the host, in the kit's own colours.
 */
export const HOST_CSS = `
.pg-maphost .map-wrap{position:absolute;inset:0}
.pg-maphost .map-wrap>.map{position:absolute;inset:0}
.pg-maphost .map-wrap.fill-window{position:fixed;inset:0;z-index:50;background:var(--white)}
.pg-maphost .map-overlay{position:absolute;left:10px;top:10px;right:60px;z-index:2;display:flex;flex-direction:column;align-items:flex-start;gap:8px;pointer-events:none}
.pg-maphost .map-overlay>*{pointer-events:auto}
.pg-maphost .map-tools{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px}
.pg-maphost .map-mode{display:inline-flex;padding:2px;gap:2px;border-radius:10px;background:rgba(255,255,255,.96)}
.pg-maphost .map-mode button,.pg-maphost .map-tool{min-width:32px;min-height:32px;padding:0 10px;border:0;border-radius:8px;font:inherit;font-size:13px;font-weight:600;color:var(--ink);cursor:pointer}
.pg-maphost .map-mode button{background:transparent}
.pg-maphost .map-tool{background:rgba(255,255,255,.96)}
.pg-maphost .map-mode button[aria-pressed="true"],.pg-maphost .map-tool[aria-pressed="true"]{background:var(--ink);color:var(--white)}
.pg-maphost .map-layers{position:relative}
.pg-maphost .map-layers-menu{position:absolute;left:0;top:100%;margin:4px 0 0;padding:6px 10px;border:1px solid var(--line);border-radius:10px;background:var(--white);font-size:13px;white-space:nowrap}
.pg-maphost .map-layers-menu legend{padding:0 4px;font-size:12px;color:var(--muted)}
.pg-maphost .map-layers-menu .check{display:flex;align-items:center;gap:6px;min-height:32px}
.pg-maphost .map-caption,.pg-maphost .map-note{max-width:440px;margin:0;padding:6px 10px;border-radius:8px;background:rgba(255,255,255,.96);font-size:12px;line-height:1.35;color:var(--ink)}
.pg-maphost .map-note.caution{position:absolute;left:10px;bottom:34px}
.pg-maphost .maplibregl-ctrl-attrib{display:none}
.pg-maphost .pg-mapcredits{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden;box-sizing:border-box;padding:2px 6px;background:var(--well);color:var(--muted);font-size:11px;line-height:1.3;text-decoration:none;pointer-events:auto}
.pg-maphost .pg-mapcredits:hover,.pg-maphost .pg-mapcredits:focus-visible{display:block;-webkit-line-clamp:unset;line-clamp:unset;max-height:60%;overflow:auto;color:var(--ink);text-decoration:underline}
.pg-maphost .marker{position:relative;display:grid;place-items:center;width:32px;height:32px;padding:0;border:0;background:transparent;cursor:pointer}
.pg-maphost .marker::before{content:"";width:16px;height:16px;border-radius:50%;background:var(--navy-2);border:3px solid var(--white);box-shadow:0 0 0 1px var(--line-2)}
.pg-maphost .marker.draft::before{border-style:dashed}
.pg-maphost .marker.pin::before{background:var(--alert-ink)}
.pg-maphost .marker[aria-current="true"]::before{box-shadow:0 0 0 3px var(--selection)}
`;

export function HostBody(props: MapHostProps & MapHostExtras): ReactNode {
  return (
    <div className="pg-maphost" data-testid="maphost" style={HOST_STYLE}>
      <style>{HOST_CSS}</style>
      <MapView {...mapViewProps(props)} />
      <HostCredits credits={props.credits} />
    </div>
  );
}

type Watcher = { observe(n: Node, o: MutationObserverInit): void; disconnect(): void };
const makeWatcher = (cb: () => void): Watcher => new MutationObserver(cb);

/**
 * Follows the board's box: calls `onBox` with the element now holding the id (null when none), at once and after every change to the page.
 * The board may draw `#kit-map` again (a new element) while MapHost stays mounted; the portal then moves to the new box. Returns the stop function.
 */
export function trackBox(doc: Pick<Document, "getElementById"> & { body: Node }, onBox: (box: HTMLElement | null) => void, make: (cb: () => void) => Watcher = makeWatcher): () => void {
  let last: HTMLElement | null | undefined;
  const look = () => {
    const now = findHostBox(doc);
    if (now !== last) { last = now; onBox(now); }
  };
  const watcher = make(look);
  watcher.observe(doc.body, { childList: true, subtree: true });
  look();
  return () => watcher.disconnect();
}

/**
 * Takes the box's other children (the design's sample art, its Street/Aerial and zoom buttons) out of the layout while the host is there, including any the
 * board adds later, and returns the function that puts every one back as it was.
 */
export function hideUnder(box: HTMLElement, make: (cb: () => void) => Watcher = makeWatcher): () => void {
  const was = new Map<HTMLElement, string>();
  const sweep = () => {
    for (const c of Array.from(box.children)) {
      const n = c as HTMLElement;
      if (n.style && !n.classList.contains("pg-maphost") && !was.has(n)) { was.set(n, n.style.display); n.style.display = "none"; }
    }
  };
  const watcher = make(sweep);
  watcher.observe(box, { childList: true });
  sweep();
  return () => {
    watcher.disconnect();
    for (const [n, d] of was) n.style.display = d;
    was.clear();
  };
}

export function MapHost(props: MapHostProps & MapHostExtras): ReactNode {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const latest = useRef(props.onFail);
  latest.current = props.onFail;

  // After mount: the server and the first client render match (nothing), then the box is found, and found again if the board draws it again.
  useEffect(() => {
    let seen = false;
    return trackBox(document, (b) => {
      if (b === null && !seen) latest.current("device");
      seen = seen || b !== null;
      setBox(b);
    });
  }, []);

  useEffect(() => {
    if (!box) return;
    return watchForFailure(box, (r) => latest.current(r));
  }, [box]);

  // Under the cover the design's sample art and its Street/Aerial and zoom buttons stay in the page: the buttons sit above the host in the stacking order,
  // so they are taken out of the layout (no sight, no focus, no reading) while the host is there, and put back when it goes.
  useEffect(() => {
    if (!box) return;
    return hideUnder(box);
  }, [box]);

  if (!box) return null;
  return createPortal(<HostBody {...props} />, box);
}
