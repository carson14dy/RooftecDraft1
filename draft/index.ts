// The draft index page (SPEC 6.3): one link per board, the View as and language switches, the screen states,
// and Clear sample memory. Plain DOM; every control is named.
import "./fonts.css";
import "./index.css";

import { pageFile } from "./artifact-host";
import { GROUPS } from "./boards";
import { clearSampleMemory, readOverrides, storeGet, storeSet, writeOverrides, type Overrides } from "./overrides";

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

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

function chips(host: HTMLElement, items: [string | null, string][], current: () => string | null, set: (v: string | null) => void): void {
  const buttons: HTMLButtonElement[] = [];
  const paint = () => {
    const c = current();
    items.forEach(([v], i) => buttons[i]?.setAttribute("aria-checked", String(v === c)));
  };
  for (const [v, label] of items) {
    const b = el("button", { type: "button", role: "radio", class: "dr-chip" }, label);
    b.addEventListener("click", () => {
      set(v);
      paint();
    });
    buttons.push(b);
    host.appendChild(b);
  }
  paint();
}

function render(): void {
  const who = document.getElementById("dr-who");
  const lang = document.getElementById("dr-lang");
  const states = document.getElementById("dr-states");
  const list = document.getElementById("dr-list");
  const msg = document.getElementById("dr-msg");
  if (!who || !lang || !states || !list || !msg) return;

  chips(who, WHO, () => storeGet(VIEW_KEY), (v) => storeSet(VIEW_KEY, v));

  const update = (k: string, v: string | boolean | null) => {
    const o: Overrides = readOverrides();
    if (v === null) delete o[k];
    else o[k] = v;
    writeOverrides(o);
  };
  chips(lang, LANGS, () => {
    const v = readOverrides().language;
    return typeof v === "string" ? v : null;
  }, (v) => update("language", v));

  for (const s of STATES) {
    const row = el("div", { class: "dr-st" });
    const id = "dr-st-" + s.key;
    row.appendChild(el("label", { for: id }, s.label));
    const sel = el("select", { id });
    sel.appendChild(el("option", { value: "" }, "As the screen sets it"));
    for (const o of s.options) sel.appendChild(el("option", { value: JSON.stringify(o) }, typeof o === "boolean" ? (o ? "on" : "off") : o));
    const cur = readOverrides()[s.key];
    sel.value = cur === undefined ? "" : JSON.stringify(cur);
    sel.addEventListener("change", () => update(s.key, sel.value === "" ? null : (JSON.parse(sel.value) as string | boolean)));
    row.appendChild(sel);
    states.appendChild(row);
  }

  document.getElementById("dr-clear")?.addEventListener("click", () => {
    const n = clearSampleMemory();
    msg.textContent = n ? `Cleared ${n} saved item${n === 1 ? "" : "s"}.` : "Nothing was saved.";
    who.replaceChildren(who.firstElementChild ?? "");
    lang.replaceChildren(lang.firstElementChild ?? "");
    states.replaceChildren();
    list.replaceChildren();
    render();
  }, { once: true });

  for (const g of GROUPS) {
    const sec = el("section", { class: "dr-grp" });
    sec.appendChild(el("h2", {}, g.name));
    const ul = el("ul", { class: "dr-grid" });
    for (const b of g.boards) {
      const li = el("li");
      const a = el("a", { href: `./${pageFile(b.file)}` });
      a.appendChild(el("span", { class: "dr-t" }, b.title));
      a.appendChild(el("span", { class: "dr-w" }, b.w === 390 ? "phone, 390 wide" : "1440 wide"));
      li.appendChild(a);
      ul.appendChild(li);
    }
    sec.appendChild(ul);
    list.appendChild(sec);
  }
}

render();
