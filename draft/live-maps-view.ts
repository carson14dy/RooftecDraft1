// The map toolbar's rail and its panels on the draft's live Maps board (map toolbar, 2026-11-28;
// docs/plan/map-toolbar-spec.md §4.2 T16 to T22, §6.2 C1 to C7, §7 M3 and M5; mount design §8 with the check's fixes).
// The generated Maps screen renders unchanged; this wraps it and adds one React portal into a draft-owned element
// inside the map box (#kit-map), so everything here sits inside the live map area, and goes into Full screen with it.
// It keeps no state of its own: it draws the board's bag (v.rt, from draft/live-maps.ts). createElement, not JSX, so
// the draft-host test's source scan reads it. The words come from app/map (rail.ts, tools.ts) unless noted.
//
// The phone (MT5, 2026-11-29; P10 Proposed, variant C "one Tools button"): at 600 px and narrower, and on a phone
// turned sideways, the same parts are laid out by draft/live-maps.css as a stack at the foot of the map box. The Tools
// button (TOOLS_BUTTON) opens the rail as a tool grid (#rt-toolgrid, .rt-open while open); the active tool's panel is a
// chip above the credit lines, with its name and reading at the top and its buttons at the foot; one sheet shows at a
// time (Filters or Heatmap stands over the chip; a card replaces a panel). Above 600 px the Tools button is hidden and
// nothing else changes.
import { createElement as h, Fragment, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { HIDE_THE_LIST, LIST_SWITCH_LABEL, MAP_KEY, SHOW_THE_LIST } from "../app/map/fill-layout";
import { assigneeOptions, ASSIGNEE_LABEL, lassoCountWords, SELECTION_NOTE, territoryCountWords, TOOLS_BUTTON, TOOLS_BUTTON_LABEL, type MapRole } from "../app/map/rail";
import type { Screen } from "../app/ui/dc";
import { BUILDING_STATUSES } from "../fixtures/canvas/registry";
import { CAUTION } from "./storm-tools";
import { calView, nearView, periodView, pickerView } from "./storm-tools-view";

type Any = Record<string, any>;

/** The line every drawing tool's panel carries (session choice: nothing drawn is stored). */
export const NOT_STORED = "Nothing drawn is stored. It is gone when the page reloads.";
/** A real building has no door result or assignment in the draft (Proposed; the card and the Filters panel). */
export const NO_DOOR_RESULT = "No door result is recorded for real buildings in this draft.";
export const FILTERS_EMPTY = "No door result or assignment is recorded for real buildings in this draft, so every building still shows.";
export const HEAT_EMPTY = "No door knocks are recorded in this draft, so the heatmap is empty.";
/** The pinned P-101 fixed line. */
const BUILDING_FIXED = "Not a lead or a damage report. No address yet. The footprint is not a roof outline. The index is incomplete.";
/** The same line on a building that is a storm opportunity lead (UX review 18): it is not a lead yet, not "not a lead". */
export const OPP_BUILDING_FIXED = "Not a lead yet, and not a damage report. No address yet. The footprint is not a roof outline. The index is incomplete.";

const ICONS: Record<string, string> = {
  select: "M5 3l10 6-4.6 1.4L8.6 15z",
  "measure-distance": "M3 14l5-8 7 5M3 14h0M8 6h0M15 11h0",
  "measure-area": "M3 13L6 4l8 2 1 8z",
  lasso: "M9 3.5c4 0 6.5 1.9 6.5 4.2S13 12 9 12 2.5 10 2.5 7.7 5 3.5 9 3.5zM5.5 11.5c-1.5 1.2-1 3.4 1 4",
  territory: "M4 16V3M4 3.5h9.5l-2.2 3 2.2 3H4",
  pin: "M9 16s5-4.8 5-8.6A5 5 0 0 0 4 7.4C4 11.2 9 16 9 16zM9 9.2a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z",
  filters: "M3 4h12l-4.6 5.6V15L7.6 13.6V9.6z",
  heatmap: "M9 16A6 6 0 1 0 9 4a6 6 0 0 0 0 12zM9 12.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z",
  /** The Tools button (MT5): a 2 x 2 grid. */
  tools: "M3 3h5v5H3zM10 3h5v5h-5zM3 10h5v5H3zM10 10h5v5h-5z",
};

function icon(name: string): ReactNode {
  return h(
    "svg",
    { width: 18, height: 18, viewBox: "0 0 18 18", "aria-hidden": "true", focusable: "false" },
    h("path", { d: ICONS[name] ?? "", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" }),
  );
}

const p = (cls: string, text: ReactNode, extra: Any = {}) => h("p", { className: cls, ...extra }, text);
const act = (label: string, onClick: (e?: any) => void, disabled = false, key?: string) => h("button", { type: "button", className: "kit-act sv-f", onClick, disabled, key }, label);

function railButtons(r: Any): ReactNode {
  const m = r.model;
  return h(
    "div",
    // A grid of rows on the phone (MT5), a column above 600 px.
    { className: "kit-mseg rt-tools", role: "toolbar", "aria-label": m.label, "aria-orientation": r.phone ? "horizontal" : "vertical" },
    ...m.buttons.map((b: Any) =>
      h("button", { key: b.tool, type: "button", className: "kit-mbtn sv-f rt-btn", "aria-pressed": b.ariaPressed, "aria-label": b.label, title: b.hint, onClick: () => r.choose(b.tool) }, icon(b.tool)),
    ),
    m.panels.length ? h("span", { className: "rt-sep", role: "separator", "aria-orientation": "horizontal" }) : null,
    ...m.panels.map((q: Any) =>
      h("button", { key: q.id, type: "button", className: "kit-mbtn sv-f rt-btn", "aria-expanded": q.ariaExpanded, "aria-controls": "rt-panel-" + q.id, "aria-label": q.label, title: q.label, onClick: () => r.panel(q.id) }, icon(q.id)),
    ),
  );
}

function options(r: Any): ReactNode {
  const o = r.model.options;
  if (!o) return null;
  // The classes name each line for the phone's chip (draft/live-maps.css); above 600 px they change nothing.
  const name = h("h3", { key: "h", className: "kit-h3" }, o.name);
  const hint = p("kit-p kit-muted rt-hint", o.hint, { key: "hint" });
  const reading = o.reading ? h("dl", { key: "rd", className: "kit-dl rt-read" }, h("div", null, h("dt", null, o.reading.label), h("dd", null, o.reading.value))) : null;
  const headings = o.headings.length ? h("dl", { key: "hd", className: "kit-dl rt-read rt-heads" }, ...o.headings.map(([k, val]: [string, string]) => h("div", { key: k }, h("dt", null, k), h("dd", null, val)))) : null;
  const caveat = o.caveat ? p("kit-p kit-muted rt-cav", o.caveat, { key: "cv" }) : null;
  const problem = o.problem ? p("kit-p rt-prob", o.problem, { key: "pr", role: "alert" }) : null;
  const lasso = r.done && r.tool === "lasso" && r.count !== null;
  // Counted whole here and listed nowhere, so the count never reads as a capped list (C1's cap is the server's list).
  const count = lasso
    ? p("kit-p rt-count", lassoCountWords({ count: r.count, complete: true }, { listCap: Infinity }), { key: "n", role: "status" })
    : r.done && r.tool === "territory" && r.count !== null
      ? p("kit-p rt-count", territoryCountWords(r.count), { key: "n", role: "status" })
      : null;
  const seln = lasso ? p("kit-p rt-seln", SELECTION_NOTE, { key: "sn" }) : null;
  const pin = r.pinDone
    ? h(
        "div",
        { key: "pin", className: "rt-pinf" },
        h("label", { className: "sv-lab", htmlFor: "rt-pin-note" }, "Note on this pin"),
        h("textarea", { id: "rt-pin-note", className: "sv-fld sv-f", rows: 2, maxLength: 280, value: r.pinNote, onChange: r.pinNoteIn, "aria-describedby": "rt-pin-hint" }),
        p("kit-p kit-muted rt-pinh", "No names, phones or emails.", { id: "rt-pin-hint" }),
      )
    : null;
  const btns: ReactNode[] = [];
  if (r.pinDone) btns.push(act("Save pin", r.pinSave, false, "save"));
  if (o.undo) btns.push(act(o.undo.label, r.undo, o.undo.disabled, "u"));
  if (o.finish) btns.push(act(o.finish.label, r.finish, o.finish.disabled, "f"));
  btns.push(act(o.cancel.label, r.cancel, false, "c"));
  const row = h("div", { key: "b", className: "kit-row" }, ...btns);
  const footnote = o.footnote ? p("kit-p kit-muted rt-fn", o.footnote, { key: "fn" }) : null;
  const notStored = r.tool === "lasso" || r.tool === "territory" || r.tool === "pin" ? p("kit-p kit-muted rt-ns", NOT_STORED, { key: "ns" }) : null;
  const region = { className: "rt-panel", role: "region", "aria-label": o.name, key: "opt" };
  // The phone's chip (MT5): its name with the reading, the count or the problem stays at the top, and its buttons at
  // the foot next to the thumb; only the lines between (the hint, the caveat, the notes, the pin's note) scroll when
  // the stack is short of room, so the point of the tool never scrolls out of view.
  if (r.phone) {
    return h(
      "section",
      region,
      h("div", { key: "hd", className: "rt-chead" }, name, reading, headings, count, problem),
      h("div", { key: "bd", className: "rt-cbody" }, hint, caveat, seln, pin, footnote, notStored),
      row,
    );
  }
  return h("section", region, name, hint, reading, headings, caveat, problem, count, seln, pin, row, footnote, notStored);
}

function tile(label: string, on: boolean, onClick: () => void): ReactNode {
  return h("button", { key: label, type: "button", className: "pg-tile sv-f", "aria-pressed": on ? "true" : "false", onClick }, label);
}

function filters(r: Any, role: MapRole): ReactNode {
  const statuses = (BUILDING_STATUSES as string[]).filter((s) => !(r.gc && s === "Do not knock"));
  const who = assigneeOptions(role);
  return h(
    "section",
    { className: "rt-panel", id: "rt-panel-filters", role: "region", "aria-label": "Filters", key: "filters" },
    h("h3", { className: "kit-h3" }, "Filters"),
    h("div", { className: "pg-tset" }, p("pg-tlab", "Canvass status (tap to hide or show)"), h("div", { className: "pg-tiles" }, ...statuses.map((s) => tile(s, !r.hide[s], () => r.hideTog(s))))),
    who.length ? h("div", { className: "pg-tset" }, p("pg-tlab", ASSIGNEE_LABEL), h("div", { className: "pg-tiles" }, ...who.map((w) => tile(w, (r.who ?? who[0]) === w, () => r.whoSet(w))))) : null,
    p("kit-p kit-muted", FILTERS_EMPTY),
  );
}

function heatmap(r: Any): ReactNode {
  return h(
    "section",
    { className: "rt-panel", id: "rt-panel-heatmap", role: "region", "aria-label": "Heatmap", key: "heatmap" },
    h("h3", { className: "kit-h3" }, "Heatmap"),
    h("button", { type: "button", className: "pg-tile sv-f rt-switch", role: "switch", "aria-checked": r.heat ? "true" : "false", onClick: r.heatTog }, "Show door-knock activity"),
    h("div", { className: "pg-tiles" }, ...["7 days", "30 days", "Season"].map((x) => tile(x, r.heatPer === x, () => r.heatPerSet(x)))),
    p("kit-p", "Your company's own door knocks only, placed at the buildings. No live location of anyone."),
    p("kit-p kit-muted", HEAT_EMPTY),
  );
}

/** "File as a lead" (part G): a person files a storm opportunity as a full Lead. */
export const FILE_AS_LEAD = "File as a lead";
export const OPEN_THE_JOB = "Open the job";
export const OPEN_ITS_PANEL = "Open its panel";

/**
 * A job pin's card (part G, 2026-11-29): its P-number and step with the step's own badge, its address, where the pin is
 * (an approximate spot says so first), who is accountable and the next action, and any storm-day note, then the way to
 * the job. No amount.
 */
function jobCard(r: Any, c: Any): ReactNode {
  return h(
    "section",
    { className: "rt-card rt-jcard" + (c.approximate ? " is-approx" : ""), role: "region", "aria-label": c.title, key: "card" },
    h(
      "div",
      { className: "rt-cardh" },
      h("h3", { className: "kit-h3", tabIndex: -1 }, h("svg", { className: "rt-jbadge", width: 18, height: 18, "aria-hidden": "true", focusable: "false" }, h("use", { href: "#rts-" + c.step })), " ", c.title),
      h("button", { type: "button", className: "sh-x sv-f", "aria-label": "Close the job's card", onClick: r.closeCard }, h("svg", { width: 14, height: 14, "aria-hidden": "true" }, h("use", { href: "#kitg-x" }))),
    ),
    ...c.lines.map((t: string, i: number) => p(i === 1 && c.approximate ? "kit-p rt-approx" : "kit-p", t, { key: "l" + i })),
    // The way to the job comes before the storm notes and stays at the card's foot on a short screen (UX review 10).
    h(
      "div",
      { className: "kit-row rt-jact", key: "a" },
      h("a", { className: "kit-act sv-f", href: c.href }, OPEN_THE_JOB),
      c.panel ? h("button", { type: "button", className: "kit-act sv-f", onClick: c.panel }, OPEN_ITS_PANEL) : null,
    ),
    // The roof caution belongs to the storm notes, inside their section, never stuck to the job's card (UX review 10).
    c.notes.length
      ? h(
          "div",
          { className: "rt-jstorms", key: "sh" },
          h("h4", { className: "kit-h3 rt-cardst" }, "Storms near here"),
          ...c.notes.map((t: string, i: number) => p(t === CAUTION ? "kit-p rt-jcaution" : "kit-p", t, { key: "n" + i })),
        )
      : null,
  );
}

/** A building's storm opportunity leads on its card (part G): the day and the reasons, then "File as a lead". */
function buildingOpps(c: Any): ReactNode[] {
  if (!c.opps || !c.opps.length) return [];
  return [
    h("h4", { className: "kit-h3 rt-cardst", key: "oh" }, "Why it is a storm opportunity"),
    ...c.opps.flatMap((o: Any) => [
      p("kit-p rt-oppl", o.day + ": " + o.line + ".", { key: "o" + o.key }),
      o.past ? p("kit-p kit-muted", o.past, { key: "op" + o.key }) : null,
      o.file ? h("div", { className: "kit-row", key: "of" + o.key }, act(FILE_AS_LEAD, o.file)) : null,
    ]),
  ];
}

function card(r: Any): ReactNode {
  const c = r.card;
  if (!c) return null;
  if (c.kind === "job") return jobCard(r, c);
  const building = c.kind === "building";
  const title = building ? c.title || "Building from the public index" : "Note pin";
  return h(
    "section",
    { className: "rt-card", role: "region", "aria-label": title, key: "card" },
    h(
      "div",
      { className: "rt-cardh" },
      h("h3", { className: "kit-h3" }, title),
      h("button", { type: "button", className: "sh-x sv-f", "aria-label": building ? "Close the building" : "Close the note pin", onClick: r.closeCard }, h("svg", { width: 14, height: 14, "aria-hidden": "true" }, h("use", { href: "#kitg-x" }))),
    ),
    building ? p("kit-p", NO_DOOR_RESULT) : c.note ? p("kit-p", c.note) : null,
    building ? p("kit-p kit-muted", c.opps && c.opps.length ? OPP_BUILDING_FIXED : BUILDING_FIXED) : null,
    // Part G: the building's storm opportunity leads on the days on the map, before its storm lines.
    ...(building ? buildingOpps(c) : []),
    // S0g "Storms near here" (pinned heading), with a storm day on the map: the reports within 3 km, then each chosen
    // day's radar at this spot, its band or that day's own line (S2), then the pinned caution.
    building && c.storms ? h("h4", { className: "kit-h3 rt-cardst" }, "Storms near here") : null,
    // The caution keeps its place last; on the phone it stays in view at the card's foot (draft/live-maps.css).
    ...(building && c.storms ? c.storms.map((t: string, i: number) => p(t === CAUTION ? "kit-p rt-caution" : "kit-p", t, { key: "st" + i })) : []),
  );
}

/**
 * The Tools button (MT5; its words are Proposed): it opens and closes the rail as the phone's tool grid. It shows
 * "Tools" and is named "Map tools" (TOOLS_BUTTON_LABEL), apart from the main navigation's Tools link and the shell's
 * Tools landmark. Hidden above 600 px (draft/live-maps.css), where the rail shows as it is.
 */
function toolsButton(r: Any): ReactNode {
  return h(
    "button",
    { key: "tb", type: "button", className: "rt-toolsbtn sv-f", "aria-label": TOOLS_BUTTON_LABEL, "aria-expanded": r.grid ? "true" : "false", "aria-controls": "rt-toolgrid", onClick: r.gridTog },
    h("svg", { width: 18, height: 18, viewBox: "0 0 18 18", "aria-hidden": "true", focusable: "false" }, h("path", { d: ICONS.tools, fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinejoin: "round" })),
    h("span", null, TOOLS_BUTTON),
  );
}

/**
 * The portal's content: the rail and its panels on the left, the card and notes on the right, the caption at the foot.
 * On the phone (MT5) the Tools button comes first, so the focus order is the Tools button, the grid, the chip and
 * panels, then the card and notes.
 */
export function railView(v: Any): ReactNode {
  const r = v.rt as Any;
  const role = r.role as MapRole;
  const panels = [r.model.panels.some((q: Any) => q.open && q.id === "filters") ? filters(r, role) : null, r.model.panels.some((q: Any) => q.open && q.id === "heatmap") ? heatmap(r) : null];
  // On the phone the open panel sits above the tool's chip, so it comes first in the focus order too (MT5 §7).
  const side = (r.phone ? [...panels, options(r)] : [options(r), ...panels]).filter(Boolean);
  return h(
    Fragment,
    null,
    r.model.buttons.length ? toolsButton(r) : null,
    r.model.buttons.length ? h("div", { className: "rt-rail" + (r.grid ? " rt-open" : ""), id: "rt-toolgrid" }, railButtons(r)) : null,
    side.length ? h("div", { className: "rt-side" }, ...side) : null,
    r.card || r.notes.length ? h("div", { className: "rt-right" }, card(r), ...r.notes.map((t: string, i: number) => p("rt-note", t, { key: "n" + i, role: "status" }))) : null,
    r.caption ? p("kit-mcap rt-cap", r.caption) : null,
  );
}

/**
 * The Storms tab's "Opportunity leads" (part G, 2026-11-29), after the filter by storm, for the days on the map: what an
 * opportunity is, then each day's count, what was left out, the unknown-size note and its rows (the building, the
 * reasons with their distance, "Show on the map" and "File as a lead"), with "Show more"; then the precision note and
 * the caution. Each row is a list item; the list is named by its day.
 */
export function oppView(v: Any): ReactNode {
  const o = v.rtStorm && v.rtStorm.opp;
  if (!o) return null;
  const row = (x: Any) =>
    h(
      "li",
      { key: x.key, className: "rt-opprow" },
      h("span", { className: "rt-oppk", "aria-hidden": "true" }, h("svg", { "aria-hidden": "true", focusable: "false" }, h("use", { href: "#rts-opportunity-leads" })), h("b", { "aria-hidden": "true" }, "S")),
      h("div", { className: "rt-oppb" }, p("kit-p rt-oppt", x.title), p("kit-p", x.line + "."), x.near ? p("kit-p kit-muted", x.near) : null, x.past ? p("kit-p kit-muted", x.past) : null),
      h("div", { className: "kit-row" }, act("Show on the map", x.show), x.file ? act(FILE_AS_LEAD, x.file) : null),
    );
  return h(
    "section",
    { className: "rt-opps", "aria-labelledby": "rt-opps-h" },
    h("h3", { className: "kit-h3", id: "rt-opps-h" }, "Opportunity leads"),
    p("kit-p", o.what),
    p("kit-p kit-muted", o.address),
    o.off ? p("kit-p", o.off, { role: "status" }) : null,
    // UX review 5: the list follows the map when asked.
    o.days.length
      ? h(
          "label",
          { className: "rt-oppview kit-p" },
          h("input", { type: "checkbox", className: "sv-f", checked: !!o.inView, onChange: o.inViewTog }),
          " Only the leads in the map view",
        )
      : null,
    ...o.days.map((d: Any) =>
      h(
        "div",
        { className: "rt-oppday", key: d.date },
        h("h4", { className: "kit-h3", id: "rt-opps-" + d.date }, d.label),
        p("kit-p rt-oppn", d.count),
        ...d.notes.map((t: string, i: number) => p("kit-p kit-muted", t, { key: "n" + i })),
        d.none ? p("kit-p", d.none, { role: "status" }) : null,
        d.showAll ? h("div", { className: "kit-row" }, act(d.showAllLabel, d.showAll)) : null,
        d.groupsNote ? p("kit-p kit-muted", d.groupsNote) : null,
        d.groups.length
          ? h(
              "ul",
              { className: "rt-oppgroups", "aria-labelledby": "rt-opps-" + d.date },
              ...d.groups.map((g: Any) =>
                h(
                  "li",
                  { key: g.id, className: "rt-oppgroup" },
                  p("kit-p rt-oppgt", g.title + (g.inView ? " (" + g.inView + ")" : "")),
                  h(
                    "div",
                    { className: "kit-row" },
                    act("Show on the map", g.show),
                    h("button", { type: "button", className: "kit-act sv-f", "aria-expanded": g.open ? "true" : "false", "aria-controls": "rt-og-" + g.id.replace(/[^a-z0-9-]/gi, "-"), onClick: g.toggle }, g.open ? "Hide its buildings" : "Show its buildings"),
                  ),
                  g.open
                    ? h(
                        "ul",
                        { className: "rt-opplist", id: "rt-og-" + g.id.replace(/[^a-z0-9-]/gi, "-") },
                        ...g.rows.map(row),
                      )
                    : null,
                  g.more ? h("div", { className: "kit-row" }, act(g.moreLabel, g.more)) : null,
                ),
              ),
            )
          : null,
      ),
    ),
    o.filing ? p("kit-p kit-muted", o.filing) : null,
    p("kit-p kit-muted", o.precision),
    p("kit-p rt-caution", o.caution),
  );
}

/**
 * The filled page's own controls (Carson, 2026-11-29, part G; the judged layout A, Proposed), each a real button in a
 * draft-owned element the board's logic places (draft/live-maps.ts rtAttach), shown by draft/live-maps.css only while
 * the page is filled (html.pg-fill, above the phone layout). No new icon: the handle and Map key draw the kit's
 * chevron (#kitg-right), turned (the handle's points at the list it folds; not the shell's "Hide sidebar" glyph, which
 * looked the same and did something else: UX review 10).
 */
/** The list's handle, at the end of the title band (after New lead). */
export function listHandle(v: Any): ReactNode {
  const f = v.rtFill;
  if (!f) return null;
  const name = f.open ? HIDE_THE_LIST : SHOW_THE_LIST;
  return h(
    "button",
    { type: "button", id: "rt-lhandle-b", className: "rt-lhandle sv-f", "aria-label": name, title: name, "aria-expanded": f.open ? "true" : "false", "aria-controls": "rt-list", onClick: f.listTog },
    h("svg", { width: 18, height: 18, "aria-hidden": "true", focusable: "false" }, h("use", { href: "#kitg-right" })),
  );
}

/** The folded pill's switch: Properties | Storms; choosing one opens the list on that tab (judge's graft from B). */
export function listSwitch(v: Any): ReactNode {
  const f = v.rtFill;
  if (!f || f.open) return null;
  const b = (tab: string, label: string) =>
    h("button", { key: tab, type: "button", className: "rt-lsw sv-f", "aria-pressed": f.tab === tab ? "true" : "false", onClick: () => f.show(tab) }, label);
  return h("div", { className: "rt-lswitch", role: "group", "aria-label": LIST_SWITCH_LABEL }, b("props", "Properties"), b("storms", "Storms"));
}

/** The key card's button: the status lines always show; the key, the storm key and the summary while it is open. */
export function keyButton(v: Any): ReactNode {
  const f = v.rtFill;
  if (!f) return null;
  return h(
    "button",
    { type: "button", id: "rt-keyb", className: "rt-keyb sv-f", "aria-expanded": f.key ? "true" : "false", "aria-controls": f.keyIds, onClick: f.keyTog },
    h("span", null, MAP_KEY),
    h("svg", { width: 16, height: 16, "aria-hidden": "true", focusable: "false" }, h("use", { href: "#kitg-right" })),
  );
}

/**
 * The generated screen, unchanged, plus the portal into the map box while the live map is ready, and the Storms tab's
 * storm tools (S1, S2 and S4) and the calendar in their own elements (draft/storm-tools-view.ts) while the tab can put
 * a day on the map; and the filled page's handle, pill switch and Map key button in their own elements.
 */
export function withLiveMap(
  screen: Screen,
  hosts: { uiHost: HTMLElement; pickHost?: HTMLElement; perHost?: HTMLElement; nearHost?: HTMLElement; oppHost?: HTMLElement; calHost?: HTMLElement; handleHost?: HTMLElement; switchHost?: HTMLElement; keyHost?: HTMLElement },
): Screen {
  return (v) =>
    h(
      Fragment,
      null,
      screen(v),
      v.rtFill && hosts.handleHost ? createPortal(listHandle(v), hosts.handleHost) : null,
      v.rtFill && hosts.switchHost ? createPortal(listSwitch(v), hosts.switchHost) : null,
      v.rtFill && hosts.keyHost ? createPortal(keyButton(v), hosts.keyHost) : null,
      v.rt ? createPortal(railView(v), hosts.uiHost) : null,
      v.rtStorm && hosts.pickHost ? createPortal(pickerView(v), hosts.pickHost) : null,
      v.rtStorm && v.rtStorm.periodNote && hosts.perHost ? createPortal(periodView(v), hosts.perHost) : null,
      v.rtStorm && v.rtStorm.near && hosts.nearHost ? createPortal(nearView(v), hosts.nearHost) : null,
      v.rtStorm && v.rtStorm.opp && hosts.oppHost ? createPortal(oppView(v), hosts.oppHost) : null,
      v.rtStorm && v.rtStorm.cal && hosts.calHost ? createPortal(calView(v), hosts.calHost) : null,
    );
}
