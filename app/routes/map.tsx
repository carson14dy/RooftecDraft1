import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { Icon } from "../components/Icon";
import { MapView, type MapPoint } from "../components/MapView";
import { NewLeadForm } from "../components/NewLeadForm";
import { PageHead } from "../components/PageHead";
import { addressOf, PropertyPanel } from "../components/PropertyPanel";
import { Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";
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
  location_source?: string;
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
            <button className="btn" type="button" onClick={() => setParams({ new: "1" })}>New lead</button>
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
      <div className={`map-grid${creating ? " creating" : ""}`}>
        <section className="map-results" aria-label="Properties">
          {creating ? (
            <div className="panel">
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
            </div>
          ) : (
            <div className="panel results-panel">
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
    </main>
  );
}
