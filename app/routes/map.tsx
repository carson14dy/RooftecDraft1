import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import { MapView, type MapPoint } from "../components/MapView";
import { NewLeadForm } from "../components/NewLeadForm";
import { addressOf, PropertyPanel } from "../components/PropertyPanel";
import { Shell } from "../components/Shell";
import { api } from "../lib/api";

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
}

/**
 * The map workspace (T6). The selected property lives in the address bar (?property=…), so it survives a
 * reload; ?new=1 opens the new-lead form.
 */
export default function MapPage() {
  return <Shell where="Map and properties">{(me) => <Workspace userId={me.userId} />}</Shell>;
}

function Workspace({ userId }: { userId: string }) {
  const [params, setParams] = useSearchParams();
  const selected = params.get("property");
  const creating = params.get("new") === "1";
  const [list, setList] = useState<ListedProperty[]>([]);
  const [picking, setPicking] = useState(false);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [preview, setPreview] = useState<{ lat: number; lng: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(() => {
    api<ListedProperty[]>("GET", "/api/properties").then(setList).catch(() => setList([]));
  }, []);
  useEffect(load, [load]);

  const select = useCallback(
    (id: string) => {
      setMessage(null);
      setParams({ property: id });
    },
    [setParams],
  );

  const points: MapPoint[] = useMemo(
    () =>
      list
        .filter((p) => p.lat !== null && p.lng !== null)
        .map((p) => ({ id: p.id, lat: Number(p.lat), lng: Number(p.lng), label: addressOf(p), draft: p.location_label === "draft" })),
    [list],
  );

  return (
    <div className="workspace">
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
      />
      <aside className="side" aria-label="Properties">
        {creating ? (
          <NewLeadForm
            userId={userId}
            pin={pin}
            picking={picking}
            setPicking={setPicking}
            setPreview={setPreview}
            onCancel={() => setParams({})}
            onDone={(propertyId, msg) => {
              setPin(null);
              load();
              setParams({ property: propertyId });
              setMessage(msg);
            }}
          />
        ) : (
          <>
            <div className="title-row">
              <h2 className="rail-head" style={{ margin: 0 }}>{list.length} properties</h2>
              <button className="btn primary" type="button" onClick={() => setParams({ new: "1" })}>New lead</button>
            </div>
            {message ? <p className="ok-note" role="status">{message}</p> : null}
            {selected ? (
              <PropertyPanel key={selected} id={selected} />
            ) : list.length ? (
              <p className="muted">Pick a property on the map or in the list.</p>
            ) : (
              <div className="empty">
                <b>No properties yet</b>
                <span>New lead adds the first one. An address search or a pin on the map both work.</span>
              </div>
            )}
            <nav aria-label="Property list" className="stack" style={{ gap: 4 }}>
              {list.map((p) => (
                <button key={p.id} type="button" className="list-item" aria-current={p.id === selected ? "true" : undefined} onClick={() => select(p.id)}>
                  <b>{addressOf(p)}</b>
                  <span>{p.open_projects} open</span>
                </button>
              ))}
            </nav>
          </>
        )}
      </aside>
    </div>
  );
}
