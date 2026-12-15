import { useCallback, useEffect, useState } from "react";

import { api, ApiError } from "../../lib/api";
import { t } from "./words";

// Settings, Areas: "Area data sources" (A60d, docs/briefs/a60d-montana-public-data.md, the UI bullet). Live only, for the Owner/Admin
// (city.refresh; the API enforces it). A person starts every refresh: nothing here runs on a timer except a read of the status while a run is
// running. Unknown is not zero: a layer never read shows "Not read yet", never 0.

/** The regions whose layers come from a named-field source (server/public-sources.ts PUBLIC_SOURCES; tests/unit/a60d-area-sources.test.ts keeps the two equal). */
export const NAMED_REGIONS: readonly string[] = ["us-mt-missoula"];
/** The region the City's own stores serve (server/city-data.ts CITY_REGION): refreshed from Data sources, not here. */
export const SIOUX_FALLS_REGION = "us-sd-sioux-falls";
export const LAYERS = [
  { key: "parcels", label: "Parcels" },
  { key: "permits", label: "Roofing permits" },
] as const;
export type Layer = (typeof LAYERS)[number]["key"];

export interface LayerStatus {
  store: { dataAsOf: string | null; rowCount: number | null; storedRows: number | null } | null;
  lastRun: { id: string; state: "running" | "done" | "failed"; rowsNew: number; rowsChanged: number; failure: string | null } | null;
  message: string | null;
}
export type RegionStatus = Partial<Record<Layer, LayerStatus>>;

/** The stored rows of a layer: the count, or null when nothing was ever read. */
export const storedRowsOf = (s: LayerStatus | undefined): number | null => s?.store?.storedRows ?? s?.store?.rowCount ?? null;
/** True while any layer of the region has a run in flight. */
export const isRunning = (s: RegionStatus | undefined): boolean => LAYERS.some((l) => s?.[l.key]?.lastRun?.state === "running");

/** Resume is offered for a failed run and for a running one: after a server restart a row stays running with nothing driving it, and the server answers 409 "still running" when it is being driven. */
export const canResume = (state: "running" | "done" | "failed" | undefined): boolean => state === "failed" || state === "running";

const message = (e: unknown) => (e instanceof ApiError ? e.message : "Could not reach the server. Try again.");

interface AreaRef {
  id: string;
  name: string;
  dataRegionKey?: string | null;
}

export function AreaSourcesPane({ online }: { online: boolean }) {
  const [areas, setAreas] = useState<AreaRef[]>([]);
  useEffect(() => {
    api<{ areas: AreaRef[] }>("GET", "/api/areas").then((r) => setAreas(r.areas), () => setAreas([]));
  }, []);
  const regions = [...new Set(areas.map((a) => a.dataRegionKey).filter((k): k is string => !!k && NAMED_REGIONS.includes(k)))];
  const sioux = areas.filter((a) => a.dataRegionKey === SIOUX_FALLS_REGION);
  const [status, setStatus] = useState<Record<string, RegionStatus>>({});
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  const key = regions.join(",");

  const read = useCallback(async () => {
    for (const r of key ? key.split(",") : []) {
      try {
        const s = await api<RegionStatus>("GET", `/api/city/status?region=${encodeURIComponent(r)}`);
        setStatus((o) => ({ ...o, [r]: s }));
      } catch {
        // keep what is drawn; the next read tries again
      }
    }
  }, [key]);
  useEffect(() => {
    void read();
  }, [read]);

  // A run the server is driving: read the status again every 2.5 s until it finishes. A read only; nothing here starts a run.
  const running = Object.values(status).some(isRunning);
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => void read().then(() => setTick((n) => n + 1)), 2500);
    return () => clearTimeout(t);
  }, [running, tick, read]);

  const press = (region: string, layer: Layer) => {
    setErr("");
    api("POST", "/api/city/refresh", { layer, region }).then(read, (e) => {
      setErr(message(e));
      void read();
    });
  };
  const resume = (id: string) => {
    setErr("");
    api("POST", `/api/city/refresh/${id}/resume`).then(read, (e) => {
      setErr(message(e));
      void read();
    });
  };

  // An area whose region has no public-data source, or that has no region at all, says so plainly (A60e).
  const without = areas.filter((a) => !a.dataRegionKey || !(NAMED_REGIONS.includes(a.dataRegionKey) || a.dataRegionKey === SIOUX_FALLS_REGION));
  if (!regions.length && !sioux.length && !without.length) return null;
  return (
    <section data-testid="settings-area-sources" aria-label="Area data sources">
      <h3 className="kit-h3">Area data sources</h3>
      {err ? <p className="pg-warn" role="alert" data-testid="settings-area-sources-error" data-sh-nw>{err}</p> : null}
      {sioux.length ? <p className="kit-p kit-muted" data-testid="area-sources-sioux-falls">Sioux Falls City data refreshes from Data sources.</p> : null}
      {without.map((a) => (
        <p key={a.id} className="kit-p kit-muted" data-testid="area-sources-none" data-area={a.name}>
          <b data-sh-nw>{a.name}</b>: {a.dataRegionKey ? null : <span>{t("This area has no data region yet.")}</span>}{a.dataRegionKey ? null : " "}<span>{t("No data sources yet for this area")}</span>
        </p>
      ))}
      {regions.map((region) => {
        const names = areas.filter((a) => a.dataRegionKey === region).map((a) => a.name).join(", ");
        const st = status[region];
        return (
          <div key={region} data-region={region}>
            <p className="kit-p"><b data-sh-nw>{names}</b></p>
            <ul className="pg-rows">
              {LAYERS.map((l) => {
                const s = st?.[l.key];
                const run = s?.lastRun ?? null;
                const rows = storedRowsOf(s);
                const asOf = s?.store?.dataAsOf ?? null;
                return (
                  <li key={l.key} data-layer={l.key}>
                    <div className="pg-rl">
                      <span className="pg-rn"><b>{l.label}</b></span>
                      <span className="pg-rv" data-sh-nw>{rows === null ? "unknown" : rows}</span>
                    </div>
                    <p className="kit-p kit-muted">{asOf ? <>Data as of <span data-sh-nw>{asOf}</span></> : "Not read yet"}</p>
                    {run?.state === "running" ? <p className="kit-p kit-muted">Running…</p> : null}
                    {run?.state === "done" ? <p className="kit-p kit-muted">Last refresh finished.</p> : null}
                    {run?.state === "failed" ? <p className="pg-warn" role="alert">Last refresh failed. <span data-sh-nw>{run.failure ?? ""}</span></p> : null}
                    <div className="kit-row">
                      <button type="button" className="kit-act sv-f" aria-label={`Refresh ${l.label} for ${names}`} disabled={!online || run?.state === "running"} onClick={() => press(region, l.key)}>Refresh</button>
                      {run && canResume(run.state) ? (
                        <button type="button" className="kit-act sv-f" aria-label={`Resume ${l.label} for ${names}`} disabled={!online} onClick={() => resume(run.id)}>Resume</button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {regions.length ? (
        <>
          <p className="kit-p kit-muted">Montana State Library, Department of Revenue (parcels). City of Missoula (permits).</p>
          <p className="kit-p kit-muted">Owner names on record are shown to the Owner, an Admin, the Project manager and Sales. No phone number or email address is taken.</p>
          <p className="kit-p kit-muted">Mailing: off for Montana rows until Carson and counsel answer (Montana law, MCA 2-6-1017).</p>
        </>
      ) : null}
    </section>
  );
}
