// The sample build's Settings (A50b, B3b): the live page's values builder (app/pages/settings/values.ts) on the design's fixture,
// behind the logic class the sample frame mounts. It replaces the design's own logic (the retired app/ui/legacy/Settings.logic.ts),
// as app/sample/signin-client.ts does for Sign in (A24). Not everything the board draws comes through values.ts: the overlay (below) replaces
// the keys of settingsValues() listed in docs/tasks/A50b-B3b.md ("Not done") wholesale, so on those keys, and the panes that draw them
// (Roles and visibility's sheet, Paperwork rules' sign-off and holidays, Documents' Spanish paperwork, Payments' cap switch, Data sources,
// Getting ready, Lists, Notifications, Storm and map data, Words, Your profile, Your access), the sample proves the board, not values.ts.
//
// What it does, in order:
//   1. builds a SettingsInput at runtime from the sample registry (fixtures/canvas/registry.ts) and the design's own text
//      (./settings-design.ts): the company, the settings list, the contacts, the words, the warranty and the rate groups;
//   2. calls settingsValues();
//   3. lays the design-only state over the result, here and nowhere else: the Website pane (moved to Tools, A23), the Your access
//      pane, the unbuilt parts (the question lists, the retire reasons, the storm alert, the device alerts, the role notices, the
//      licence expiry), the `has*` gates switched on (the board draws a gated part unless its flag is false), and the pictures'
//      own sample sentences where the live page's words differ (each one is a B3a decision in docs/tasks/A50b-B3a.md).
//
// The base class: the sample frame reads the shell's `sh*` values and state from the board's own ShellLogic instance
// (app/sample/office.tsx, sampleFrameInput), so this class extends ShellLogic. The caller (./screen.tsx) hands it over from its
// glob of app/ui/legacy, so no app file imports the generated shell logic. The exit condition for retiring ShellLogic is in
// docs/briefs/a50b-shell.md. Test builds only; the production app never imports app/sample/.
import {
  ACCESS, CITY_DATA, COMPANY, GRANTS, HOLIDAYS, LEAD_SOURCES, PEOPLE, QUESTIONS, RETIRE_REASONS, ROLE_ROWS, SETTINGS, STORMS, VIEWERS, WARRANTY, WORDING, WORDS,
  gone, language, licOf, may, person, revTotals, role, roleRows, story, usd, wording,
} from "../../fixtures/canvas/registry";
import { settingsValues, type SettingsInput, type SettingsLine, type SettingsPageData } from "../pages/settings/values";
import { settingChip } from "../kit/SettingChip";
import type { Viewer } from "../lib/viewer";
import type { LogicClass } from "../ui/dc";
import * as D from "./settings-design";

// The sample registry and the design logic are untyped data: its values are read as they come.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Ctor = new (props?: Any) => Any;

/** The shell logic module the sample screen loads from app/ui/legacy (the design's own shared shell logic). */
export interface ShellModule {
  ShellLogic: LogicClass;
  setPage(page: unknown): void;
}

const PAGE = { file: "Settings.dc.html", title: "Settings", nav: null, frame: null, tab: null, defaultJob: null, area: null };

const ROLE_KEYS = ["owner", "pm", "sales", "gc"] as const;
const cap = (t: string) => String(t).replace(/^./, (c) => c.toUpperCase());
const hold = (on: boolean, text: string) => (on ? text : "");
/** Every story fact (the sample registry's typing asks for a key). */
const facts = (): Any => (story as unknown as () => Any)();
const usd0 = usd as unknown as (n: number) => string;
const putFact = story as unknown as (key: string, value: unknown) => void;

/** The viewer the live builder reads: the seat, the name and the role's name (the rest is the frame's). */
/** A story fact that is a record (the Pricebook's custom.<ID> and proposed.<ID>), else null. */
const recOf = (v: unknown): Any => (v && typeof v === "object" ? v : null);

function viewerOf(who: string): Viewer {
  const me = person(who) as Any;
  return { seat: me.role, name: me.name, roleName: me.roleName, initials: me.init, id: me.id, userId: me.id } as unknown as Viewer;
}

export function sampleSettings(shell: ShellModule, opts: { onAddress?: () => void } = {}): LogicClass {
  shell.setPage(PAGE);
  const Base = shell.ShellLogic as unknown as Ctor;
  class SampleSettings extends Base {
    static page = PAGE;
    _pgRingT: ReturnType<typeof setTimeout> | undefined;
    _pgSrcT: ReturnType<typeof setInterval> | undefined;
    _pgStory: Any = {};
    $gone = false;

    // ---- the panes and the address
    pgFromHash(raw: string) {
      raw = String(raw || "");
      if (raw.indexOf("set-") === 0) {
        const k = raw.slice(4);
        const s = SETTINGS.find((x: Any) => x.id === k || this.kitSetKey(x) === this.shK(k));
        return { pane: "rates", ring: s ? this.kitSetKey(s) : "" };
      }
      return [...D.PANE_IDS, ...D.MINE_IDS].some((p) => p === raw) ? { pane: raw, ring: "" } : null;
    }
    pageState() {
      let raw = "";
      try {
        raw = String(window.location.hash || "").replace(/^#/, "");
      } catch {
        // no window: the first pane
      }
      const h = this.pgFromHash(raw) || { pane: "company", ring: "" };
      return {
        pgPane: h.pane, pgRing: h.ring, pgSet: {}, pgDet: "", pgSk: "", pgMode: "set", pgF: {}, pgE: {}, pgMsg: "", pgFocus: "", pgHol: false,
        pgWy: null, pgWyE: "", pgWyEdit: false, pgMfg: null, pgCapOff: false, pgRp: null, pgRpPick: "", pgSrc: {}, pgAlertKm: null, pgAlertE: "",
        pgLic: null, pgQ: null, pgLs: null, pgWq: "", pgWch: false, pgWn: 25, pgWk: "", pgWv: null,
      };
    }
    pgGo(pane: string) {
      if ((this.state || {}).pgPane === pane) return;
      this.setState({ pgPane: pane, pgRing: "" });
      try {
        window.history.replaceState(null, "", "#" + pane);
      } catch {
        // no history: the pane still opens
      }
    }
    pgHash() {
      let raw = "";
      try {
        raw = String(window.location.hash || "").replace(/^#/, "");
      } catch {
        // no window
      }
      const h = this.pgFromHash(raw);
      if (!h) return;
      if ((this.state || {}).shPop) this.shClose(true);
      this.setState({ pgPane: h.pane, pgRing: h.ring }, () => {
        if (h.ring) this.pgRingGo();
      });
    }
    // Under 820 px the pane list is a sideways strip: keep the open pane's button in view inside it, never scrolling the page. It runs once the
    // faces the page asked for have loaded: the board draws before its faces have loaded, and the measure fell on the fallback font.
    pgNavShow() {
      void document.body.offsetWidth; // lay the page out, so every face it uses is asked for
      void document.fonts.ready.then(() => {
        if (this.$gone) return;
        try {
          const b = document.querySelector('.pg-nav [aria-current="page"]');
          const u = b && b.closest("ul");
          if (!u || u.scrollWidth <= u.clientWidth) return;
          const bb = b.getBoundingClientRect();
          const ub = u.getBoundingClientRect();
          if (bb.left < ub.left) u.scrollLeft -= ub.left - bb.left + 4;
          else if (bb.right > ub.right) u.scrollLeft += bb.right - ub.right + 4;
        } catch {
          // the strip is not on screen
        }
      });
    }
    // A `#set-<ID>` link rings its row on the Rates pane: a first pass scrolls the row to the middle of the window, a second only focuses
    // it. Both run after the faces have loaded, so the row lands the same on every load; neither runs after the board has unmounted.
    // Which of the sample's and the design's timing is right is an open question for Carson (docs/tasks/A7a.md); no picture covers a `#set-` address.
    pgRingGo() {
      clearTimeout(this._pgRingT);
      const go = (first: boolean) => {
        try {
          const row = document.querySelector('[data-set="' + (this.state || {}).pgRing + '"]');
          if (!row) return;
          const b = row.querySelector("button");
          const a = document.activeElement;
          if (!first && a && a !== document.body && a.id !== "pg-h1") return; // a second pass only when the shell's mount focus took it back
          if (first) row.scrollIntoView({ block: "center" });
          if (b) b.focus({ preventScroll: true });
        } catch {
          // the row is not on screen
        }
      };
      void document.body.offsetWidth;
      void document.fonts.ready.then(() => {
        if (this.$gone) return;
        setTimeout(() => go(true), 60);
        setTimeout(() => go(false), 320);
        this._pgRingT = setTimeout(() => this.setState({ pgRing: "" }), 2000);
      });
    }
    pgMount() {
      this.$gone = false;
      if ((this.state || {}).pgRing) this.pgRingGo();
      setTimeout(() => this.pgNavShow(), 60);
      // A hand-typed or bookmarked address can name a pane other than the one its hash opens (/settings#set-LAB-4 opens Rates): the
      // address is written to match, as after a pane button (the frame's wrapper writes it after a pane button, app/sample/office.tsx).
      opts.onAddress?.();
    }
    pgUnmount() {
      this.$gone = true;
      clearTimeout(this._pgRingT);
      clearInterval(this._pgSrcT);
    }
    pgUpdate(p: Any) {
      const st = this.state || {};
      if (st.pgFocus && st.pgFocus !== p.pgFocus) {
        const el = this.shEl(st.pgFocus);
        if (el) el.focus();
        this.setState({ pgFocus: "" });
      }
      if (st.pgPane !== p.pgPane) setTimeout(() => this.pgNavShow(), 0);
      if (p.kitHash && st.kitHash !== p.kitHash) this.pgHash();
    }

    // ---- the values
    pageVals() {
      const st = (this.state || {}) as Any;
      this._pgStory = facts();
      const who: string = st.shWho;
      const R = role(who) as (typeof ROLE_KEYS)[number];
      const owner = R === "owner";
      const pn = this.shPanel();
      const offline = !!this.shOffline();
      const input = this.inputFor(st, who, owner, pn, offline);
      const out = { ...settingsValues(input) } as Any;
      return this.overlay(out, st, who, R, owner, pn, offline);
    }

    /** The settings list as the sample registry holds it: one line for each, the recorded value over the signed one. */
    lineOf(s: Any): SettingsLine {
      const rec = this.pgRec(s);
      const cleared = !!(rec && rec.cleared);
      const r = cleared ? null : rec;
      const known = !cleared && (!!r || s.status !== "Unknown");
      const cu = this.pgCustom(s);
      return {
        id: s.id || this.kitSetKey(s), name: s.name, status: s.status, word: known ? (s.status === "Unknown" ? "Set" : s.status) : "Unset", setters: [s.who],
        typeable: this.pgAct(s) === "set", source: cu ? "custom" : known ? "signed" : "unknown", ...(cu ? { value: cu.value, signedValue: s.value } : known ? { value: r ? r.show : s.value } : {}),
      };
    }
    /** The Pricebook's price over a rate row's default (story fact custom.<ID>): only the rows that carry a default take one. */
    pgCustom(s: Any): Any {
      return this.pgPbRows().indexOf(this.kitSetKey(s)) >= 0 ? recOf((this._pgStory || facts())["custom." + s.id]) : null;
    }
    pgProposed(s: Any): Any {
      return this.pgPbRows().indexOf(this.kitSetKey(s)) >= 0 ? recOf((this._pgStory || facts())["proposed." + s.id]) : null;
    }
    pgPbRows() {
      return D.PB_ROWS;
    }
    // Rows that take a value or an answer: Carson's rows take a value, counsel's and the CPA's take their recorded answer.
    pgAct(s: Any) {
      if (this.pgPbRows().indexOf(this.kitSetKey(s)) >= 0) return "";
      if (s.who !== "Carson") return "answer";
      if (/^rule/.test(s.format) || s.id === "MNY-8") return "";
      return "set";
    }
    // The value recorded on this page (state mirror first, so it still shows when browser storage is blocked), else the story fact.
    pgRec(s: Any) {
      const k = this.kitSetKey(s);
      const m = (this.state || {}).pgSet || {};
      if (Object.prototype.hasOwnProperty.call(m, k)) return m[k] || null;
      const v = (this._pgStory || facts())["setting." + (s.id || k)];
      return v && typeof v === "object" ? v : null;
    }

    inputFor(st: Any, who: string, owner: boolean, pn: Any, offline: boolean): SettingsInput {
      const f = this._pgStory;
      const ci = f["company.identity"] || st.kitCompany || {};
      const lic2 = ci.lic2 || (f["licence.1"] && f["licence.1"].number) || COMPANY.exciseLicence;
      const lic1 = ci.lic1 || COMPANY.cityLicence;
      const wS = SETTINGS.find((x: Any) => this.kitSetKey(x) === "WARRANTY") as Any;
      const wR0 = this.pgRec(wS);
      const wUnset = (wR0 && wR0.cleared) || (!wR0 && pn.first);
      const data: SettingsPageData = {
        company: { name: COMPANY.name, time_zone: D.TIME_ZONE, legal_name: ci.legal || COMPANY.legalName, legal_address: ci.laddr || COMPANY.legalAddress, city_license_no: lic1, excise_license_no: lic2, labor_warranty_years: null },
        legal: { values: { businessForm: null, legalName: null, signerName: null, signerTitle: null }, contacts: { companyPhone: ci.phone || COMPANY.phone, companyEmail: ci.email || COMPANY.email, supportEmail: COMPANY.support } },
        settings: { settings: SETTINGS.map((s: Any) => this.lineOf(s)) },
        rates: { custom: (SETTINGS as Any[]).filter((s) => this.pgCustom(s)).map((s) => s.id || this.kitSetKey(s)) },
        backups: { notice: { level: "ok", message: "" }, runs: [] },
        laborWarranty: { years: wUnset ? null : wR0 ? Number(wR0.value) : WARRANTY.years, display: "", suggestion: { defaultYears: WARRANTY.years, otherYears: WARRANTY.other } },
        booking: { email: COMPANY.bookingContact, phone: null },
        city: { permits: { store: null, lastRun: null, message: null }, parcels: { store: null, lastRun: null, message: null }, lastUpload: null, credit: CITY_DATA.credit },
        notices: { choices: [] },
        storm: { sources: [] },
        words: { files: { en: Object.fromEntries(WORDS.map((r: string[]) => [r[0], r[2]])), es: Object.fromEntries(WORDS.map((r: string[]) => [r[0], r[3]])) }, changes: { en: {}, es: {} } },
        me: { language: language(person(who).id) === "English" ? "en" : "es" },
      };
      const actions = {
        go: (p: string) => this.pgGo(p),
        retry: () => pn.retry?.(),
        editCompany: (e?: unknown) => this.kitOpen("P-60", e),
        openSetting: () => {},
        restoreRate: () => {},
        setLaborWarranty: (years: number | null) => this.setWarranty(years),
        exportRecords: (e?: unknown) => this.kitOpen("P-120", e, {}, { kitExp: "company" }),
      };
      const rev = st.shRev || {};
      const m7 = this.pgRec(SETTINGS.find((x: Any) => this.kitSetKey(x) === "MNY7") as Any);
      const capOn = !!m7 && !st.pgCapOff;
      return {
        viewer: viewerOf(who),
        pane: st.pgPane,
        data,
        actions,
        // The Show revenue totals rows are the frame's own in the live app; here the design's four, from the frame's state.
        bag: { shRevRows: (roleRows as () => Any[])().map((r) => ({ id: "sv-rev-" + r[0], role: r[1], who: r[2], on: rev[r[0]] ? "true" : "false", toggle: () => {} })) },
        ui: { wyEdit: !!st.pgWyEdit, wyVal: st.pgWy ?? null, wyErr: st.pgWyE || "", wq: st.pgWq || "", wch: !!st.pgWch, wn: st.pgWn || 25 },
        onUi: (p: Any) => {
          const o: Any = {};
          if ("wyEdit" in p) o.pgWyEdit = p.wyEdit;
          if ("wyVal" in p) o.pgWy = p.wyVal;
          if ("wyErr" in p) o.pgWyE = p.wyErr;
          if ("wq" in p) o.pgWq = p.wq;
          if ("wch" in p) o.pgWch = p.wch;
          if ("wn" in p) o.pgWn = p.wn;
          this.setState(o);
        },
        offline,
        layout: {
          panes: owner ? D.PANE_IDS.filter((p) => p !== "website") : undefined, mine: [...D.MINE_IDS], backupSection: false, groups: D.GROUP_LIST,
          roles: { cols: (roleRows as () => Any[])().map((r, i) => ({ name: r[1], who: i === 0 ? r[2] + D.FIXED_TAIL : r[2] })), rows: this.matrixRows(st, offline) },
          // Payments stay off until the deposit cap has a value (a recorded decision, the same for the live page).
          payments: { state: capOn ? D.ON_CAP : D.OFF_CAP, on: capOn, dis: !m7 || offline, line: !m7 ? D.CAP_UNSET : capOn ? D.CAP_ON + m7.show + "." : D.CAP_OFF },
        },
      };
    }

    /** The Roles matrix rows as the live builder takes them: the design's cells, without the presses (those are laid over after). */
    matrixRows(st: Any, offline: boolean) {
      const why = (r: Any) => r[3];
      return this.mxRows().map((rw) => ({
        thing: rw[0], why: why(rw),
        cells: (rw[2] as Any[]).map((c, i) => {
          const k = ROLE_KEYS[i]!;
          const area = rw[1];
          if (c[0] === "L") return { v: c[1], lock: true, ctl: false, sw: false, sub: i > 0 && c[2] ? c[2] : "", sr: D.FIXED_DOT + (i === 0 ? D.OWNER_FIXED : c[2] || rw[3]) };
          if (c[0] === "V") {
            const now = this.rpCur(k, area, c[1], c[2]);
            const gate = area === "commission" && k === "gc" && this.rpCur("gc", "amounts", "none", ["none", "read"]) === "none";
            return { v: this.pgLvl(area, gate ? "none" : now), lock: false, ctl: true, sw: false, sub: gate ? D.ADD_AMOUNTS_FIRST : now !== c[1] ? D.CHANGED : "", sr: "" };
          }
          const on = this.rpCur(k, area, c[1] ? "do" : "none", ["do", "none"]) === "do";
          return { v: on ? c[2] : c[3], lock: false, ctl: false, sw: true, sub: on !== c[1] ? D.CHANGED : "", sr: "" };
        }),
      }));
    }

    // ---- Roles and visibility: a cell is ['L', words, reason] fixed; ['V', default, levels] a level; ['S', default on, words when on, words when off] a switch.
    // A change writes roleperm.<role>.<area>; the row's default clears it. "totals" follows Show revenue totals; the approve rows are fixed locks.
    mxRows(): Any[] {
      const L = (v: string, why?: string) => ["L", v, why || ""];
      const V = (d: string, o: string[]) => ["V", d, o];
      const Sw = (d: boolean, on?: string, off?: string) => ["S", d, on || D.YES, off || D.NO];
      const sales = Object.keys(PEOPLE).filter((k) => (PEOPLE as Any)[k].role === "sales" && !gone(k)).map((k) => (PEOPLE as Any)[k].name).join(D.OR) || D.SALES_WORD;
      const M = D.MX;
      return [
        [M.totals, "totals", [L(M.when), L(M.when), L(M.when), L(M.when)], M.totalsWhy],
        [M.amounts, "amounts", [L(M.full), V("read", ["none", "read"]), V("own", ["none", "own", "read"]), V("none", ["none", "read"])], M.amountsWhy],
        [M.commission, "commission", [L(M.full), V("none", ["none", "read"]), V("own", ["none", "own", "read"]), V("none", ["none", "read"])], ""],
        [M.cost, "cost", [L(M.full), V("none", ["none", "read", "do"]), V("none", ["none", "read", "do"]), V("do", ["none", "read", "do"])], sales + M.costWhy],
        [M.margin, "margin", [L(M.full), V("none", ["none", "read"]), V("none", ["none", "read"]), V("none", ["none", "read"])], ""],
        [M.payments, "payments", [L(M.amountsWord), V("word", ["none", "word", "read"]), V("word", ["none", "word", "read"]), V("word", ["none", "word", "read"])], M.paymentsWhy],
        [M.approveQ, "approveQ", [L(M.yes), L(M.yes), L(M.no), L(M.no)], M.approveQWhy],
        [M.approveCO, "approveCO", [L(M.yes), L(M.no), L(M.no), L(M.no)], M.approveCOWhy],
        [M.assign, "assign", [L(M.yes), Sw(true), Sw(false), Sw(false)], ""],
        [M.send, "send", [L(M.yes), Sw(true), Sw(true, M.ownJobs), L(M.no, M.sendWhy)], M.sendNote],
        [M.readiness, "readiness", [L(M.yes), Sw(true), Sw(false, M.yes, M.readinessGrant), Sw(true, M.assignedJobsOn)], ""],
        [M.crewphone, "crewphone", [L(M.no), Sw(false), Sw(false), Sw(true, M.assignedJobs)], ""],
      ];
    }
    rpCur(k: string, area: string, d: string, list: string[]) {
      const x = (this._pgStory || facts())["roleperm." + k + "." + area];
      return list.indexOf(x) >= 0 ? x : d;
    }
    pgLvl(area: string, x: string) {
      const l: Any = { none: D.LVL_NONE, own: D.LVL_OWN, read: area === "payments" ? D.LVL_READ_AMOUNTS : D.LVL_READ, do: D.LVL_FULL, word: D.LVL_WORD };
      return l[x] || x;
    }
    pgRpApply() {
      const st = (this.state || {}) as Any;
      const rp = st.pgRp;
      if (!rp || this.shOffline()) return;
      const pick = st.pgRpPick;
      const now = this.rpCur(rp.role, rp.area, rp.def, rp.opts);
      if (pick === now) {
        this.setState({ shDirty: false }, () => this.shClose(true));
        return;
      }
      const key = "roleperm." + rp.role + "." + rp.area;
      const old = facts()[key];
      const val = pick === rp.def ? false : pick;
      if (st.kitBusy) return;
      const words = (x: string) => (rp.kind === "S" ? (x === "do" ? rp.yes : rp.no) : this.pgLvl(rp.area, x));
      this.kitRun(() => {
        putFact(key, val);
        this.setState({ shStory: facts() });
        this.kitDone(rp.thing + D.FOR + rp.roleName + ": " + words(pick) + D.APPLIES_NEXT, () => { putFact(key, old === undefined ? false : old); this.setState({ shStory: facts() }); });
      });
    }
    revToggle(k: string, e: Any, rn: (k: string) => string) {
      if (this.shOffline()) return;
      const S = () => (this.state || {}) as Any;
      if ((S().shRev || {})[k]) {
        revTotals(k, false);
        this.setState({ shRev: { ...S().shRev, [k]: false } });
        this.shToast(D.REV_OFF + rn(k), () => { revTotals(k, true); this.setState({ shRev: { ...S().shRev, [k]: true } }); });
        return;
      }
      this.kitOpen("P-118", e, {}, { kitRevRole: k });
    }

    // ---- Notifications: [key, label, defaults owner / pm / sales / gc]; null is not offered, 'L' is always on.
    noticeOn(r: Any, i: number) {
      const d = r[2][i];
      const f = (this._pgStory || facts())["notice." + ROLE_KEYS[i] + "." + r[0]];
      if (d === null) return null;
      if (d === "L") return true;
      return f === "on" ? true : f === "off" ? false : d;
    }
    payLine(id: string) {
      const r = facts()[id + ".payRate"];
      return r && r.rate ? usd0(Number(r.rate)) + D.PAY_A_SQUARE : D.PAY_NOT_SET;
    }
    // D112.6: "Gabe and Eli: on file through Dec 31, 2026; Carson and Allen: not on file", built from licOf for each canvasser still on the team.
    pgPeddler() {
      const g: Any[] = [];
      for (const p of ["gabe", "eli", "carson", "allen"].filter((x) => !gone(x))) {
        const l = (licOf as (id: string) => Any)(p);
        const wd = l.on ? D.ON_FILE + (l.last ? D.THROUGH + l.last : "") : D.NOT_ON_FILE;
        const x = g.find((y) => y.w === wd);
        const n = (PEOPLE as Any)[p].name.split(" ")[0];
        if (x) x.n.push(n);
        else g.push({ w: wd, n: [n] });
      }
      return g.map((y) => (y.n.length > 1 ? y.n.slice(0, -1).join(", ") + D.AND + y.n[y.n.length - 1] : y.n[0]) + ": " + y.w).join("; ");
    }

    // ---- A setting: the detail (PG-119) and the set or answer sheet (PG-SET)
    pgDetailOpen(k: string, e?: Any) {
      this.shOpen("PG-119", e && e.currentTarget ? e.currentTarget : null, { pgDet: k });
    }
    pgSetOpen(k: string, mode: string, e?: Any) {
      const f = { value: "", eff: D.EFF_DATE, who: mode === "set" ? (person("owner") as Any).name : "", note: "", file: null };
      this._pgF0 = { ...f };
      this.shOpen("PG-SET", e && e.currentTarget ? e.currentTarget : null, { pgSk: k, pgMode: mode, pgF: f, pgE: {}, pgMsg: "", kitBusy: false, kitStale: false, kitStaleOk: false });
    }
    pgNumFormat(f: string) {
      return D.NUM_FORMATS.indexOf(f) >= 0;
    }
    pgCheck(s: Any, v: string) {
      if (!this.pgNumFormat(s.format)) return "";
      const t = v.replace(/[$,%\s]/g, "").replace(/(days?|years?|m|mph|hours?|GB|MB)$/i, "");
      if (!/^\d+(\.\d{1,2})?$/.test(t)) return D.ENTER_NUMBER_A + s.format + D.ENTER_NUMBER_B;
      const n = Number(t);
      if (D.WHOLE_FORMATS.indexOf(s.format) >= 0 && !/^\d+$/.test(t)) return D.ENTER_WHOLE;
      if (s.format === D.YEARS_FORMAT && (n < 1 || n > 99)) return D.ENTER_YEARS;
      if (s.id === "PRC-6" && n >= 100) return D.MARGIN_REFUSED;
      return "";
    }
    pgShow(s: Any, v: string) {
      if (!this.pgNumFormat(s.format)) return v;
      const n = Number(v.replace(/[$,%\s]/g, "").replace(/(days?|years?|m|mph|hours?|GB|MB)$/i, ""));
      const fm = s.format as string;
      const pl = (wd: string) => n + " " + wd + (n === 1 ? "" : "s");
      if (/^dollars per square/.test(fm)) return usd0(n) + D.PER_SQUARE;
      if (fm === D.PROFIT_FORMAT) return n + D.PERCENT_OF_PROFIT;
      if (/^percent/.test(fm)) return n + "%";
      const U: Any = { days: pl("day"), "business days": pl("business day"), hours: pl("hour"), "square feet": n + D.SQ_FT, meters: n + " m", gigabytes: n + " GB", megabytes: n + " MB", count: String(n), [D.YEARS_FORMAT]: pl("year"), "miles per hour": n + " mph" };
      return U[fm] || v;
    }
    pgDateOk(t: string) {
      return /^[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}$/.test(String(t || "").trim());
    }
    pgDate(t: string): Date | null {
      const m = String(t || "").trim().match(/^([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/);
      const mo = m ? D.MONTHS.indexOf(m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1, 3).toLowerCase()) : -1;
      return m && mo >= 0 ? new Date(Number(m[3]), mo, Number(m[2])) : null;
    }
    // A file field: PDF, JPEG or PNG up to 50 MB. ok(meta) or bad(message).
    pgFileRead(e: Any, ok: (m: Any) => void, bad: (m: string) => void) {
      const f0 = e && e.target && e.target.files ? e.target.files[0] : null;
      if (!f0) return;
      const good = /^(application\/pdf|image\/jpeg|image\/png)$/.test(f0.type) || /\.(pdf|jpe?g|png)$/i.test(f0.name);
      const mb = f0.size / 1048576;
      if (!good || mb > 50) {
        bad(!good ? D.FILE_TYPE : D.FILE_BIG);
        return;
      }
      ok({ name: f0.name, size: mb < 1 ? Math.max(1, Math.round(f0.size / 1024)) + " KB" : mb.toFixed(1) + " MB" });
    }
    // A City permit export: any file name ending .csv, .xlsx or .xls, up to 50 MB.
    pgFileReadAny(e: Any, ok: (m: Any) => void, bad: (m: string) => void) {
      const f0 = e && e.target && e.target.files ? e.target.files[0] : null;
      if (!f0) return;
      if (!/\.(csv|xlsx|xls)$/i.test(f0.name)) {
        bad(D.EXPORT_TYPE);
        return;
      }
      if (f0.size / 1048576 > 50) {
        bad(D.FILE_BIG);
        return;
      }
      ok({ name: f0.name });
    }
    // A short fingerprint of a text, shown as "abcd…ef01" like the registry's.
    pgFp(t: string) {
      let h = 2166136261;
      for (let i = 0; i < t.length; i++) {
        h ^= t.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
      const x = ("0000000" + h.toString(16)).slice(-8);
      return x.slice(0, 4) + "…" + x.slice(4);
    }
    pgSetSave() {
      const st = (this.state || {}) as Any;
      const S = () => (this.state || {}) as Any;
      const s = this.kitSetting(st.pgSk);
      const F = st.pgF || {};
      const ans = st.pgMode === "answer";
      const E: Any = {};
      if (!s || this.shOffline() || st.kitBusy) return;
      const v = String(F.value || "").trim();
      if (!v) E.value = ans ? D.ENTER_ANSWER : D.ENTER_VALUE;
      else if (!ans) {
        const er = this.pgCheck(s, v);
        if (er) E.value = er;
      }
      if (!this.pgDateOk(F.eff)) E.eff = D.ENTER_DATE;
      if (!ans && !String(F.who || "").trim()) E.who = D.ENTER_WHO;
      if (ans && !F.file) E.file = D.ATTACH_ANSWER;
      const keys = Object.keys(E);
      if (keys.length) {
        this.setState({ pgE: E, pgMsg: D.NOT_SAVED + E[keys[0]!], pgFocus: "pg-f-" + keys[0] });
        return;
      }
      this.kitSave(() =>
        this.kitRun(() => {
          const k = st.pgSk;
          const old = this.pgRec(s);
          const rec = { value: v, show: ans && this.pgCheck(s, v) ? v : this.pgShow(s, v), eff: String(F.eff).trim(), who: ans ? s.who : String(F.who).trim(), note: String(F.note || "").trim(), file: F.file ? F.file.name : "", mode: ans ? "answer" : "set", at: D.STAMP };
          this.kitSetFact(s, rec);
          this.setState({ pgSet: { ...S().pgSet, [k]: rec } });
          if (ans) {
            this.kitDone(s.name + D.ANSWER_RECORDED, null, true);
            return;
          }
          this.kitDone(s.name + D.IS_SET_TO + rec.show + D.APPLIES_NEW, () => { this.kitSetFact(s, old || false); this.setState({ pgSet: { ...S().pgSet, [k]: old || false } }); });
        }),
      );
    }

    // ---- Labor warranty (Documents): a recorded value or the cleared state, over the registry's own.
    wPut(rec: Any, text: string, back: Any) {
      const wS = SETTINGS.find((x: Any) => this.kitSetKey(x) === "WARRANTY") as Any;
      const S = () => (this.state || {}) as Any;
      this.kitSetFact(wS, rec);
      this.setState({ pgSet: { ...S().pgSet, WARRANTY: rec || false }, pgWy: null, pgWyE: "", pgWyEdit: false });
      this.shToast(text, () => { this.kitSetFact(wS, back); this.setState({ pgSet: { ...S().pgSet, WARRANTY: back || false } }); });
    }
    setWarranty(years: number | null) {
      if (this.shOffline()) return;
      const wS = SETTINGS.find((x: Any) => this.kitSetKey(x) === "WARRANTY") as Any;
      const was = this.pgRec(wS);
      if (years === null) {
        this.wPut({ cleared: true, value: "", show: D.NOT_SET_LOWER, mode: "set", at: D.STAMP }, D.WARRANTY_CLEARED, was);
        return;
      }
      const t = String(years);
      this.wPut({ value: t, show: this.pgShow(wS, t), eff: D.EFF_DATE, who: (person("owner") as Any).name, note: "", file: "", mode: "set", at: D.STAMP }, D.WARRANTY_SET_A + this.pgShow(wS, t) + D.WARRANTY_SET_B, was);
    }

    // ---- Spanish paperwork (D99): versions in story wording.<paper>.es; the approved one is in use, a new one waits for the Owner or an Admin.
    pgWvList(p: string): Any[] {
      return ([] as Any[]).concat(facts()["wording." + p + ".es"] || []).filter((x) => x && x.n);
    }
    wvApprove(w0: Any, wait: Any[]) {
      if (this.shOffline()) return;
      const f = facts();
      const list = this.pgWvList(w0.paper);
      const n = wait[wait.length - 1].n;
      const old = f["wording." + w0.paper + ".es"];
      const owner = (person("owner") as Any).name;
      putFact("wording." + w0.paper + ".es", list.map((x) => (x.n === n ? { ...x, state: "approved", ok: owner, okAt: D.STAMP } : x)));
      this.setState({ shStory: facts() });
      this.shToast(w0.name + ": " + D.VERSION_L + n + D.APPROVED_IN_USE, () => { putFact("wording." + w0.paper + ".es", old === undefined ? false : old); this.setState({ shStory: facts() }); });
    }
    pgWvSave() {
      const st = (this.state || {}) as Any;
      const p = st.pgWv;
      const F = st.pgF || {};
      if (!p || this.shOffline() || st.kitBusy) return;
      const t = String(F.text || "").trim();
      if (t.length < 20) {
        this.setState({ pgE: { text: D.PASTE_TEXT }, pgMsg: D.NOT_SAVED + D.PASTE_TEXT, pgFocus: "pg-f-text" });
        return;
      }
      this.kitRun(() => {
        const list = this.pgWvList(p);
        const n = Math.max(1, ...list.map((x) => x.n)) + 1;
        const old = facts()["wording." + p + ".es"];
        putFact("wording." + p + ".es", list.concat([{ n, text: t, note: String(F.note || "").trim(), fp: this.pgFp(t), by: (person("owner") as Any).name, at: D.STAMP, state: "waiting" }]));
        this.setState({ shStory: facts(), shDirty: false, kitBusy: false }, () => {
          this.shClose(true);
          this.shToast(D.VERSION + n + D.IS_WAITING + (wording as (p: string) => Any)(p).version + D.STAYS_IN_USE, () => { putFact("wording." + p + ".es", old === undefined ? false : old); this.setState({ shStory: facts() }); });
        });
      });
    }

    // ---- Data sources (D106 to D109): refresh on a press only, never on a timer; the sample refresh counts to a result.
    pgSrcRun(k: string) {
      const st = (this.state || {}) as Any;
      const S = () => (this.state || {}) as Any;
      if (this.shOffline() || ((st.pgSrc || {})[k] || {}).busy) return;
      const down = this.shPanel().unavailable;
      const put = (o: Any) => this.setState({ pgSrc: { ...S().pgSrc, [k]: { ...((S().pgSrc || {})[k] || {}), ...o } } });
      put({ busy: true, pct: 0, res: "" });
      clearInterval(this._pgSrcT);
      let n = 0;
      this._pgSrcT = setInterval(() => {
        n += 20;
        if (n < 100) {
          put({ pct: n });
          return;
        }
        clearInterval(this._pgSrcT);
        const L = D.SRC_LINES;
        put({ busy: false, pct: 100, down, res: down ? "" : k === "permits" ? L.permitsDone : k === "parcels" ? L.parcelsDone : L.upload });
        if (!down && k === "upload") {
          putFact("sources.permitExport", { name: (S().pgSrc.upload || {}).name || "", at: D.STAMP });
          this.setState({ shStory: facts() });
        }
      }, 260);
    }

    // ---- Getting ready: a licence on file, a question answered.
    pgLicSave() {
      const S = () => (this.state || {}) as Any;
      const s1 = S();
      const F = s1.pgF || {};
      const E: Any = {};
      if (!s1.pgLic || this.shOffline() || s1.kitBusy) return;
      if (!String(F.number || "").trim()) E.number = D.ENTER_LICENSE_NO;
      if (!this.pgDateOk(F.issued)) E.issued = D.ENTER_ISSUED;
      if (!this.pgDateOk(F.expires)) E.expires = D.ENTER_EXPIRES;
      if (!F.file) E.file = D.ATTACH_LICENSE;
      const ks = Object.keys(E);
      if (ks.length) {
        this.setState({ pgE: E, pgMsg: D.NOT_SAVED + E[ks[0]!], pgFocus: "pg-f-" + ks[0] });
        return;
      }
      const i = s1.pgLic.i;
      const nm = s1.pgLic.name;
      this.kitRun(() => {
        putFact("licence." + i, { number: String(F.number).trim(), issued: String(F.issued).trim(), expires: String(F.expires).trim(), file: F.file.name });
        this.setState({ shStory: facts() });
        this.kitDone(nm + D.IS_ON_FILE, () => { putFact("licence." + i, false); this.setState({ shStory: facts() }); });
      });
    }
    pgAnsSave() {
      const S = () => (this.state || {}) as Any;
      const s1 = S();
      const F = s1.pgF || {};
      const E: Any = {};
      if (!s1.pgQ || this.shOffline() || s1.kitBusy) return;
      if (!this.pgDateOk(F.date)) E.date = D.ENTER_DATE;
      if (!F.file) E.file = D.ATTACH_ANSWER;
      const ks = Object.keys(E);
      if (ks.length) {
        this.setState({ pgE: E, pgMsg: D.NOT_SAVED + E[ks[0]!], pgFocus: "pg-f-" + ks[0] });
        return;
      }
      const id = s1.pgQ.id;
      this.kitRun(() => {
        putFact("question." + id, { date: String(F.date).trim(), file: F.file.name, note: String(F.note || "").trim() });
        this.setState({ shStory: facts() });
        this.kitDone(D.ANSWER_IS_RECORDED, null, true);
      });
    }

    // ---- Lists: lead sources, retire reasons and work types; story list.<key> holds the edited list.
    pgListBase(): Any[] {
      return [["sources", D.LIST_SOURCES, (LEAD_SOURCES as string[]).slice()], ["retire", D.LIST_RETIRE, (RETIRE_REASONS as string[]).slice()], ["work", D.LIST_WORK, D.WORK_TYPES]];
    }
    pgListOf(k: string): Any[] {
      const b = this.pgListBase().find((x) => x[0] === k) as Any;
      const f = (this._pgStory || facts())["list." + k];
      return Array.isArray(f) ? f : b[2].map((t: string) => ({ t, retired: false }));
    }
    pgListPut(k: string, items: Any[], text: string) {
      const old = facts()["list." + k];
      putFact("list." + k, items);
      this.setState({ shStory: facts() });
      this.shToast(text, () => { putFact("list." + k, old === undefined ? false : old); this.setState({ shStory: facts() }); });
    }
    pgListSave() {
      const st = (this.state || {}) as Any;
      const ls = st.pgLs;
      const F = st.pgF || {};
      if (!ls || this.shOffline()) return;
      const t = String(F.name || "").trim();
      const items = this.pgListOf(ls.k).map((x) => ({ ...x }));
      const dup = items.some((x, i) => i !== ls.i && x.t.toLowerCase() === t.toLowerCase());
      if (!t || dup) {
        const m = !t ? D.ENTER_NAME : D.ALREADY_IN_LIST;
        this.setState({ pgE: { name: m }, pgMsg: D.NOT_SAVED + m, pgFocus: "pg-f-name" });
        return;
      }
      const was = ls.i >= 0 ? items[ls.i].t : "";
      if (ls.i >= 0) items[ls.i].t = t;
      else items.push({ t, retired: false });
      if (st.kitBusy) return;
      this.kitRun(() =>
        this.setState({ shDirty: false, kitBusy: false }, () => {
          this.shClose(true);
          this.pgListPut(ls.k, items, ls.i >= 0 ? "“" + was + D.IS_NOW + t + "”" : "“" + t + D.ADDED_TO + String(ls.name).toLowerCase());
        }),
      );
    }

    // ---- Storm and map data: the alert distance.
    pgAlertSave(kmVal: string) {
      if (this.shOffline()) return;
      const t = String(kmVal).trim().replace(/\s*km$/i, "");
      if (!/^\d+(\.\d)?$/.test(t) || Number(t) <= 0 || Number(t) > 50) {
        this.setState({ pgAlertE: D.ENTER_DISTANCE, pgFocus: "pg-alert" });
        return;
      }
      const old = facts()["storm.alertKm"];
      putFact("storm.alertKm", t + " km");
      this.setState({ shStory: facts(), pgAlertKm: null });
      this.shToast(D.ALERT_SET + t + " km", () => { putFact("storm.alertKm", old || false); this.setState({ shStory: facts() }); });
    }

    // ---- Words (D98): the Owner's change of a word, with the earlier text, who and when. A value marker {1}, {2} or {1#} must stay in the text.
    pgWordRow(k: string) {
      return (WORDS as string[][]).find((r) => r[0] === k) || null;
    }
    pgWordCh(k: string) {
      const c = (this._pgStory || facts())["words." + k];
      return c && typeof c === "object" && (c.en || c.es) ? c : null;
    }
    pgWordPut(k: string, rec: Any, text: string) {
      const old = facts()["words." + k];
      putFact("words." + k, rec || false);
      this.setState({ shStory: facts() });
      this.shToast(text, () => { putFact("words." + k, old === undefined ? false : old); this.setState({ shStory: facts() }); });
    }
    pgWordSave() {
      const st = (this.state || {}) as Any;
      const r = this.pgWordRow(st.pgWk);
      const F = st.pgF || {};
      const E: Any = {};
      if (!r || this.shOffline()) return;
      const en = String(F.en || "").trim();
      const es = String(F.es || "").trim();
      const marks = r[2]!.match(/\{\d#?\}/g) || [];
      for (const k of ["en", "es"]) {
        const v = k === "en" ? en : es;
        if (!v) E[k] = D.EMPTY_REFUSED;
        else {
          const m = marks.find((x) => v.indexOf(x) < 0);
          if (m) E[k] = D.KEEP + m + D.IN_THE_TEXT;
        }
      }
      const keys = Object.keys(E);
      if (keys.length) {
        this.setState({ pgE: E, pgMsg: D.NOT_SAVED + E[keys[0]!], pgFocus: "pg-f-" + keys[0] });
        return;
      }
      const cur = this.pgWordCh(r[0]!);
      const was = { en: cur ? cur.en || r[2] : r[2], es: cur ? cur.es || r[3] : r[3], note: cur ? cur.note || "" : "", by: cur ? cur.by : D.BUILT_IN_LOWER, at: cur ? cur.at : "" };
      if (was.en === en && was.es === es) {
        this.setState({ pgE: { en: D.NOTHING_CHANGED }, pgMsg: D.SAME_TEXT, pgFocus: "pg-f-en" });
        return;
      }
      const rec = { en, es, note: String(F.note || "").trim(), by: (person("owner") as Any).name, at: D.STAMP, hist: ((cur && cur.hist) || []).concat([was]) };
      if (st.kitBusy) return;
      this.kitRun(() => this.setState({ shDirty: false, kitBusy: false }, () => { this.shClose(true); this.pgWordPut(r[0]!, rec, D.WORD_SAVED + r[2] + D.IS_USED); }));
    }
    words(out: Any, st: Any, offline: boolean) {
      const qw = String(st.pgWq || "").trim().toLowerCase();
      const place = (g: string) => (D.WORD_PLACES as Any)[g] || g;
      const wl = (WORDS as string[][]).map((r) => ({ r, c: this.pgWordCh(r[0]!) })).filter((x) => (!st.pgWch || x.c) && (!qw || [place(x.r[1]!), x.c ? x.c.en : x.r[2], x.c ? x.c.es : x.r[3]].some((t) => String(t).toLowerCase().indexOf(qw) >= 0)));
      const nShow = Math.min(wl.length, st.pgWn || 25);
      const nCh = (WORDS as string[][]).filter((r) => this.pgWordCh(r[0]!)).length;
      const S = () => (this.state || {}) as Any;
      Object.assign(out, {
        pgWq: st.pgWq || "", pgWqIn: (e: Any) => this.setState({ pgWq: e && e.target ? e.target.value : "", pgWn: 25 }), pgWch: st.pgWch ? "true" : "false", pgWchToggle: () => this.setState({ pgWch: !S().pgWch, pgWn: 25 }),
        pgWcount: wl.length ? D.SHOWING + nShow + D.OF + wl.length.toLocaleString("en-US") + (st.pgWch || qw ? D.MATCHING + (WORDS as string[][]).length.toLocaleString("en-US") + D.WORDS_IN_ALL : D.WORDS_TAIL) + " · " + nCh + D.CHANGED_TAIL : "",
        pgWnone: !wl.length, pgWnoneLine: st.pgWch && !qw ? D.NO_WORD_CHANGED : D.NO_WORD_MATCHES + (st.pgWq || "") + "”.",
        pgWmore: wl.length > nShow, pgWmoreGo: () => this.setState({ pgWn: (S().pgWn || 25) + 25 }), pgWmoreLabel: D.SHOW + Math.min(25, wl.length - nShow) + D.MORE,
        pgWrows: wl.slice(0, nShow).map((x) => {
          const r = x.r;
          const c = x.c;
          const paper = r[1] === "paper";
          return {
            key: r[0], where: place(r[1]!), en: c ? c.en : r[2], es: c ? c.es : r[3], changed: !!c, chLine: c ? D.CHANGED_HEAD + c.at + D.BY + c.by + (c.note ? " · " + c.note : "") : "", paper, edit: !paper, hist: !paper && !!c, dis: offline,
            edA: D.EDIT + r[2], histA: D.HISTORY_OF + r[2], backA: D.BACK_TO_BUILT_IN + r[2],
            edGo: (e?: Any) => { this._pgF0 = { en: c ? c.en : r[2], es: c ? c.es : r[3], note: "" }; this.shOpen("PG-WORD", e && e.currentTarget, { pgWk: r[0], pgF: { en: c ? c.en : r[2], es: c ? c.es : r[3], note: "" }, pgE: {}, pgMsg: "", kitBusy: false }); },
            histGo: (e?: Any) => this.shOpen("PG-WHIST", e && e.currentTarget, { pgWk: r[0] }),
            back: () => { if (!this.shOffline()) this.pgWordPut(r[0]!, null, "“" + r[2] + D.BACK_TO_BUILT); },
          };
        }),
      });
      const wk = st.pgWk ? this.pgWordRow(st.pgWk) : null;
      const wc = wk ? this.pgWordCh(wk[0]!) : null;
      Object.assign(out, {
        pgWS: { btn: st.kitBusy ? D.SAVING : D.SAVE, title: wk ? D.EDIT_A_WORD : "", where: wk ? D.USED_IN + place(wk[1]!) : "", built: wk ? D.BUILT_IN + wk[2] + " · " + wk[3] : "", marks: wk && /\{\d#?\}/.test(wk[2]!) ? D.KEEP + (wk[2]!.match(/\{\d#?\}/g) as string[]).join(D.AND_SPACE) + D.BOTH_TEXTS : "" },
        pgWordSave: () => this.pgWordSave(),
        pgWH: {
          title: wk ? D.HISTORY_DOT + wk[2] : "",
          rows: wc ? (wc.hist || []).slice().reverse().map((h: Any) => ({
            t: (h.at ? h.at + " · " + h.by : D.BUILT_IN_HEAD) + ": " + h.en + " · " + h.es,
            restore: () => {
              if (this.shOffline()) return;
              const back = { ...h };
              const rec = back.by === D.BUILT_IN_LOWER ? null : { en: back.en, es: back.es, note: back.note || "", by: (person("owner") as Any).name, at: D.STAMP, hist: (wc.hist || []).concat([{ en: wc.en, es: wc.es, note: wc.note || "", by: wc.by, at: wc.at }]) };
              this.shClose(true);
              this.pgWordPut(wk![0]!, rec, D.EARLIER_RESTORED);
            },
          })) : [],
          now: wc ? D.NOW_HEAD + wc.en + " · " + wc.es + " (" + wc.at + ", " + wc.by + ")" : "",
        },
      });
    }

    // ---- The setting detail (PG-119) and the set or answer sheet (PG-SET)
    sheets(out: Any, st: Any, offline: boolean, row: (v: Any) => Any, byKey: Record<string, Any>) {
      const cap2 = cap;
      const ds = st.pgDet ? byKey[st.pgDet] : null;
      out.pgD = { name: "", code: "", value: "", status: "", who: "", format: "", drives: [], holds: "", hist: [], hasAct: false, canSet: false, canAnswer: false, noneText: "", pb: false, pbHref: "", pbLabel: "" };
      if (ds) {
        const v = row({ key: this.kitSetKey(ds) });
        const r = this.pgRec(ds);
        const rr = r && !r.cleared ? r : null;
        const base = ds.status === "Unknown" ? D.NO_VALUE : (ds.status === "Provisional" ? D.ON_FILE_PROV : D.ON_FILE_HEAD) + (ds.value === "rule" ? D.A_RULE : String(ds.value).replace(/\.$/, "")) + ".";
        out.pgD = {
          name: ds.name, code: v.code, value: v.known ? v.value : D.UNKNOWN_WORD, status: v.status, who: v.who, format: cap2(ds.format),
          drives: ds.drives.split(", ").map((x: string) => ({ label: x === "Project-Lead" ? "Lead" : cap2(x), href: (D.DRIVES as Any)[x] || "", link: !!(D.DRIVES as Any)[x], text: !(D.DRIVES as Any)[x] })),
          holds: rr || ds.holds === "nothing" ? D.HOLDS_NOTHING : ds.holds,
          hist: (rr && ds.status === "Unknown" ? [] : [{ t: base }]).concat(r && r.cleared ? [{ t: D.CLEARED }] : rr ? [{ t: rr.mode === "answer" ? D.ANSWER_REC_HEAD + rr.show + " · " + rr.file + D.ANSWERED_ON + rr.eff + (rr.note ? " · " + rr.note : "") : D.SET_HEAD + rr.who + ": " + rr.show + (rr.eff ? D.EFFECTIVE + rr.eff : "") + (rr.note ? " · " + rr.note : "") }] : []),
          hasAct: v.hasAct, canSet: v.canSet, canAnswer: v.canAnswer, set: v.set, answer: v.answer, pb: v.pb, pbHref: v.pbHref, pbLabel: v.pbLabel,
          noneText: v.hasAct || v.pb ? "" : ds.id === "MNY-8" ? D.NOTES.MNY8 : D.RULE_NO_VALUE_SET,
        };
      }
      const sk = st.pgSk ? byKey[st.pgSk] : null;
      const ans = st.pgMode === "answer";
      const F = st.pgF || {};
      const E = st.pgE || {};
      const busy = !!st.kitBusy;
      const S = () => (this.state || {}) as Any;
      const setF = (o: Any, k: string) => this.setState({ pgF: { ...S().pgF, ...o }, pgE: { ...S().pgE, [k]: "" }, pgMsg: "", shDirty: true });
      const pgIn: Any = {};
      const pgErr: Any = {};
      const pgBad: Any = {};
      for (const k of ["value", "eff", "who", "note", "file"]) {
        pgIn[k] = (e: Any) => setF({ [k]: e && e.target ? e.target.value : e }, k);
        pgErr[k] = E[k] || "";
        pgBad[k] = E[k] ? "true" : "false";
      }
      const skv = sk ? row({ key: this.kitSetKey(sk) }) : null;
      Object.assign(out, {
        pgF: F, pgIn, pgErr, pgBad, pgMsg: st.pgMsg || "",
        pgS: {
          title: sk ? (ans ? D.RECORD_ANSWER_HEAD : D.SET_VALUE_HEAD) + sk.name : "", code: sk ? sk.id || D.NO_CODE : "", now: sk ? (skv!.known ? skv!.value : D.UNKNOWN_WORD) : "", who: sk ? cap2(sk.who) : "",
          valLabel: ans ? D.THEIR_ANSWER : D.VALUE, format: sk ? sk.format : "", effLabel: ans ? D.DATE_ANSWERED : D.EFFECTIVE_FROM, isSet: !ans, isAns: ans,
          fileName: F.file ? F.file.name + " · " + F.file.size : D.NO_FILE, save: busy ? D.SAVING : ans ? D.RECORD_ANSWER : D.SAVE,
          foot: ans ? D.FOOT_ANSWER : D.FOOT_SET,
        },
        pgHold: offline || busy, pgOffLine: offline ? D.SAVE_OFFLINE : "",
        pgSetSave: () => this.pgSetSave(),
        pgStaleReload: () => this.setState({ kitStale: false, kitStaleOk: true, pgF: { ...(this._pgF0 || {}) }, pgE: {}, pgMsg: "", shDirty: false }),
        pgFile: (e: Any) => this.pgFileRead(e, (m: Any) => setF({ file: m }, "file"), (msg: string) => this.setState({ pgE: { ...S().pgE, file: msg } })),
      });
    }

    // ---- the design's state over the live builder's values
    overlay(out: Any, st: Any, who: string, R: string, owner: boolean, pn: Any, offline: boolean): Any {
      const f = this._pgStory;
      const me = person(who) as Any;
      const ri = ROLE_KEYS.indexOf(R as (typeof ROLE_KEYS)[number]);
      const byKey: Record<string, Any> = {};
      for (const s of SETTINGS as Any[]) byKey[this.kitSetKey(s)] = s;
      const S = (): Any => this.state || {};

      // The `has*` gates: the board draws a gated part unless its flag is false, so the design's parts are switched on.
      for (const g of D.GATES) out[g] = true;
      // The shell draws the settings count on the quick popup itself (the design's own sentence), not this page.
      delete out.shSetCount;
      delete out.shSetWhoSets;
      out.pgAsOf = pn.offline;
      out.pgOffLine = offline ? D.SAVE_OFFLINE : "";
      out.pgOffLineRev = offline ? D.ROLES_OFFLINE : "";
      if (!owner) out.pgSub = D.SUB_MINE;

      // The Website pane: moved to Tools in the live app (A23), so only the design's board draws it.
      const web = owner && st.pgPane === "website";
      if (owner) {
        const nav = (out.pgNav as Any[]).map((n: Any) => (web ? { ...n, cur: null } : n));
        nav.splice(D.PANE_IDS.indexOf("website"), 0, { label: D.WEBSITE_LABEL, cur: web ? "page" : null, go: () => this.pgGo("website") });
        out.pgNav = nav;
        if (web) {
          for (const k of Object.keys(out.pgIs)) out.pgIs[k] = false;
          out.pgIs.website = true;
          out.pgPaneName = D.WEBSITE_LABEL;
          out.pgCounter = false;
        } else out.pgIs.website = false;
      }

      // Company: the live page's three legal rows have no row in the design, and the design draws a Logo row nothing stores yet.
      out.pgCo = (out.pgCo as Any[]).filter((r) => !D.CO_LIVE_ONLY.includes(r.k)).map((r) => (D.CO_NO_SUB.includes(r.k) ? { ...r, sub: "", hasSub: false } : r));
      out.pgCo.push({ k: D.LOGO_ROW, v: "Not set", cls: "pg-ns", sub: "", hasSub: false });

      // The rows of the lists: the design's own words for a rule, a code, a status, a value recorded on this page and the sheets a row opens.
      const row = (v: Any, notes?: Record<string, Any>): Any => {
        const s = byKey[v.key];
        if (!s) return v;
        const k = v.key;
        const r0 = this.pgRec(s);
        const cleared = !!(r0 && r0.cleared);
        const r = cleared ? null : r0;
        const act = this.pgAct(s);
        const known = !cleared && (!!r || s.status !== "Unknown");
        const prov = !r && !cleared && s.status === "Provisional";
        const pb = D.PB_ROWS.includes(k);
        const cu = this.pgCustom(s);
        const pr = this.pgProposed(s);
        const fmtV = (x: unknown) => (typeof x === "number" ? (/^dollars/.test(s.format) ? usd0(x) + D.PER_SQUARE : String(x)) : String(x));
        const chip = settingChip({ id: s.id, name: s.name, who: s.who, status: prov ? "Provisional" : "Unknown" }, false, (e?: unknown) => this.kitSetOpen(k, e));
        const o: Any = {
          ...v, who: cap(s.who), cls: st.pgRing === k ? "pg-ring" : "", code: s.id || D.NO_CODE, codeShort: s.id || "", known, unknown: !known,
          value: cu ? fmtV(cu.value) : r ? r.show : s.value === "rule" ? D.RULE_VALUE : s.value,
          status: cu ? D.CUSTOM_STATUS : pb ? D.PB_STATUS : r ? "Set" : cleared ? "Unknown" : s.status, chip,
          setLine: pr ? D.PROPOSED_HEAD + (pr.who || D.NOT_ON_FILE_WHO) + ": " + fmtV(pr.value) + D.PROPOSED_TAIL
            : cu ? D.CUSTOM_HEAD + (cu.who || "") + " · " + (cu.when || "") + D.CUSTOM_DEFAULT + s.value
            : !r ? "" : r.mode === "answer" ? D.ANSWER_LINE + r.file : D.SET_LINE,
          pb, pbHref: D.PB_HREF, pbLabel: D.PB_LABEL, canSet: act === "set", canAnswer: act === "answer", hasAct: !!act,
          set: (e?: unknown) => this.pgSetOpen(k, "set", e), answer: (e?: unknown) => this.pgSetOpen(k, "answer", e), open: (e?: unknown) => this.pgDetailOpen(k, e),
          note: "", hol: false, holOpen: false,
        };
        const n = notes?.[k];
        if (n) o.note = typeof n === "function" ? n(o) : n;
        return o;
      };
      const rows = (keys: string[], notes?: Record<string, Any>) => keys.filter((k) => byKey[k]).map((k) => row(base(k), notes));
      const all = new Map<string, Any>();
      for (const g of out.pgGroups as Any[]) for (const r of g.rows) all.set(r.key, r);
      const base = (k: string): Any => all.get(k) ?? { key: k, rid: "pg-row-" + k, name: byKey[k]?.name ?? k };
      out.pgGroups = (out.pgGroups as Any[]).map((g) => ({ ...g, rows: g.rows.map((r: Any) => row(r)) }));
      const is = out.pgIs as Record<string, boolean>;
      // The builder's own lists (Paperwork rules, Documents' first rows, Payments' two lists) take the design's notes; the lists it leaves
      // empty (Documents' wording rows, Storm and map data) have no live source, so they are made from the same rows.
      let A: Any[] = out.pgRowsA;
      let B: Any[] = out.pgRowsB;
      const N = D.NOTES;
      const holdN = (t: string) => (v: Any) => hold(v.unknown, t);
      const noted = (list: Any[], notes: Record<string, Any>) => list.map((r) => row(r, notes));
      if (is.paperwork) {
        A = noted(A, {
          CLK6: holdN(N.CLK6), CLK9: N.CLK9,
          CLK10: (v: Any) => (v.unknown ? N.CLK10_UNKNOWN : N.CLK10_KNOWN_HEAD + v.value + N.CLK10_KNOWN_TAIL), CLK11: holdN(N.CLK11),
        }).map((v) => ({ ...v, canAnswer: false, hasAct: v.canSet, ...(v.key === "CLK5" ? { hol: true, holOpen: !!st.pgHol, hasAct: true } : {}) }));
      }
      if (is.documents) {
        A = noted(A, { NUM1: holdN(N.NUM1) });
        B = rows(["NOTICE", "ORAL", "ERECORDS", "WAIVER", "WWORDING"]);
      }
      if (is.payments) {
        A = noted(A, { MNY6: N.MNY6, MNY7: holdN(N.MNY7) });
        B = noted(B, { MNY4: (v: Any) => hold(v.unknown, N.MNY4), MNY8: N.MNY8 });
      }
      if (is.storm) A = rows(["WX1", "Windline", "Pinwarningdistance"], { WX1: holdN(N.WX1), Pinwarningdistance: (v: Any) => hold(!v.unknown, N.PIN) });
      Object.assign(out, { pgRowsA: A, pgRowsB: B, pgHasA: A.length > 0, pgHasB: B.length > 0 });
      // The rates pane's panel state is the design's own (loading, unavailable, first use), whatever the list holds.
      Object.assign(out, { pgRReady: pn.ready || pn.first, pgRLoading: pn.loading, pgRUnavailable: pn.unavailable, pgRetry: pn.retry });
      return this.overlayMore(out, st, who, R, owner, pn, offline, { me, ri, f, row, byKey, S });
    }

    // ---- the rest of the design's state: roles, the unbuilt panes, the sheets
    overlayMore(out: Any, st: Any, who: string, R: string, owner: boolean, pn: Any, offline: boolean, c: Any): Any {
      const { me, ri, f, row, byKey, S } = c;
      const is = out.pgIs as Record<string, boolean>;
      const rev = st.shRev || {};

      // Your profile (every role): the name and role are the live page's; the design adds the phone, the sign-in email and the password,
      // which no route reads or writes yet, and the alerts on this device.
      const myLang = language(me.id);
      out.pgMe = [[D.ME_NAME, me.name], [D.ME_ROLE, me.roleName], [D.ME_PHONE, me.phone], [D.ME_EMAIL, me.email], [D.ME_PASSWORD, D.ME_PASSWORD_SET]]
        .concat((PEOPLE as Any)[me.id]?.crew ? [[D.ME_PAY, this.payLine(me.id)]] : [])
        .map((r) => ({ k: r[0], v: r[1] }));
      out.pgLangOpts = [D.LANG_EN, D.LANG_ES].map((l) => ({
        label: l, pressed: myLang === l ? "true" : "false",
        pick: () => {
          if (myLang === l) return;
          putFact("language." + me.id, l);
          this.setState({ shStory: facts() });
          this.shToast(D.LANG_TOAST + l, () => {
            putFact("language." + me.id, myLang);
            this.setState({ shStory: facts() });
          });
        },
      }));
      Object.assign(out, {
        pgAlertsHere: !owner, pgAlertText: D.ALERT_TEXT, pgMyNoticesLine: owner ? D.MY_NOTICES_OWNER : D.MY_NOTICES_MINE,
        pgMyNotices: D.NOTICE_ROWS.filter((r) => this.noticeOn(r, ri) !== null && this.noticeOn(r, ri)).map((r) => ({ t: r[1] })),
      });
      if (!owner) {
        const area = (a: Any) => may(who, a.area);
        const lvl: Any = D.LEVEL_WORDS;
        const acc = (ACCESS as Any[])
          .filter((a) => a.area !== "viewAs" && (area(a) !== "none" || D.ACCESS_KEEP.includes(a.area)))
          .map((a) => {
            const baseWords = R === "gc" ? a.gcWords : R === "pm" ? a.pmWords : a.salesWords;
            const now = area(a);
            const changed = now !== a[R] && a.area !== "approve";
            return { label: a.label, words: changed ? (now === "none" ? D.NOT_SHOWN : lvl[now] + D.CHANGED_BY) : baseWords };
          });
        const added = (ACCESS as Any[])
          .filter((a) => ["read", "do"].indexOf(f["perm." + me.id + "." + a.area]) >= 0)
          .map((a) => ({ t: a.label + ": " + lvl[f["perm." + me.id + "." + a.area]] }))
          .concat((GRANTS as Any[]).filter((g) => g.who.indexOf(me.id) >= 0 && f["grant." + me.id + "." + g.id]).map((g) => ({ t: g.label })));
        Object.assign(out, { pgMeName: me.name, pgMeRole: me.roleName, pgAcc: acc, pgAdded: added, pgAddedNone: !added.length, pgRevMine: D.REV_MINE_HEAD + ((revTotals as (r: string) => boolean)(R) ? D.ON : D.OFF) + D.REV_MINE_TAIL });
      }

      // Roles and visibility: each cell is the live builder's (the matrix is its input); the design's presses and switches are added.
      const cells = this.mxRows().map((rw: Any) => {
        const [thing, area, cs, why] = rw;
        return cs.map((cc: Any, i: number) => {
          const k = ROLE_KEYS[i]!;
          const roleName = (ROLE_ROWS as Any)[i][1];
          if (cc[0] === "L") return {};
          if (cc[0] === "V") {
            const now = this.rpCur(k, area, cc[1], cc[2]);
            const gate = area === "commission" && k === "gc" && this.rpCur("gc", "amounts", "none", ["none", "read"]) === "none";
            const words = (x: string) => this.pgLvl(area, x);
            return { dis: offline || gate, aria: thing + D.FOR + roleName + ": " + words(gate ? "none" : now) + (gate ? D.ADD_AMOUNTS_ARIA : D.CHANGE_ARIA),
              open: (e?: Any) => this.shOpen("PG-RP", e && e.currentTarget, { pgRp: { thing, area, role: k, roleName, def: cc[1], kind: "V", opts: cc[2], now }, pgRpPick: now, kitBusy: false }) };
          }
          const on = this.rpCur(k, area, cc[1] ? "do" : "none", ["do", "none"]) === "do";
          return { on: on ? "true" : "false", dis: offline, aria: thing + D.FOR + roleName,
            toggle: (e?: Any) => this.shOpen("PG-RP", e && e.currentTarget, { pgRp: { thing, area, role: k, roleName, def: cc[1] ? "do" : "none", kind: "S", opts: ["do", "none"], on: on ? "do" : "none", yes: cc[2], no: cc[3] }, pgRpPick: on ? "none" : "do", kitBusy: false }) };
        });
      });
      out.pgMx = (out.pgMx as Any[]).map((r, i) => ({ ...r, cells: r.cells.map((cc: Any, j: number) => ({ ...cc, ...cells[i][j] })) }));
      const rp = st.pgRp;
      const rpWords = (x: string) => (rp.kind === "S" ? (x === "do" ? rp.yes : rp.no) : this.pgLvl(rp.area, x));
      out.pgRp = rp
        ? {
            title: D.RP_CHANGE + rp.thing.charAt(0).toLowerCase() + rp.thing.slice(1) + D.FOR + rp.roleName, now: D.RP_NOW + rpWords(this.rpCur(rp.role, rp.area, rp.def, rp.opts)), lvl: rp.kind === "V",
            opts: rp.opts.map((o: string) => ({ label: rpWords(o), pressed: st.pgRpPick === o ? "true" : "false", pick: () => this.setState({ pgRpPick: o, shDirty: true }) })),
            swLine: rp.kind === "S" ? D.RP_BECOMES + rpWords(st.pgRpPick) : "", btn: st.kitBusy ? D.SAVING : rp.kind === "S" ? (st.pgRpPick === "do" ? D.TURN_ON : D.TURN_OFF) : D.APPLY,
          }
        : { title: "", now: "", lvl: false, opts: [], swLine: "", btn: D.APPLY };
      out.pgRpApply = () => this.pgRpApply();
      const rn = (k: string) => D.ROLE_OF[k]!;
      out.pgRevRows = (out.pgRevRows as Any[]).map((r) => ({ ...r, toggle: (e?: Any) => this.revToggle(r.id.replace("pg-rev-", ""), e, rn) }));
      out.pgOffLineRev = offline ? D.ROLES_OFFLINE : "";
      const grantsOn = (GRANTS as Any[]).reduce((n, g) => n + g.who.filter((p: string) => f["grant." + p + "." + g.id]).length, 0);
      out.pgVa = D.VIEW_AS.filter((v) => !gone((person(v[0]) as Any).id)).map((v) => ({ label: v[1], go: () => this.shSetWho(v[0]) }));
      out.pgGrantLine = D.GRANT_HEAD + (grantsOn ? grantsOn + D.GRANT_ON : D.GRANT_OFF);

      // Paperwork rules, the counsel sign-off, the holiday table.
      const sign = row(out.pgGroups.flatMap((g: Any) => g.rows).find((r: Any) => r.key === "SIGNOFF"));
      Object.assign(out, {
        pgRules: String(QUESTIONS.rules).split(" · ").map((t) => ({ t: cap(t) + "." })),
        pgSign: sign.unknown ? { ...sign.chip, label: D.SIGN_CHIP } : { cls: D.SIGN_SET_CLS, label: D.SIGN_SET, aria: D.SIGN_SET_ARIA, open: (e?: unknown) => this.kitSetOpen("SIGNOFF", e) },
        pgSignLine: sign.unknown ? D.SIGN_LINE : "",
        pgHolX: st.pgHol ? "true" : "false", pgHolLabel: st.pgHol ? D.HOL_HIDE : D.HOL_SHOW, pgHolToggle: () => this.setState({ pgHol: !S().pgHol }),
        pgHol: [2026, 2027, 2028].map((y) => ({ year: String(y), days: (HOLIDAYS as Any)[y].map((d: string, i: number) => { const p = d.split(" "); return { date: D.WEEKDAYS[new Date(y, D.MONTHS.indexOf(p[0]!), Number(p[1])).getDay()] + ", " + d, name: (HOLIDAYS as Any).names[i] }; }) })),
      });

      // Documents: the warranty is the live builder's; the manufacturer registration has no source, and the Spanish paperwork is the design's.
      const mfg = st.pgMfg || f["setting.MFGREG"] || D.NOT_SET_WORD;
      const warrant = out.pgWyChange as () => void;
      out.pgWyChange = () => {
        warrant();
        this.setState({ pgFocus: "pg-wy" });
      };
      out.pgMfgOpts = D.MFG_OPTS.map((o) => ({
        label: o, pressed: mfg === o ? "true" : "false",
        pick: () => {
          if (mfg === o || this.shOffline()) return;
          const put = (v: string) => {
            putFact("setting.MFGREG", v);
            this.setState({ pgMfg: v });
          };
          put(o);
          this.shToast(D.MFG_TOAST + o, () => put(mfg));
        },
      }));
      out.pgWv = (WORDING as Any[]).map((w0) => {
        const wd = (wording as (p: string) => Any)(w0.paper);
        const list = this.pgWvList(w0.paper);
        const wait = list.filter((x: Any) => x.state === "waiting");
        return {
          key: w0.paper, line: wd.line, note: String(wd.note).replace(/ · pending counsel$/, D.PENDING), href: D.DOC_LINK[w0.paper as string],
          hist: [{ t: D.V1_HIST.replace("{fp}", w0.fp) }].concat(list.map((x: Any) => ({ t: D.VERSION + x.n + " · " + x.fp + " · " + (x.state === "approved" ? D.APPROVED_BY + (x.ok || x.by) + ", " + (x.okAt || x.at) : D.WAITING) + (x.note ? " · " + x.note : "") }))),
          waitLine: wait.length ? D.VERSION + wait[wait.length - 1].n + D.WAIT_A + wd.version + D.WAIT_B : "", canApprove: wait.length > 0, dis: offline,
          approve: () => this.wvApprove(w0, wait),
          nv: (e?: Any) => {
            this._pgF0 = { text: "", note: "" };
            this.shOpen("PG-WV", e && e.currentTarget, { pgWv: w0.paper, pgF: { text: "", note: "" }, pgE: {}, pgMsg: "", kitBusy: false });
          },
        };
      });
      const wvP = st.pgWv ? ((wording as (p: string) => Any)(st.pgWv)) : null;
      Object.assign(out, { hasSpanishVersions: true, pgWvS: { title: wvP ? D.NEW_VERSION + wvP.name + D.ES_TAIL : "", now: wvP ? wvP.line : "", btn: st.kitBusy ? D.SAVING : D.SAVE_VERSION }, pgWvSave: () => this.pgWvSave() });

      // Payments: the deposit cap switch is the design's (off until the cap has a value).
      const m7 = this.pgRec(byKey.MNY7);
      const capOn = !!m7 && !st.pgCapOff;
      Object.assign(out, {
        pgCapDis: !m7 || offline, pgCapOn: capOn ? "true" : "false",
        pgCapLine: !m7 ? D.CAP_UNSET : capOn ? D.CAP_ON + m7.show + "." : D.CAP_OFF,
        pgCapToggle: () => {
          if (!m7 || this.shOffline()) return;
          const v = !S().pgCapOff;
          this.setState({ pgCapOff: v });
          this.shToast(v ? D.CAP_TOAST_OFF : D.CAP_TOAST_ON, () => this.setState({ pgCapOff: !v }));
        },
      });

      // Data sources: the design's two lines and its sample refresh (the live page reads the server's counts and dates).
      const src = st.pgSrc || {};
      const SL: Any = { ...D.SRC_LINES, ...CITY_DATA };
      const exp = f["sources.permitExport"];
      const one = (k: string) => src[k] || {};
      const srcRow = (k: string, line: string, btn: string) => {
        const x = one(k);
        return { key: k, line: line + " · " + SL.credit, btn, busy: !!x.busy, pct: String(x.pct || 0), pctText: (x.pct || 0) + "%", res: x.res || "", hasRes: !!x.res && !x.busy,
          down: !!x.down && !x.busy, downLine: D.SRC_DOWN_A + SL.asOf + D.SRC_DOWN_B, dis: offline || !!x.busy, go: () => this.pgSrcRun(k), label: x.busy ? D.REFRESHING : btn };
      };
      const P = srcRow("permits", SL.permits + D.SRC_EXPORT + (exp && exp.at ? exp.at : D.NONE_YET), D.REFRESH_PERMITS);
      const C = srcRow("parcels", SL.parcels, D.REFRESH_PARCELS);
      const x = one("upload");
      Object.assign(out, {
        pgSrcRows: [P, C], pgSrcP: P, pgSrcC: C,
        pgSrcU: { busy: !!x.busy, pct: String(x.pct || 0), pctText: (x.pct || 0) + "%", res: x.res || "", hasRes: !!x.res && !x.busy, down: !!x.down && !x.busy, downLine: D.SRC_DOWN_A + SL.asOf + D.SRC_DOWN_B, name: x.name ? x.name : D.NO_FILE, dis: offline || !!x.busy },
        pgSrcFile: (e?: Any) => {
          if (this.shOffline()) return;
          this.pgFileReadAny(e, (m: Any) => this.setState({ pgSrc: { ...S().pgSrc, upload: { name: m.name } } }, () => this.pgSrcRun("upload")), (msg: string) => this.setState({ pgSrc: { ...S().pgSrc, upload: { err: msg } } }));
        },
        pgSrcErr: x.err || "", pgSrcOff: offline ? D.SRC_OFFLINE : "",
      });

      // Getting ready: four licences and the two question lists, each linked to what it unlocks (the live page has the two licence numbers only).
      const now = new Date(2026, 10, 14);
      const soon = (d: string) => { const t = this.pgDate(d); return !!t && +t - +now <= 30 * 864e5 && +t >= +now; };
      const qState = (keys: string[][]) => {
        const s0 = keys.map((k) => byKey[this.shK(k[1]!.replace("#set-", ""))]).find((s) => s && row({ key: this.kitSetKey(s) }).unknown && /not on file/.test(s.holds));
        if (!s0) return "";
        const t = ((s0.holds.match(/[^.]*not on file\./) || [""])[0] as string).trim();
        return /counsel/i.test(t) ? t : t + D.COUNSEL_DECIDES;
      };
      const q = (list: string[][], p: string) => list.map((x, i) => {
        const id = p + i;
        const a = f["question." + id];
        const keys = D.UNLOCKS[id] || [];
        const s0 = keys.length ? qState(keys as unknown as string[][]) : "";
        return { id, q: x[0], u: x[1], links: keys.map((l) => ({ label: l[0], href: l[1] })), state: s0, hasState: !!s0 && !a, done: !!a, open: !a, dis: offline,
          doneLine: a ? D.ANSWERED + a.date + " · " + a.file + D.CANNOT_EDIT : "",
          mark: (e?: Any) => this.shOpen("PG-ANS", e && e.currentTarget, { pgQ: { id, q: x[0], who: p === "c" ? D.WHO_COUNSEL : D.WHO_CPA }, pgF: { date: D.EFF_DATE, file: null, note: "" }, pgE: {}, pgMsg: "", kitBusy: false }) };
      });
      out.pgLic = (QUESTIONS.licences as string[][]).map((l, i) => {
        const rec = f["licence." + i];
        const ne = l[1] === D.NOT_ENTERED;
        const put = (v: unknown, t: string) => {
          const old = f["licence." + i];
          putFact("licence." + i, v);
          this.setState({ shStory: facts() });
          this.shToast(t, () => { putFact("licence." + i, old === undefined ? false : old); this.setState({ shStory: facts() }); });
        };
        const st0 = rec ? (rec.none ? D.NOT_REQUIRED_REC : D.LIC_NO + rec.number + D.LIC_ISSUED + rec.issued + D.LIC_THROUGH + rec.expires + " · " + rec.file) : ne ? D.NOT_ENTERED_CAP : /^Peddler/.test(l[0]!) ? this.pgPeddler() : l[1];
        return { name: l[0], state: st0, warn: !!rec && !rec.none && soon(rec.expires), open: ne && !rec, dis: offline, cls: ne && !rec ? "pg-ns" : "",
          add: (e?: Any) => this.shOpen("PG-LIC", e && e.currentTarget, { pgLic: { i, name: l[0] }, pgF: { number: "", issued: "", expires: "", file: null }, pgE: {}, pgMsg: "", kitBusy: false }),
          none: () => { if (!this.shOffline()) put({ none: true }, l[0] + D.NOT_REQUIRED_TOAST); }, undo: !!rec, clear: () => { if (!this.shOffline()) put(false, l[0] + D.BACK_TO_NOT_ENTERED); } };
      });
      Object.assign(out, { pgQc: q(QUESTIONS.counsel as string[][], "c"), pgQcN: String(QUESTIONS.counsel.length), pgQa: q(QUESTIONS.cpa as string[][], "a"), pgQaN: String(QUESTIONS.cpa.length) });
      const lic = st.pgLic, qq = st.pgQ, F0 = st.pgF || {}, E0 = st.pgE || {};
      const fld: Any = {};
      const ferr: Any = {};
      const fbad: Any = {};
      for (const k of ["number", "issued", "expires", "date", "note", "name", "en", "es", "text"]) fld[k] = (e: Any) => this.setState({ pgF: { ...S().pgF, [k]: e && e.target ? e.target.value : e }, pgE: { ...S().pgE, [k]: "" }, pgMsg: "", shDirty: true });
      for (const k of ["number", "issued", "expires", "date", "file", "name", "en", "es", "text"]) { ferr[k] = E0[k] || ""; fbad[k] = E0[k] ? "true" : "false"; }
      Object.assign(out, {
        pgFld: fld, pgFerr: ferr, pgFbad: fbad,
        pgLicS: { title: lic ? D.ADD_LICENSE + lic.name : "", fileName: F0.file ? F0.file.name + " · " + F0.file.size : D.NO_FILE, btn: st.kitBusy ? D.SAVING : D.SAVE },
        pgAnsS: { title: qq ? D.MARK_ANSWERED : "", q: qq ? qq.q : "", who: qq ? qq.who + D.ANSWERED_IT : "", fileName: F0.file ? F0.file.name + " · " + F0.file.size : D.NO_FILE, btn: st.kitBusy ? D.SAVING : D.RECORD_ANSWER },
        pgFileIn: (e: Any) => this.pgFileRead(e, (m: Any) => this.setState({ pgF: { ...S().pgF, file: m }, pgE: { ...S().pgE, file: "" }, shDirty: true }), (msg: string) => this.setState({ pgE: { ...S().pgE, file: msg } })),
        pgLicSave: () => this.pgLicSave(),
        pgAnsSave: () => this.pgAnsSave(),
      });

      // Lists: the three lists of the design (the live page keeps the lead sources only).
      const ldef = f["lists.leadDefault"] && (PEOPLE as Any)[f["lists.leadDefault"]] && !gone(f["lists.leadDefault"]) ? f["lists.leadDefault"] : D.LEAD_DEFAULT;
      const leadPeople = Object.keys(VIEWERS).filter((v) => may(v, "leads") === "do" && !gone((person(v) as Any).id)).map((v) => person(v) as Any);
      out.pgLists = !is.lists ? [] : this.pgListBase().map((b: Any) => {
        const items = this.pgListOf(b[0]);
        return {
          key: b[0], name: b[1], n: String(items.filter((x: Any) => !x.retired).length) + D.IN_USE + (items.some((x: Any) => x.retired) ? ", " + items.filter((x: Any) => x.retired).length + D.RETIRED : ""), dis: offline,
          add: (e?: Any) => { this._pgF0 = { name: "" }; this.shOpen("PG-LIST", e && e.currentTarget, { pgLs: { k: b[0], name: b[1], i: -1 }, pgF: { name: "" }, pgE: {}, pgMsg: "", kitBusy: false }); },
          items: items.map((x: Any, i: number) => ({
            t: x.t, retired: x.retired, live: !x.retired, renA: D.RENAME + x.t, retA: D.RETIRE + x.t, resA: D.RESTORE + x.t, dis: offline,
            ren: (e?: Any) => { this._pgF0 = { name: x.t }; this.shOpen("PG-LIST", e && e.currentTarget, { pgLs: { k: b[0], name: b[1], i }, pgF: { name: x.t }, pgE: {}, pgMsg: "", kitBusy: false }); },
            ret: () => {
              if (this.shOffline()) return;
              const n = items.map((y: Any, j: number) => (j === i ? { ...y, retired: !y.retired } : y));
              this.pgListPut(b[0], n, x.retired ? "“" + x.t + D.BACK_IN_USE : "“" + x.t + D.RETIRED_KEEP);
            },
          })),
        };
      });
      Object.assign(out, {
        pgLsS: st.pgLs ? { title: (st.pgLs.i >= 0 ? D.RENAME_A_VALUE : D.ADD_A_VALUE) + st.pgLs.name, btn: st.kitBusy ? D.SAVING : st.pgLs.i >= 0 ? D.RENAME_BTN : D.ADD_BTN } : { title: "", btn: D.ADD_BTN },
        pgListSave: () => this.pgListSave(),
        pgLeadOpts: leadPeople.map((p) => ({
          label: p.name + ", " + p.roleName, pressed: ldef === p.id ? "true" : "false", dis: offline,
          pick: () => {
            if (ldef === p.id || this.shOffline()) return;
            putFact("lists.leadDefault", p.id);
            this.setState({ shStory: facts() });
            this.shToast(D.NEW_LEADS_GO + p.name, () => { putFact("lists.leadDefault", ldef); this.setState({ shStory: facts() }); });
          },
        })),
      });

      // Notifications: which notices each role gets (the live page offers the viewer's own choices, one column).
      out.pgNx = D.NOTICE_ROWS.map((r) => ({
        label: r[1],
        cells: ROLE_KEYS.map((k, i) => {
          const v = this.noticeOn(r, i);
          if (v === null) return { off: true, sw: false, lock: false, v: D.NOT_OFFERED };
          if (r[2][i] === "L") return { off: false, sw: false, lock: true, v: D.ALWAYS_ON, sr: D.BACKUP_FIXED };
          return {
            off: false, sw: true, lock: false, on: v ? "true" : "false", aria: r[1] + D.FOR + (ROLE_ROWS as Any)[i][1], dis: offline,
            toggle: () => {
              if (this.shOffline()) return;
              const key = "notice." + k + "." + r[0];
              const old = f[key];
              putFact(key, v ? "off" : "on");
              this.setState({ shStory: facts() });
              this.shToast(r[1] + (v ? D.OFF_WORD : D.ON_WORD) + D.FOR + rn(k) + D.APPLIES_ROLE, () => { putFact(key, old === undefined ? false : old); this.setState({ shStory: facts() }); });
            },
          };
        }),
      }));

      // Storm and map data: the credits, and the storm alert for past customers (no verified route).
      const kmNow = f["storm.alertKm"] || ((STORMS.watched.match(/within (\d+(?:\.\d+)? km)/) || [])[1] || D.UNKNOWN_WORD);
      const kmVal = st.pgAlertKm === null || st.pgAlertKm === undefined ? kmNow.replace(/ km$/, "") : st.pgAlertKm;
      const wx = out.pgGroups.flatMap((g: Any) => g.rows).find((r: Any) => r.key === "WX1");
      const wxRow = row(wx);
      const steps = wxRow.known ? String(wxRow.value).split(/ and |, /).map((t) => t.trim()).filter(Boolean) : [];
      const hailNow = f["storm.alertHail"] || "";
      Object.assign(out, {
        pgCredits: [D.CREDIT_STREET, D.CREDIT_AERIAL, D.CREDIT_INDEX, D.CREDIT_STORM + (STORMS as Any).freshness[0][1], D.CREDIT_RADAR + (STORMS as Any).freshness[2][1]].map((t) => ({ t })),
        pgAlertNow: kmNow, pgAlertVal: kmVal, pgAlertBad: st.pgAlertE ? "true" : "false", pgAlertErr: st.pgAlertE || "",
        pgAlertIn: (e: Any) => this.setState({ pgAlertKm: e && e.target ? e.target.value : "", pgAlertE: "" }),
        pgAlertSave: () => this.pgAlertSave(kmVal),
        pgHailOpts: ([["", D.NO_SIZE_FILTER]] as string[][]).concat(steps.map((t) => [t, t + D.AND_LARGER])).map((o) => ({
          label: o[1], pressed: hailNow === o[0] ? "true" : "false", dis: offline,
          pick: () => {
            if (hailNow === o[0] || this.shOffline()) return;
            putFact("storm.alertHail", o[0] || false);
            this.setState({ shStory: facts() });
            this.shToast(D.SMALLEST_HAIL + o[1]!.toLowerCase(), () => { putFact("storm.alertHail", hailNow || false); this.setState({ shStory: facts() }); });
          },
        })),
        pgHailLine: hailNow ? D.ONLY_HAIL + hailNow + D.AND_LARGER_RAISES : D.NO_HAIL_SET,
      });

      // Words: the design's list, in its own order, with where each word is used and who changed it.
      this.words(out, st, offline);

      // Setting detail (PG-119) and the set or answer sheet (PG-SET).
      this.sheets(out, st, offline, row, byKey);
      return out;
    }
  }
  return SampleSettings as unknown as LogicClass;
}
