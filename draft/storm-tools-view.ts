// The Storms tab's storm tools on the draft's live Maps board (spec §5.4 S1, S2, S4; 2026-11-29): drawn into
// draft-owned elements in the pinned Storms tab, outside the map box, under Carson's allowed-differences line of
// 2026-11-28 (decision 2 (a)), and the calendar into a dialog at the page's foot. The generated screen is not edited.
// It keeps no state of its own: it draws the board's bag (v.rtStorm, from draft/live-maps.ts). createElement, not JSX.
import { createElement as h, type ReactNode } from "react";

import { CAL_CLOSE, CAL_KEY, CAL_TITLE, calendarTop, DISTANCE_FROM, KM_TILES, ONLY_NEAR, PICK_A_DATE, PICK_SEVERAL, SHOW_ON_MAP, WEEKDAYS, type CalDay } from "./storm-tools";

type Any = Record<string, any>;

const p = (cls: string, text: ReactNode, extra: Any = {}) => h("p", { className: cls, ...extra }, text);

function switchTile(label: string, on: boolean, onClick: () => void, id?: string): ReactNode {
  // Its own class (rt-tsw): the Heatmap panel's switch keeps .rt-switch to itself.
  return h("button", { type: "button", id, className: "pg-tile sv-f rt-tsw", role: "switch", "aria-checked": on ? "true" : "false", onClick }, label);
}

/**
 * S1 and S2 at the top of the pinned day list: "Pick a date…", which opens the calendar, and the switch for several
 * days at once (one day stays the default, decision 8 (a)); on the phone, "Show on the map" while a day is on (the map
 * is above the list). Then any day the pack could not read.
 */
export function pickerView(v: Any): ReactNode {
  const s = v.rtStorm as Any;
  if (!s) return null;
  return h(
    "div",
    { className: "rt-pick" },
    h(
      "div",
      { className: "kit-row" },
      // aria-controls names the dialog only while it is there.
      h("button", { type: "button", id: "rt-cal-b", className: "kit-act sv-f", "aria-haspopup": "dialog", "aria-expanded": s.cal ? "true" : "false", "aria-controls": s.cal ? "rt-cal" : undefined, onClick: s.calOpen }, PICK_A_DATE),
      s.showMap ? h("button", { type: "button", id: "rt-showmap", className: "kit-act sv-f", onClick: s.showMap }, SHOW_ON_MAP) : null,
    ),
    switchTile(PICK_SEVERAL, !!s.multi, s.multiTog, "rt-multi"),
    ...(s.unavailable || []).map((t: string, i: number) => p("kit-p", t, { key: "u" + i, role: "status" })),
  );
}

/** The Period note, right under the pinned Period tiles, while the tile would hide a packed day. */
export function periodView(v: Any): ReactNode {
  const s = v.rtStorm as Any;
  return s && s.periodNote ? p("kit-p kit-muted", s.periodNote) : null;
}

/** S4 after the "On the map" box, while a day is on: the switch, then the pinned Canvass distances and the count. */
export function nearView(v: Any): ReactNode {
  const n = v.rtStorm && v.rtStorm.near;
  if (!n) return null;
  // No name of its own: the switch inside says it, so it is not said twice.
  return h(
    "div",
    { className: "rt-near" },
    switchTile(ONLY_NEAR, !!n.on, n.tog, "rt-near-sw"),
    n.on
      ? h(
          "div",
          { className: "pg-tset", role: "group", "aria-labelledby": "rt-near-km" },
          p("pg-tlab", DISTANCE_FROM, { id: "rt-near-km" }),
          h("div", { className: "pg-tiles" }, ...KM_TILES.map((t) => h("button", { key: t, type: "button", className: "pg-tile sv-f", "aria-pressed": n.km === t ? "true" : "false", onClick: () => n.kmSet(t) }, t))),
        )
      : null,
    // The live region is there, empty, before its first words, so they are announced.
    h("div", { className: "rt-nearl", role: "status" }, ...(n.on ? n.lines || [] : []).map((t: string, i: number) => p("kit-p", t, { key: i }))),
  );
}

function dayCell(c: CalDay, pick: (d: string) => void): ReactNode {
  return h(
    "button",
    { type: "button", className: "rt-cald sv-f", "data-mark": c.mark, "data-shows": c.shows ? "true" : "false", "aria-pressed": c.on ? "true" : "false", "aria-label": c.aria, onClick: () => pick(c.date) },
    String(Number(c.date.slice(8))),
  );
}

/**
 * The calendar (S1): a month at a time, Sunday first. Only the days with stored reports or a stored radar estimate are
 * buttons, marked by shape (a dot for storm reports, a ring for a radar estimate only; filled ink while on the map),
 * with a key under the grid; every other date is plain text. The arrows step to the previous or next month that holds a
 * stored day, and name it. Esc, the close button or a press outside closes it; the focus stays inside while it is open.
 */
export function calView(v: Any): ReactNode {
  const s = v.rtStorm as Any;
  const c = s && s.cal;
  if (!c) return null;
  const days = c.days as Record<string, CalDay>;
  // The visible month starts the name (label in name, WCAG 2.5.3): "Aug 2025: show August 2025"; the arrow is hidden.
  const nav = (to: string | null, label: string, short: string, before: boolean) =>
    to
      ? h("button", { type: "button", className: "kit-act sv-f", "aria-label": `${short}: show ${label}`, onClick: () => c.go(to) }, before ? h("span", { "aria-hidden": "true" }, "‹\u00a0") : null, short, before ? null : h("span", { "aria-hidden": "true" }, "\u00a0›"))
      : h("span", { "aria-hidden": "true" });
  const style: Any = c.at ? { top: c.at.top + "px", left: c.at.left + "px" } : {};
  // After each draw (before the paint), the dialog moves up by its own height where it would run off the window: a
  // six-week month with a message line is taller than the space under "Pick a date…" on a laptop. The phone's bottom
  // sheet sets its own place (the stylesheet's !important), so this changes nothing there.
  const fit = (el: HTMLElement | null) => {
    if (!el || !c.at) return;
    const top = calendarTop(c.at.top, el.getBoundingClientRect().height, window.innerHeight) + "px";
    if (el.style.top !== top) el.style.top = top;
  };
  return [
    h("div", { key: "bg", className: "rt-calbg", onClick: c.close, "aria-hidden": "true" }),
    h(
      "section",
      // Focusable itself (-1), so a press inside it on no control keeps the focus in the dialog.
      { key: "cal", id: "rt-cal", className: "rt-cal", role: "dialog", "aria-modal": "true", "aria-labelledby": "rt-cal-h", tabIndex: -1, style, ref: fit, onKeyDown: c.key },
      h(
        "div",
        { className: "sh-ph" },
        h("h2", { id: "rt-cal-h" }, CAL_TITLE),
        h("button", { type: "button", className: "sh-x sv-f", "aria-label": CAL_CLOSE, onClick: c.close }, h("svg", { width: 14, height: 14, "aria-hidden": "true" }, h("use", { href: "#kitg-x" }))),
      ),
      // S2's opt-in here too, so several days can be picked from the calendar (the same accepted words).
      switchTile(PICK_SEVERAL, !!c.multi, c.multiTog, "rt-cal-multi"),
      h("div", { className: "rt-calnav" }, nav(c.prev, c.prevTitle, c.prevShort, true), h("h3", { id: "rt-calm", className: "rt-calm", "aria-live": "polite" }, c.title), nav(c.next, c.nextTitle, c.nextShort, false)),
      h(
        "table",
        { className: "rt-calg", "aria-labelledby": "rt-calm" },
        h("thead", null, h("tr", null, ...WEEKDAYS.map(([a, full], i) => h("th", { key: i, scope: "col", abbr: full }, h("span", { "aria-hidden": "true" }, a), h("span", { className: "sv-vh" }, full))))),
        h(
          "tbody",
          null,
          ...(c.weeks as Array<Array<string | null>>).map((w, i) =>
            h("tr", { key: i }, ...w.map((d, j) => h("td", { key: j }, d ? (days[d] ? dayCell(days[d]!, c.pick) : h("span", { className: "rt-caln" }, String(Number(d.slice(8))))) : null))),
          ),
        ),
      ),
      h(
        "ul",
        { className: "rt-calkey", "aria-label": "Calendar key" },
        h("li", null, h("span", { className: "rt-calk", "data-mark": "reports", "aria-hidden": "true" }), CAL_KEY.reports),
        h("li", null, h("span", { className: "rt-calk", "data-mark": "radar", "aria-hidden": "true" }), CAL_KEY.radar),
        h("li", null, h("span", { className: "rt-calk is-on", "aria-hidden": "true" }), CAL_KEY.on),
        h("li", null, h("span", { className: "rt-calk is-out", "aria-hidden": "true" }), CAL_KEY.out),
      ),
      p("kit-p", c.msg || "", { role: "status", className: "kit-p rt-calmsg" }),
    ),
  ];
}
