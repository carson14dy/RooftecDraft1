// Canvass (A42b): the live /canvass page. The generated board (app/ui/generated/_pages/Canvass.tsx) draws from the values builder (./values.ts) on the
// server's own answers (./client.ts); the production map (../maps/MapHost.tsx, MapView) is portalled into the board's map box and draws the canvass
// status dots. The frame bag and the one popup manager come from the office layout through useOffice(), as Maps, Tools and the Pipeline read them.
//
// The door controls are the shell's sheets, mounted here on the Pipeline's pattern (app/pages/pipeline/Pipeline.tsx): the building drawer P-101 and
// the Do not knock sheet P-100 are drawn by Sheets(v) from a page-built bag (../shared/building-drawer.ts), portalled to the body while the popup
// manager has one of them open. P-100 replaces the drawer, so after a save the page reopens P-101 itself.
//
// The page holds the UI state and stores nothing in the browser (the offline phone is A42c). Nothing here calls, texts or mails anyone: Directions
// opens the person's maps app at the building's coordinates, and Start a lead hands off to the old map page.
import { directionsLinks } from "@rooftec/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router";

import { AcknowledgeWarnings } from "../../kit/AcknowledgeWarnings";
import { acknowledgeRequired, type ShownWarning, type WarningView, withAcknowledged } from "../../lib/acknowledge";
import { useViewer } from "../../lib/viewer";
import { useOffice } from "../../shell/office-context";
import { Page, PageAfter } from "../../ui/generated/_pages/Canvass";
import { Kit } from "../../ui/generated/_shell/Kit";
import { Sheets } from "../../ui/generated/_shell/Sheets";
import type { Bag } from "../../ui/runtime";
import { fetchCredits } from "../maps/client";
import { MapHost } from "../maps/MapHost";
import type { CreditLine } from "../maps/types";
import { dnkBag, directionsUrl, drawerBag, leadTarget, parcelSite } from "../shared/building-drawer";
import { canvassHash, canvassWarningText, parseCanvassHash, refusalWords, useCanvassData } from "./client";
import {
  CANVASS_ORDER, type CanvassActions, type CanvassMapFailure, type CanvassMode, type CanvassPopup, type CanvassState, type CanvassStatus, type DnkReason, type SelectionSource,
} from "./types";
import { canvassRights, canvassValues, type CanvassActionsExtra } from "./values";

const START: CanvassState = {
  mode: "view", territoryId: null, stormDay: null, km: 1, filters: new Set(), view: null, assignee: "", selectedBuildingId: null, popup: null, licOpen: false,
  licForm: {}, licError: {}, withdrawId: null, terForm: { name: "", who: "" }, terError: "", message: "", busy: false, mapFailure: null, now: null,
};
const NO_REPORTS: never[] = [];
const MAP_LAYERS = { dots: true, props: false, colour: false, reports: false, radar: false } as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The board's own popups the frame's manager has open, by the keys its `shp` carries. */
const POPUPS = [["PGASSIGN", "PG-ASSIGN"], ["PGTERR", "PG-TERR"], ["PGRETIRE", "PG-RETIRE"], ["PGWD", "PG-WD"], ["PGCSV", "PG-CSV"]] as const;

/** A sentence with its value markers ({1}, {2}) filled; the English text is a word row's key text (public/words/*.json), so keep it a string literal. */
const S = (text: string, ...values: Array<string | number>): string => text.replace(/\{(\d)\}/g, (_m, i: string) => String(values[Number(i) - 1] ?? "unknown"));

/**
 * The page's own rules for the board's markup, by place, in any language: "Save this view as a territory" is drawn only in "This map view" (the server stores a
 * box, so the other two ways to choose doors have nothing to save), so it is taken out of the row everywhere else.
 */
export function pageCss(mode: CanvassMode, manage: boolean): string {
  return manage && mode !== "view" ? `[aria-labelledby="pg-own-h"] .pg-asgr+.kit-row>button:first-child{display:none}` : "";
}

/** The element a selector finds now (null when none), read after each render so a portal follows the board when it draws the place again. */
function useSpot(selector: string, on: boolean): Element | null {
  const [el, setEl] = useState<Element | null>(null);
  useEffect(() => {
    const found = on && typeof document !== "undefined" ? document.querySelector(selector) : null;
    setEl((prev) => (prev === found ? prev : found));
  });
  return el;
}

export function CanvassPage() {
  const { bag: office, m } = useOffice();
  const viewer = useViewer();
  const rights = canvassRights(viewer);
  const location = useLocation();
  const navigate = useNavigate();
  const [st, setSt] = useState<CanvassState>(START);
  const patch = useCallback((p: Partial<CanvassState> | ((s: CanvassState) => Partial<CanvassState>)) => setSt((s) => ({ ...s, ...(typeof p === "function" ? p(s) : p) })), []);
  const [focus, setFocus] = useState<{ lat: number; lng: number } | null>(null);
  const [credits, setCredits] = useState<CreditLine[]>([]);
  // Gates 3: Not visited over a recorded door is answered with a warning; the second tap on it sends the acknowledgement.
  const [nvWarn, setNvWarn] = useState<{ id: string; text: string; fingerprints: string[] } | null>(null);
  const [note, setNote] = useState("");
  const [noteErr, setNoteErr] = useState("");
  const [dnk, setDnk] = useState<{ chosen: DnkReason | null; err: string }>({ chosen: null, err: "" });
  // legal1 (docs/spec/acknowledge.md): a door result with no peddler license on file is answered 409 acknowledge_required. The warning is shown with Acknowledge and the same result is sent again; nothing was written meanwhile.
  const [ask, setAsk] = useState<{ id: string; status: CanvassStatus; reason?: DnkReason; warnings: WarningView[] } | null>(null);
  // Gates 3 (Carson, 2026-12-16: "Nothing for the owner should be blocked"): Do not knock with no reason is answered with a warning; the second press sends the acknowledgement.
  const [dnkWarn, setDnkWarn] = useState<{ id: string; fingerprints: string[] } | null>(null);
  // A press while a write is out does nothing: the ref answers at once, before the state has drawn.
  const out = useRef(false);
  // The building whose sheet is open now, read by a write that finishes later (the person may have closed the sheet meanwhile).
  const openId = useRef<string | null>(null);
  // A #building=<id> link centres the map on the building once its drawer says where it is.
  const centreOn = useRef<string | null>(null);

  // The clock is read after mount only (the server and the first client render have none), then each minute.
  useEffect(() => {
    patch({ now: new Date() });
    const t = setInterval(() => patch({ now: new Date() }), 60_000);
    return () => clearInterval(t);
  }, [patch]);

  // The address of the page: #territory=<id>, #storm=<day>&km=<km> and #building=<id>, read after mount and again when the hash changes.
  useEffect(() => {
    const h = parseCanvassHash(location.hash);
    if (h.territoryId) patch({ mode: "territory", territoryId: h.territoryId });
    else if (h.stormDay) patch({ mode: "storm", stormDay: h.stormDay, ...(h.km ? { km: h.km } : {}) });
    const b = new URLSearchParams(location.hash.replace(/^#/, "")).get("building");
    if (b && UUID.test(b)) {
      centreOn.current = b;
      patch({ selectedBuildingId: b });
      m.open("P-101", null);
    }
    // m is the office's one manager: it does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.hash, patch]);

  useEffect(() => {
    let live = true;
    void fetchCredits().then((c) => { if (live && c.status === "ok") setCredits(c.data); });
    return () => { live = false; };
  }, []);

  const source: SelectionSource | null =
    st.mode === "view" ? (st.view ? { kind: "view", ...st.view } : null)
    : st.mode === "territory" ? (st.territoryId ? { kind: "territory", id: st.territoryId } : null)
    : st.stormDay ? { kind: "storm", day: st.stormDay, km: st.km } : null;
  const { data, drawer, dots, retry, reload, writes } = useCanvassData({ source, filters: st.filters, buildingId: st.selectedBuildingId, canManage: rights.manage, dotsBox: st.view });

  // The popup the frame's manager has open is the page's `popup` (its anchor, Escape and outside click are the frame's).
  const open: CanvassPopup = POPUPS.find(([k]) => Boolean(office.shp?.[k]))?.[1] ?? null;
  const sheetOpen = Boolean(office.shp?.P101 || office.shp?.P100);
  const state: CanvassState = useMemo(() => ({ ...st, popup: open }), [st, open]);

  // The building's sheet closed by anything (its close button, Escape, a press outside): no building is open any more.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (sheetOpen) wasOpen.current = true;
    else if (wasOpen.current) { wasOpen.current = false; patch({ selectedBuildingId: null }); setNote(""); setNoteErr(""); }
  }, [sheetOpen, patch]);

  useEffect(() => {
    if (centreOn.current === null || drawer.status !== "ok" || drawer.data.building.id !== centreOn.current) return;
    centreOn.current = null;
    setFocus({ lat: drawer.data.building.lat, lng: drawer.data.building.lng });
  }, [drawer]);

  const toast = useCallback((text: string) => m.toast.show(text, null), [m]);
  const names = new Map<string, string>();
  if (data.licences.status === "ok") for (const c of data.licences.data.canvassers) names.set(c.id, c.name);
  if (data.territories.status === "ok") for (const t of data.territories.data) if (t.assignedTo && t.assignedName) names.set(t.assignedTo, t.assignedName);
  const rowOf = (id: string | null) => (id && data.selection.status === "ok" ? data.selection.data.buildings.find((b) => b.id === id) ?? null : null);

  /** One write at a time. Resolves true when it was saved; a refusal is worded and shown by `fail` (the toast when none). */
  const run = async (write: () => Promise<void>, done?: string, fail?: (text: string) => void, asked?: (warnings: WarningView[]) => void): Promise<boolean> => {
    if (out.current) return false;
    out.current = true;
    patch({ busy: true });
    try {
      await write();
      if (done) toast(done);
      return true;
    } catch (e) {
      const warnings = asked ? acknowledgeRequired(e) : null;
      if (warnings && asked) { asked(warnings); return false; }
      const text = refusalWords(e);
      if (fail) fail(text); else toast(text);
      return false;
    } finally {
      out.current = false;
      patch({ busy: false });
    }
  };

  const hashOf = (s: { mode: CanvassMode; territoryId: string | null; stormDay: string | null; km: 0.5 | 1 | 3 }) => {
    if (typeof window !== "undefined") window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}${canvassHash(s)}`);
  };
  const openSheet = (id: string, trigger?: Element | null) => { patch({ selectedBuildingId: id }); setNote(""); setNoteErr(""); m.open("P-101", trigger ?? (typeof document !== "undefined" ? document.activeElement : null)); };

  const actions: CanvassActions & CanvassActionsExtra = {
    setMode: (mode) => { patch({ mode, terError: "" }); hashOf({ ...st, mode }); },
    chooseTerritory: (id) => { patch({ territoryId: id }); hashOf({ ...st, mode: "territory", territoryId: id }); },
    chooseStormDay: (day) => { patch({ stormDay: day }); hashOf({ ...st, mode: "storm", stormDay: day }); },
    setKm: (km) => { patch({ km }); hashOf({ ...st, km }); },
    toggleFilter: (s: CanvassStatus) => patch((x) => { const f = new Set(x.filters); if (!f.delete(s)) f.add(s); return { filters: f }; }),
    clearFilters: () => patch({ filters: new Set() }),
    openBuilding: (id) => {
      const r = rowOf(id);
      if (r) setFocus({ lat: r.lat, lng: r.lng });
      openSheet(id);
    },
    closeBuilding: () => m.close(true),
    recordResult: async (id, status, reason) => {
      // The sheet closes (the page behind it is usable again) and the warning is shown with Acknowledge; the person's press sends the same result again.
      const asked = (warnings: WarningView[]) => { m.close(true); setAsk({ id, status, ...(reason ? { reason } : {}), warnings }); };
      if (await run(() => writes.recordResult(id, status, reason), S("Door result saved."), undefined, asked)) setAsk(null);
    },
    addNote: async (id, text) => { if (await run(() => writes.addNote(id, text), S("Note saved."), setNoteErr)) setNote(""); },
    assignOne: async (id, to) => { await run(() => writes.assignOne(id, to), S("Assignment saved.")); },
    assignSelection: async (ids, to) => {
      const who = to ? names.get(to) ?? "unknown" : null;
      const text = who === null ? (ids.length === 1 ? S("Assignment cleared on 1 building.") : S("Assignment cleared on {1} buildings.", ids.length))
        : ids.length === 1 ? S("1 building assigned to {1}.", who) : S("{1} buildings assigned to {2}.", ids.length, who);
      if (await run(() => writes.assignSelection(ids, to), text)) m.close(true);
    },
    setAssignee: (assignee) => patch({ assignee }),
    createTerritory: async (input) => {
      const name = input.name.trim();
      if (!name) return patch({ terError: S("Enter a name for the territory.") });
      const taken = data.territories.status === "ok" && data.territories.data.some((t) => t.name.trim().toLowerCase() === name.toLowerCase());
      if (taken) return patch({ terError: S("A territory with that name already exists.") });
      const saved = await run(() => writes.createTerritory({ ...input, name }), S("Territory saved."), (text) => patch({ terError: text }));
      if (saved) { patch({ terForm: { name: "", who: "" }, terError: "" }); m.close(true); }
    },
    renameTerritory: async (id, revision, name) => { await run(() => writes.renameTerritory(id, revision, name), S("Territory renamed.")); },
    retireTerritory: async (id, revision) => {
      if (await run(() => writes.retireTerritory(id, revision), S("Territory retired."))) { patch({ territoryId: null }); hashOf({ ...st, mode: "territory", territoryId: null }); m.close(true); }
    },
    saveLicence: async (id, number, expiresOn) => {
      const saved = await run(() => writes.saveLicence(id, number, expiresOn), number === null ? S("License withdrawn.") : S("License saved."), (text) => patch((s) => ({ licError: { ...s.licError, [id]: text } })));
      if (saved) patch((s) => { const { [id]: _a, ...licForm } = s.licForm; const { [id]: _b, ...licError } = s.licError; return { licForm, licError, withdrawId: null }; });
      if (saved && number === null) m.close(true);
    },
    loadWalkList: writes.loadWalkList,
    // The file is fetched first: a refusal or a failure is toasted as it is and nothing is saved; the file is handed to the browser only after the server sent it.
    exportCsv: async () => { if (await run(() => writes.exportCsv(), S("The canvass file is downloading."))) m.close(true); },
    open: (popup) => {
      if (popup === null) { m.close(); return; }
      if (m.is(popup)) return;
      if (popup === "PG-TERR") patch({ terForm: { name: "", who: "" }, terError: "" });
      m.open(popup, typeof document !== "undefined" ? document.activeElement : null);
    },
    toggleLicences: () => patch((s) => ({ licOpen: !s.licOpen })),
    setLicField: (id, field, text) => patch((s) => {
      const { [id]: _gone, ...licError } = s.licError;
      return { licForm: { ...s.licForm, [id]: { ...s.licForm[id], [field]: text } }, licError };
    }),
    setTerritoryField: (field, text) => patch((s) => ({ terForm: { ...s.terForm, [field]: text }, ...(field === "name" ? { terError: "" } : {}) })),
    retry: () => { patch({ mapFailure: null }); retry(); },
    mapFailed: (reason: Exclude<CanvassMapFailure, null>) => patch({ mapFailure: reason }),
    directions: (at) => { window.open(directionsUrl(directionsLinks(at.lat, at.lng), navigator.userAgent), "_blank", "noopener,noreferrer"); },
    openWithdraw: (id) => { patch({ withdrawId: id }); m.open("PG-WD", typeof document !== "undefined" ? document.activeElement : null); },
    setLicError: (id, text) => patch((s) => ({ licError: { ...s.licError, [id]: text } })),
  };

  // ---- the page's values, then the one sheet overlay (the drawer or the Do not knock sheet)
  const buildingId = st.selectedBuildingId;
  openId.current = buildingId;
  const body = data.building.status === "ok" ? data.building.data : null;
  const timeZone = viewer.timeZone ?? "America/Chicago";
  const values = canvassValues(viewer, data, state, actions, office);
  const drawerValues: Bag | null = buildingId === null ? null : drawerBag({
    buildingId, role: viewer.role, timeZone, canvass: data.building, drawer, row: rowOf(buildingId), note, noteErr, busy: st.busy,
    nvWarn: nvWarn?.id === buildingId ? nvWarn.text : null,
    act: {
      record: (status) => {
        // Legal 1 part 3: every other result goes through the shared ask (a licence-less result is shown with Acknowledge and sent again).
        if (status !== "not_visited") { void actions.recordResult(buildingId, status); return; }
        const acknowledge = nvWarn?.id === buildingId ? nvWarn.fingerprints : [];
        void run(async () => {
          try {
            await writes.recordResult(buildingId, status, undefined, acknowledge);
            setNvWarn(null);
          } catch (e) {
            const list = acknowledgeRequired(e);
            if (list && status === "not_visited") setNvWarn({ id: buildingId, text: String((e as Error).message), fingerprints: list.filter((x) => !x.acknowledged).map((x) => x.fingerprint) });
            throw e;
          }
        }, S("Door result saved."));
      },
      openDnk: () => { setDnk({ chosen: null, err: "" }); setDnkWarn(null); m.open("P-100", typeof document !== "undefined" ? document.activeElement : null); },
      setNote: (t) => { setNote(t); setNoteErr(""); },
      saveNote: (t) => { void actions.addNote(buildingId, t); },
      noteError: setNoteErr,
      assign: (to) => { void actions.assignOne(buildingId, to); },
      lead: () => {
        const r = rowOf(buildingId);
        const dr = drawer.status === "ok" && drawer.data.building.id === buildingId ? drawer.data : null;
        const point = dr ? { lat: dr.building.lat, lng: dr.building.lng } : r ? { lat: r.lat, lng: r.lng } : null;
        void navigate(leadTarget({ pathname: location.pathname, hash: window.location.hash }, buildingId, point, parcelSite(dr)));
      },
      directions: (links) => { window.open(directionsUrl(links, navigator.userAgent), "_blank", "noopener,noreferrer"); },
    },
  });
  const acknowledge = async (fingerprint: string) => {
    if (!ask) return;
    const prints = ask.warnings.filter((x) => !x.acknowledged).map((x) => x.fingerprint);
    if (!prints.includes(fingerprint)) return;
    const sent = withAcknowledged({}, prints).acknowledge;
    const saved = await run(() => writes.recordResult(ask.id, ask.status, ask.reason, sent), S("Door result saved."), undefined, (warnings) => setAsk({ ...ask, warnings }));
    if (saved) setAsk(null);
  };
  const shownAsk: ShownWarning[] = ask ? ask.warnings.map((w) => ({ ...w, text: canvassWarningText(w) })) : [];
  const backToDrawer = () => m.open("P-101", typeof document !== "undefined" ? document.activeElement : null);
  // After a Do not knock save the drawer comes back only for the building it was saved on: if the sheet was closed (or another opened) during the request, nothing reopens.
  const backToDrawerFor = (id: string) => { if (openId.current === id) backToDrawer(); };
  const sheet: Bag | null = buildingId === null || !drawerValues ? null
    : office.shp?.P100
      ? {
        ...dnkBag({
          buildingId, role: viewer.role, already: body?.status === "do_not_knock", reasons: body?.dnkReasons ?? [], chosen: dnk.chosen, err: dnk.err, busy: st.busy,
          label: String((drawerValues.kitBd as Bag).label ?? ""),
          pick: (reason) => { setDnkWarn(null); setDnk({ chosen: reason, err: "" }); },
          fail: (message) => setDnk((d) => ({ ...d, err: message })),
          noReason: {
            warned: dnkWarn?.id === buildingId,
            text: "",
            // First press: the server's answer is the warning (409 acknowledge_required, nothing written); it is shown, and the next press resends with its fingerprints.
            arm: () => {
              let warned = false;
              void run(async () => {
                try {
                  await writes.recordResult(buildingId, "do_not_knock");
                  toast(S("Door result saved."));
                } catch (e) {
                  const list = acknowledgeRequired(e);
                  if (!list) throw e;
                  warned = true;
                  setDnkWarn({ id: buildingId, fingerprints: list.filter((x) => !x.acknowledged).map((x) => x.fingerprint) });
                  setDnk((d) => ({ ...d, err: `${(e as Error).message} Press Mark do not knock again to Acknowledge.` }));
                }
              }, undefined, (text) => toast(text)).then(() => { if (!warned) backToDrawerFor(buildingId); });
            },
            save: () => {
              const fingerprints = dnkWarn?.id === buildingId ? dnkWarn.fingerprints : [];
              void run(() => writes.recordResult(buildingId, "do_not_knock", undefined, fingerprints), S("Door result saved."), (text) => toast(text)).then((ok) => { if (ok) backToDrawerFor(buildingId); });
            },
          },
          save: (reason) => { void run(() => writes.recordResult(buildingId, "do_not_knock", reason), S("Door result saved."), (text) => toast(text)).then(() => backToDrawerFor(buildingId)); },
        }),
        shCloseBtn: backToDrawer, shScrim: backToDrawer,
      }
      : office.shp?.P101 ? drawerValues : null;
  const v: Bag = { ...values, ...(sheet ?? {}) };

  // ---- the map: the status dots (the General contractor is never shown Do not knock) and the page's own pieces in the board's markup
  const shownDots = useMemo(() => {
    const keep = (s: string) => !(rights.readOnly && s === "do_not_knock") && (st.filters.size === 0 || st.filters.has(s as CanvassStatus));
    return Object.fromEntries(Object.entries(dots).filter(([, s]) => (CANVASS_ORDER as readonly string[]).includes(s) && keep(s)));
  }, [dots, st.filters, rights.readOnly]);
  const onView = useCallback((view: { west: number; south: number; east: number; north: number; zoom: number }) => {
    patch((s) => (s.view && s.view.west === view.west && s.view.south === view.south && s.view.east === view.east && s.view.north === view.north && s.view.zoom === view.zoom ? {} : { view }));
  }, [patch]);
  const openRef = useRef(openSheet);
  openRef.current = openSheet;
  const onBuilding = useCallback((b: { id: string; lat: number; lng: number }) => { openRef.current(b.id, null); }, []);
  const downSpot = useSpot(".pg-cv", st.mapFailure !== null);
  // A42c follow-up: the way into the canvass phone, for every role that records a door result (the board has no link to it).
  const phoneSpot = useSpot('[aria-labelledby="pg-st-h"] > .sv-hdr', rights.record);

  return (
    <>
      {/* data-sh-words: the page reads in the person's language through the word files (app/shell/words.ts). */}
      <div data-sh-words="" style={{ display: "contents" }}>
        {Page(v)}
      </div>
      <style>{pageCss(st.mode, rights.manage)}</style>
      {!st.mapFailure ? (
        <MapHost
          onBuilding={onBuilding}
          selectedBuildingId={buildingId}
          layers={MAP_LAYERS}
          aerial={false}
          reports={NO_REPORTS}
          onReport={noop}
          focus={focus}
          credits={credits}
          onFail={actions.mapFailed}
          canvass={shownDots}
          onView={onView}
        />
      ) : null}
      {ask && typeof document !== "undefined"
        ? createPortal(
            <div data-sh-words="" data-canvass-acknowledge="" className="sv-card" style={{ position: "fixed", left: 16, right: 16, bottom: 16, zIndex: 60 }}>
              <AcknowledgeWarnings warnings={shownAsk} onAcknowledge={(f) => void acknowledge(f)} busy={st.busy} />
              <div className="kit-row">
                <button type="button" className="kit-act sv-f" onClick={() => setAsk(null)}>{S("Cancel")}</button>
              </div>
            </div>,
            document.body,
          )
        : null}
      {phoneSpot ? createPortal(<a className="kit-act sv-f" href="/canvass/phone" data-sh-words="">{S("Open the canvass phone")}</a>, phoneSpot) : null}
      {downSpot ? createPortal(<p className="kit-p" role="status" data-sh-words="">{S("The map could not start on this device. The building list holds the same buildings.")}</p>, downSpot) : null}
      {/* The board's popups and the sheets are drawn outside the page frame (.sv-app), as the sample frame draws them: the frame goes inert while a modal is open, and a
          dialog inside it would go inert with it. Kit carries the shared icon symbols. */}
      {(open !== null || sheet) && typeof document !== "undefined" ? createPortal(<div style={{ display: "contents" }}>{PageAfter(v)}{sheet ? <>{Kit(v)}{Sheets(v)}</> : null}</div>, document.body) : null}
    </>
  );
}

function noop() {}
