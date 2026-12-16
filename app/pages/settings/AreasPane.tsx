import { useCallback, useEffect, useState } from "react";

import { AcknowledgeWarnings } from "../../kit/AcknowledgeWarnings";
import { acknowledgeRequired, withAcknowledged, type WarningView } from "../../lib/acknowledge";
import { api, ApiError } from "../../lib/api";
import { resetAreas } from "../../shell/current-area";
import { StormImport } from "./StormImport";

// Settings, Areas (A60a, docs/briefs/a60a-areas-foundation.md): the company's service areas, for the Owner/Admin only (area.manage; the API
// enforces it, and values.ts never lists the pane for another role). The design has no such pane, so it is built from the kit's own classes.
// A null rule set is unknown (invariant 6): it reads "unknown", never a blank or a default.

/** One area as GET /api/areas answers the Owner/Admin (server/areas.ts: AreaView and its rowCount). */
export interface AreaItem {
  id: string;
  name: string;
  state: string;
  timeZone: string;
  centre: { lon: number; lat: number };
  zoom: number;
  bbox: [number, number, number, number];
  isDefault: boolean;
  ruleSetKey: string | null;
  dataRegionKey?: string | null;
  revision: number;
  rowCount?: number;
}

const FIELDS = ["name", "state", "timeZone", "lon", "lat", "zoom", "west", "south", "east", "north"] as const;
type Field = (typeof FIELDS)[number];
type Form = Record<Field, string>;
const LABELS: Record<Field, string> = { name: "Name", state: "State", timeZone: "Time zone", lon: "Longitude", lat: "Latitude", zoom: "Zoom", west: "West", south: "South", east: "East", north: "North" };
const BLANK: Form = { name: "", state: "", timeZone: "", lon: "", lat: "", zoom: "", west: "", south: "", east: "", north: "" };
const formOf = (a: AreaItem): Form => ({ name: a.name, state: a.state, timeZone: a.timeZone, lon: String(a.centre.lon), lat: String(a.centre.lat), zoom: String(a.zoom), west: String(a.bbox[0]), south: String(a.bbox[1]), east: String(a.bbox[2]), north: String(a.bbox[3]) });

/** Delete is offered on every area while the company has another one: the default and an area with records warn first (409 acknowledge_required), the only area is kept. */
export const offersDelete = (areaCount: number): boolean => areaCount > 1;

const message = (e: unknown) => (e instanceof ApiError ? e.message : "Could not save. Check the connection and try again.");

/** The request body for a form, or the first field that is not a number. */
function bodyOf(f: Form): { body: Record<string, unknown> } | { bad: Field } {
  const n = (k: Field) => (f[k].trim() === "" ? Number.NaN : Number(f[k]));
  for (const k of ["lon", "lat", "zoom", "west", "south", "east", "north"] as const) if (Number.isNaN(n(k))) return { bad: k };
  return { body: { name: f.name.trim(), state: f.state.trim(), timeZone: f.timeZone.trim(), centre: { lon: n("lon"), lat: n("lat") }, zoom: n("zoom"), bbox: [n("west"), n("south"), n("east"), n("north")] } };
}

export function AreasPane({ online, toast }: { online: boolean; toast: (text: string) => void }) {
  const [areas, setAreas] = useState<AreaItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  /** null: no form; "new": adding; an id: editing that area. */
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(BLANK);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  /** A save or delete the server asked to acknowledge: the warnings show with an Acknowledge button, which sends the same request again. */
  const [ask, setAsk] = useState<{ warnings: WarningView[]; resend: (fingerprint: string) => void } | null>(null);

  const load = useCallback(async () => {
    try {
      setAreas((await api<{ areas: AreaItem[] }>("GET", "/api/areas")).areas);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const open = (a: AreaItem | null) => {
    setEditing(a ? a.id : "new");
    setForm(a ? formOf(a) : BLANK);
    setErr("");
  };
  const close = () => {
    setEditing(null);
    setAsk(null);
    setErr("");
  };

  const save = async (fingerprints: readonly string[] = []) => {
    if (busy || !online || !editing) return;
    const out = bodyOf(form);
    if ("bad" in out) return setErr(`${LABELS[out.bad]} is a number.`);
    setBusy(true);
    setErr("");
    try {
      if (editing === "new") await api("POST", "/api/areas", out.body);
      else await api("PATCH", `/api/areas/${editing}`, withAcknowledged({ ...out.body, revision: areas?.find((a) => a.id === editing)?.revision }, fingerprints));
      setAsk(null);
      resetAreas(); // the map and the lead sheet read the areas again after a change here (A60b)
      close();
      setNotice("");
      await load();
      toast("The area is saved.");
    } catch (e) {
      const warnings = acknowledgeRequired(e);
      if (warnings) setAsk({ warnings, resend: (fp) => void save([...fingerprints, fp]) });
      else if (e instanceof ApiError && e.code === "stale_revision") {
        // Someone else saved this area: close the form so a second Save cannot write the old typing over their change.
        close();
        setAsk(null);
        setNotice(message(e));
        await load();
      } else setErr(message(e));
    } finally {
      setBusy(false);
    }
  };
  const makeDefault = (a: AreaItem) => {
    if (!online) return setNotice("Saving needs a connection. Nothing was saved.");
    setNotice("");
    api("POST", `/api/areas/${a.id}/default`).then(() => (resetAreas(), load()), (e) => setNotice(message(e)));
  };
  const remove = (a: AreaItem, fingerprints: readonly string[] = []) => {
    if (!online) return setNotice("Saving needs a connection. Nothing was saved.");
    setNotice("");
    api("DELETE", `/api/areas/${a.id}`, withAcknowledged({}, fingerprints)).then(() => (setAsk(null), resetAreas(), load()), async (e) => {
      const warnings = acknowledgeRequired(e);
      if (warnings) return setAsk({ warnings, resend: (fp) => remove(a, [...fingerprints, fp]) });
      setAsk(null);
      setNotice(message(e));
      await load();
    });
  };

  return (
    <section id="st-areas" data-testid="settings-areas" aria-label="Areas">
      <p className="kit-p kit-muted">The areas this company works in. An area holds its map centre and zoom, its box, its time zone and the rule set its jobs follow.</p>
      {failed ? <p className="pg-warn" role="alert">Areas are unavailable.</p> : null}
      {notice ? <p className="pg-warn" role="alert" data-testid="settings-areas-notice">{notice}</p> : null}
      {ask ? <AcknowledgeWarnings warnings={ask.warnings} busy={busy || !online} onAcknowledge={ask.resend} /> : null}
      {areas === null ? (
        failed ? null : <p className="kit-p kit-muted">unknown</p>
      ) : areas.length === 0 ? (
        <p className="kit-p kit-muted">No area has been added yet.</p>
      ) : (
        <ul className="pg-rows" data-testid="settings-areas-list">
          {areas.map((a) => (
            <li key={a.id} data-area={a.name}>
              <div className="pg-rl">
                <span className="pg-rn">
                  <b>{a.name}</b>
                </span>
                <span className="pg-rv">{a.isDefault ? <span className="pg-ns" data-testid="area-default">Default</span> : null}</span>
              </div>
              <dl className="kit-p kit-muted" style={{ margin: 0 }}>
                <div><dt style={{ display: "inline" }}>State</dt>: <dd style={{ display: "inline", margin: 0 }}>{a.state}</dd></div>
                <div><dt style={{ display: "inline" }}>Time zone</dt>: <dd style={{ display: "inline", margin: 0 }}>{a.timeZone}</dd></div>
                <div><dt style={{ display: "inline" }}>Centre</dt>: <dd style={{ display: "inline", margin: 0 }}>{a.centre.lon}, {a.centre.lat}</dd></div>
                <div><dt style={{ display: "inline" }}>Zoom</dt>: <dd style={{ display: "inline", margin: 0 }}>{a.zoom}</dd></div>
                <div><dt style={{ display: "inline" }}>Box</dt>: <dd style={{ display: "inline", margin: 0 }}>{a.bbox.join(", ")}</dd></div>
                <div><dt style={{ display: "inline" }}>Rule set</dt>: <dd style={{ display: "inline", margin: 0 }}>{a.ruleSetKey ?? "unknown"}</dd></div>
              </dl>
              <div className="kit-row">
                <button type="button" className="kit-act sv-f" aria-label={`Edit ${a.name}`} onClick={() => open(a)}>Edit</button>
                {a.isDefault ? null : (
                  <button type="button" className="kit-act sv-f" aria-label={`Set ${a.name} as default`} disabled={!online} onClick={() => makeDefault(a)}>Set as default</button>
                )}
                {offersDelete(areas.length) ? (
                  <button type="button" className="kit-act sv-f" aria-label={`Delete ${a.name}`} disabled={!online} onClick={() => remove(a)}>Delete</button>
                ) : null}
              </div>
              {a.dataRegionKey ? <StormImport areaId={a.id} areaName={a.name} online={online} /> : null}
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <form data-testid="settings-areas-form" aria-label={editing === "new" ? "Add an area" : "Edit an area"} onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <h3 className="kit-h3">{editing === "new" ? "Add an area" : "Edit an area"}</h3>
          <div className="kit-grid">
            {FIELDS.map((k) => (
              <label key={k} className="sv-lab">
                {LABELS[k]}
                <input id={`area-f-${k}`} className="sv-fld sv-f" type="text" autoComplete="off" inputMode={k === "name" || k === "state" || k === "timeZone" ? "text" : "decimal"} value={form[k]} onChange={(e) => { const v = e.target.value; setForm((f) => ({ ...f, [k]: v })); setErr(""); }} />
              </label>
            ))}
          </div>
          {err ? <p className="pg-warn" role="alert" data-testid="settings-areas-error">{err}</p> : null}
          <div className="kit-row">
            <button type="submit" className="kit-act sv-f" disabled={busy || !online}>{busy ? "Saving…" : "Save"}</button>
            <button type="button" className="kit-act sv-f" onClick={close}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="kit-row">
          <button type="button" className="kit-act sv-f" onClick={() => open(null)}>Add an area</button>
        </div>
      )}
    </section>
  );
}
