import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router";

import { ApiError } from "../../lib/api";
import { useViewer } from "../../lib/viewer";
import { useOffice } from "../../shell/office-context";
import { Page, PageAfter } from "../../ui/generated/_pages/Maps";
import { parseHash, useMapsData } from "./client";
import { MapHost } from "./MapHost";
import type { MapFailure, MapsActions, MapsLayerKey, MapsState, MapsTab, StormPeriod, StormSize } from "./types";
import { mapsValues, mayCreateLead } from "./values";

// Maps (A41b): the live /maps page. The generated board (app/ui/generated/_pages/Maps.tsx) draws from the values builder (./values.ts) on the
// server's own answers (./client.ts); the production map (./MapHost.tsx, MapView) is portalled into the board's map box. The frame bag and the
// one popup manager come from the office layout through useOffice(), as Tools and the Dashboard read them. The page holds the UI state; nothing
// is stored in the browser. No part of this page calls, texts or mails anyone.

const FAILED = "Could not save. Check the connection and try again.";
const PIN_LATER = "A new lead from a pin needs the lead form, which is not built yet. Nothing was saved.";
const ONE_KIND = "At least one kind stays on.";

const START: MapsState = {
  tab: "props", query: "", selectedPropertyId: null, selectedBuildingId: null, stormDay: null,
  kinds: { Hail: true, Wind: true, Tornado: true }, period: "12 months", size: "Any size",
  layers: { dots: true, props: true, colour: false, reports: true, radar: true },
  reportId: null, pinMode: false, fullScreen: false, me: "unasked", popup: null, tagOpen: false, message: "", listOpen: false,
  mapFailure: null, aerial: false, now: null,
};

/** The popup the frame's manager has open, by the keys its `shp` carries. */
const POPUPS = [["PGLAYERS", "PG-LAYERS"], ["PGLOCATE", "PG-LOCATE"], ["PGREPORT", "PG-REPORT"], ["PGDAYDEF", "PG-DAYDEF"], ["PGCREDITS", "PG-CREDITS"]] as const;

/** A maps link at a point: only its two numbers go. No name, address or person is sent, and it is a link to open, never a call or a text. */
export function directionsUrl(at: { lat: number; lng: number }): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${at.lat},${at.lng}`;
}

export function MapsPage() {
  const { bag, m } = useOffice();
  const viewer = useViewer();
  const location = useLocation();
  const canLead = mayCreateLead(viewer);
  const [st, setSt] = useState<MapsState>(START);
  const patch = useCallback((p: Partial<MapsState> | ((s: MapsState) => Partial<MapsState>)) => setSt((s) => ({ ...s, ...(typeof p === "function" ? p(s) : p) })), []);
  const [focus, setFocus] = useState<{ lat: number; lng: number } | null>(null);
  const root = useRef<HTMLDivElement | null>(null);

  // The clock is read after mount only (the server and the first client render have none), then each minute.
  useEffect(() => {
    patch({ now: new Date() });
    const t = setInterval(() => patch({ now: new Date() }), 60_000);
    return () => clearInterval(t);
  }, [patch]);

  // The address of the page: #storms=<day>, #property=<id> and #building=<id>, read after mount and again when the hash changes (a notice link while already here).
  useEffect(() => {
    const h = parseHash(location.hash);
    if (h.stormDay) patch({ tab: "storms", stormDay: h.stormDay });
    if (h.propertyId) patch({ tab: "props", selectedPropertyId: h.propertyId, selectedBuildingId: null });
    if (h.buildingId) patch({ selectedBuildingId: h.buildingId, selectedPropertyId: null });
  }, [location.hash, patch]);

  const { data, radar, retry, unwatch, watch } = useMapsData({ stormDay: st.stormDay, buildingId: st.selectedBuildingId, period: st.period });

  // The popup the frame's manager has open is the page's `popup` (its anchor, Escape and outside click are the frame's).
  const open = POPUPS.find(([k]) => Boolean(bag.shp?.[k]))?.[1] ?? null;
  const state: MapsState = useMemo(() => ({ ...st, popup: open }), [st, open]);

  const say = (e: unknown) => patch({ message: e instanceof ApiError ? e.message : FAILED });

  const actions: MapsActions = {
    selectTab: (tab: MapsTab) => patch({ tab }),
    search: (query) => patch({ query }),
    openBuilding: (id) => patch({ selectedBuildingId: id, selectedPropertyId: null, tagOpen: false }),
    openProperty: (id) => {
      const p = data.properties.status === "ok" ? data.properties.data.find((x) => x.id === id) : undefined;
      patch({ selectedPropertyId: id, selectedBuildingId: null, tagOpen: false, query: "" });
      if (p && p.lat !== null && p.lng !== null) setFocus({ lat: p.lat, lng: p.lng });
    },
    closeDrawer: () => patch({ selectedBuildingId: null, selectedPropertyId: null, tagOpen: false }),
    watch: async (id) => { try { await watch(id); } catch (e) { say(e); } },
    unwatch: async (id) => { try { await unwatch(id); patch({ message: "" }); } catch (e) { say(e); } },
    chooseDay: (stormDay) => patch({ stormDay, reportId: null, message: "" }),
    toggleKind: (k) => patch((s) => {
      const next = { ...s.kinds, [k]: !s.kinds[k] };
      return Object.values(next).some(Boolean) ? { kinds: next, message: "" } : { message: ONE_KIND };
    }),
    setPeriod: (period: StormPeriod) => patch({ period, stormDay: null }),
    setSize: (size: StormSize) => patch({ size }),
    toggleLayer: (k: MapsLayerKey) => patch((s) => ({ layers: { ...s.layers, [k]: !s.layers[k] } })),
    openReport: (id) => { patch({ reportId: id }); m.open("PG-REPORT", null); },
    newLead: () => { if (canLead) patch((s) => ({ pinMode: !s.pinMode, message: "" })); },
    // The tap's point and nearest building arrive from the map; the lead form (A29) is not built, so nothing is filed and the page says so.
    placePin: () => patch({ pinMode: false, message: PIN_LATER }),
    cancelPin: () => patch({ pinMode: false }),
    toggleFullScreen: () => patch((s) => ({ fullScreen: !s.fullScreen })),
    locate: () => m.close(),
    open: (popup) => {
      if (popup === null) m.close();
      else if (!m.is(popup)) m.open(popup, document.activeElement);
    },
    toggleTagMenu: () => patch((s) => ({ tagOpen: !s.tagOpen })),
    changeTag: () => patch({ message: "Changing a permit tag is not available yet. Nothing was saved." }),
    retry: () => { patch({ mapFailure: null, message: "" }); retry(); },
    mapFailed: (reason: Exclude<MapFailure, null>) => patch({ mapFailure: reason }),
    directions: (at) => { window.open(directionsUrl(at), "_blank", "noopener,noreferrer"); },
  };

  const values = mapsValues(viewer, data, state, actions, bag);

  // The overlay of pin mode (the board's) must let the tap through to the map, which holds the point: found by its id, set by DOM after each draw.
  useLayoutEffect(() => {
    const lay = root.current?.querySelector<HTMLElement>("#pg-pinlay");
    if (lay) lay.style.pointerEvents = "none";
  });

  const credits = data.credits.status === "ok" ? data.credits.data : [];
  const props = data.properties.status === "ok" ? data.properties.data : [];
  const shown = new Set([st.selectedPropertyId]);
  if (data.watched.status === "ok") for (const a of [...data.watched.data.addresses, ...data.watched.data.unknownSize]) shown.add(a.propertyId);
  const points = props.filter((p) => shown.has(p.id) && p.lat !== null && p.lng !== null).map((p) => ({ id: p.id, lat: p.lat!, lng: p.lng!, label: p.address_line ?? "Address unknown", draft: p.location_source === "manual_pin" }));
  const reports = data.stormReports.status === "ok" && st.stormDay ? data.stormReports.data.reports : [];

  return (
    <>
      {/* data-sh-words: the page reads in the person's language through the word files (app/shell/words.ts). */}
      <div data-sh-words="" style={{ display: "contents" }} ref={root}>
        {Page(values)}
      </div>
      {PageAfter(values)}
      {!st.mapFailure ? (
        <MapHost
          onBuilding={(b) => { patch({ selectedBuildingId: b.id, selectedPropertyId: null, tagOpen: false }); setFocus({ lat: b.lat, lng: b.lng }); }}
          selectedBuildingId={st.selectedBuildingId}
          picking={canLead && st.pinMode}
          onPick={actions.placePin}
          layers={st.layers}
          aerial={st.aerial}
          reports={reports}
          onReport={actions.openReport}
          focus={focus}
          credits={credits}
          onFail={actions.mapFailed}
          points={points}
          onPoint={actions.openProperty}
          radar={radar.status === "ok" ? radar.data : null}
        />
      ) : null}
    </>
  );
}
