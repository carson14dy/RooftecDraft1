// The test build's own page (not a design page, not pixel-gated): every screen at its app address, the View as and
// language switches, the screen states and Clear sample memory. The settings are stored in this browser only
// (draft/overrides.ts) and apply to every screen opened afterwards. Test builds only.
import { useEffect, useState } from "react";
import type { MetaFunction } from "react-router";

import { GROUPS } from "../../draft/boards";
import { clearSampleMemory, readOverrides, storeGet, storeSet, writeOverrides, type Overrides } from "../../draft/overrides";
import indexSheet from "../../draft/index.css?url";
import { addressFor } from "./addresses";

export const links = () => [{ rel: "stylesheet", href: indexSheet }];
export const meta: MetaFunction = () => [{ title: "Rooftec test build" }];

const VIEW_KEY = "rooftec.viewAs";

const WHO: [string | null, string][] = [
  [null, "As the screen sets it"],
  ["owner", "Owner (Carson)"],
  ["pm", "Project manager (Allen)"],
  ["sales-gabe", "Sales (Gabe)"],
  ["sales-eli", "Sales (Eli)"],
  ["gc", "General contractor (Jaran)"],
];

const LANGS: [string | null, string][] = [
  [null, "By person"],
  ["English", "English"],
  ["Español", "Español"],
];

// Tweak props the boards declare (data-props); each applies only to the boards that declare it.
const STATES: { key: string; label: string; options: (string | boolean)[] }[] = [
  { key: "panelState", label: "Panel state", options: ["ready", "first use", "loading", "unavailable"] },
  { key: "connection", label: "Connection", options: ["online", "offline"] },
  { key: "conflict", label: "Conflict", options: [false, true] },
  { key: "emptyStates", label: "Empty states", options: [false, true] },
  { key: "startFresh", label: "Start fresh", options: [false, true] },
  { key: "clock", label: "Clock", options: ["now", "after windows"] },
  { key: "payPage", label: "Payment page", options: ["none", "pending", "cleared by bank", "cleared by card"] },
];

function Chips(props: { label: string; id: string; items: [string | null, string][]; value: string | null; set: (v: string | null) => void }) {
  return (
    <div className="dr-row" role="radiogroup" aria-labelledby={props.id}>
      <span className="dr-l" id={props.id}>
        {props.label}
      </span>
      {props.items.map(([v, label]) => (
        <button key={label} type="button" role="radio" className="dr-chip" aria-checked={v === props.value} onClick={() => props.set(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export default function TestIndex() {
  // Storage is read after hydration (the server has none), so the first paint shows the defaults.
  const [, redraw] = useState(0);
  const [msg, setMsg] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const o: Overrides = ready ? readOverrides() : {};
  const who = ready ? storeGet(VIEW_KEY) : null;
  const update = (k: string, v: string | boolean | null) => {
    const next = readOverrides();
    if (v === null) delete next[k];
    else next[k] = v;
    writeOverrides(next);
    redraw((n) => n + 1);
  };
  return (
    <main className="dr">
      <header className="dr-head">
        <h1>Rooftec test build</h1>
        <p>
          Every screen of the pinned design, at its address in the app (plan 1.2), served by the app's own server and
          router, as the app's generated screen files on the design's sample data and the design's own screen logic.
          Sign-in and saved data are not wired to these screens yet: nothing here is a real job, price or customer, and
          what you change is kept in this browser only.
        </p>
      </header>
      <section className="dr-set" aria-labelledby="dr-set-h">
        <h2 id="dr-set-h">View settings</h2>
        <p className="dr-note">Applied to every screen you open from here. Each screen keeps its own View as bar too.</p>
        <Chips label="View as" id="dr-who-l" items={WHO} value={who} set={(v) => (storeSet(VIEW_KEY, v), redraw((n) => n + 1))} />
        <Chips label="Language" id="dr-lang-l" items={LANGS} value={typeof o.language === "string" ? o.language : null} set={(v) => update("language", v)} />
        <details className="dr-more">
          <summary>Screen states</summary>
          <div>
            {STATES.map((s) => {
              const cur = o[s.key];
              return (
                <div className="dr-st" key={s.key}>
                  <label htmlFor={"dr-st-" + s.key}>{s.label}</label>
                  <select
                    id={"dr-st-" + s.key}
                    value={cur === undefined ? "" : JSON.stringify(cur)}
                    onChange={(e) => update(s.key, e.target.value === "" ? null : (JSON.parse(e.target.value) as string | boolean))}
                  >
                    <option value="">As the screen sets it</option>
                    {s.options.map((x) => (
                      <option key={String(x)} value={JSON.stringify(x)}>
                        {typeof x === "boolean" ? (x ? "on" : "off") : x}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </details>
        <div className="dr-row">
          <button
            type="button"
            className="dr-btn"
            onClick={() => {
              const n = clearSampleMemory();
              setMsg(n ? `Cleared ${n} saved item${n === 1 ? "" : "s"}.` : "Nothing was saved.");
              redraw((x) => x + 1);
            }}
          >
            Clear sample memory
          </button>
          <span className="dr-msg" role="status">
            {msg}
          </span>
        </div>
      </section>
      <nav aria-label="Screens">
        {GROUPS.map((g) => (
          <section className="dr-grp" key={g.name}>
            <h2>{g.name}</h2>
            <ul className="dr-grid">
              {g.boards.map((b) => {
                const to = addressFor(b.file, "") ?? "/";
                return (
                  <li key={b.file}>
                    <a href={to}>
                      <span className="dr-t">{b.title}</span>
                      <span className="dr-w dr-addr">{to}</span>
                      <span className="dr-w">{b.w === 390 ? "phone, 390 wide" : "1440 wide"}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </nav>
    </main>
  );
}
