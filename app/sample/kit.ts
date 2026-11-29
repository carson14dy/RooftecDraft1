// The kit on sample data (A6): the design logic's kit behaviour hands its work to the kit's own pieces (app/kit/), as
// its popup methods hand theirs to the frame's popup manager (./office.tsx, A5). What the kit shows (the settings,
// the contacts, the documents, the photos, the jobs) stays the design's logic and its sample registry until each
// screen's task; the rules that need no data are the kit's now, and the pixel gate compares what they draw with the
// pinned design (tests/visual: the kit states on the shell template). Test builds only; the production app never
// imports app/sample/.
import { ACCESS, BUILDINGS, may, nextP, PEOPLE, person, role, setting, STEPS, STORY_TIMES } from "../../fixtures/canvas/registry";
import { offlineSave } from "../kit/ConnectionPill";
import { erecordsBy, handConsent, mask, maySend, pillClass, recordLine, rowSteps, untilCheck, whyNot, type Contact } from "../kit/SendSheet";
import { evidenceErrors, evidenceFile, evidenceView } from "../kit/EvidenceSheet";
import { OncePerTap } from "../kit/OncePerTap";
import { panelOf, PanelRetry, type PanelTweak } from "../kit/PanelState";
import { numberLine } from "../kit/PaperSheet";
import { dragTo, inViewOrder, isDrag, panBy, PICK_FIRST, stepBuilding, zoomTo } from "../kit/MapBase";
import { nextLine } from "../kit/NextNumber";
import { reasonErrors, reasonView, type ReasonAsk } from "../kit/ReasonDialog";
import { cellWords, pageGate, type Cell } from "../kit/RoleGate";
import { settingChip, settingPopover, type SettingRow } from "../kit/SettingChip";
import { guardSave, keepMine, reloadLatest } from "../kit/StaleEdit";
import { goToSection, readJobHash } from "../kit/JobHash";
import { retake, TILE_ORDER, TILE_STATES, tileView, tileWord, upload, UPLOAD_MS, type TileState } from "../kit/PhotoTile";
import { accountable, dueChip, frameActions, frameTab, trackWord } from "../shell/ProjectFrame";
import type { LogicClass } from "../ui/dc";

type Any = Record<string, any>;


/** The design's own address for a design file and fragment: the sample build's links stay the design's (./screen.tsx). */
const designLink = (file: string, hash: string) => file + ".dc.html" + hash;

/** What each kit sheet's save does, in the words its offline line names (the design's kitOff); a sheet not named has no offline rule. */
const OFF_ACTS: Record<string, string> = {
  "P-60": "Saving the company identity",
  "P-68": "Recording a work day",
  "P-72": "Entering waste",
  "P-75": "Saving a supplier",
  "P-76": "Moving the date",
  "P-79": "Recording a site review",
  "P-89": "Adding a punch item",
  "P-90": "Resolving a punch item",
  "P-98": "Taking a photo",
  "P-102": "Recording a visit",
  "P-94": "Creating a callback",
  "P-120": "Export",
};
/** The design's sample progress of an uploading photo (its "Uploading 40%"). */
const SAMPLE_UPLOAD_PCT = 40;
/** The sample registry's Owner, by first name, for the permission panel's sentence (K15). */
const OWNER_FIRST = String((Object.values(PEOPLE as Any).find((p: Any) => p.role === "owner") as Any | undefined)?.name ?? "").split(" ")[0] || null;

/** The crew phone's sheets that queue on the phone at phone width (P-73 only when it checks a delivery in). */
const QUEUES = ["P-79", "P-89", "P-90", "P-98"];

/**
 * The kit's behaviour on the design logic. Each override keeps the design's inputs (its state and sample registry)
 * and returns what the kit's piece computes from them, so the markup is unchanged and the gate checks the piece.
 */
export function withKit(Logic: LogicClass): LogicClass {
  const base = Logic.prototype as unknown as Record<string, (...a: any[]) => any>;
  const sup = (self: unknown, name: string, ...a: unknown[]) => (base[name] ? base[name]!.apply(self, a) : {});
  // The board's page constant (its file, title, area, tab and default job), which the port puts on the logic class.
  const pageConst = ((Logic as unknown as { page?: Any }).page ?? {}) as Any;
  const page = (): Any => pageConst;
  return class extends Logic {
    $once?: OncePerTap;
    $retry?: PanelRetry;

    private get me(): Any {
      return this as unknown as Any;
    }
    private get st(): Any {
      return (this.me.state ?? {}) as Any;
    }

    // K5: one create per tap. The design's kitRun and its busy fields (kitBusy, _kitBusy) are the piece's.
    private once(): OncePerTap {
      this.$once ??= new OncePerTap({ get: () => !!this.st.kitBusy, set: (b) => this.me.setState({ kitBusy: b }) });
      return this.$once;
    }
    kitRun(fn: () => void, ms?: number) {
      this.once().run(fn, ms);
    }
    get _kitBusy(): boolean {
      return this.$once ? this.$once.isBusy : false;
    }
    set _kitBusy(v: boolean) {
      // the design's kitUpdate clears it when a sheet closes: the press is called off
      if (!v) this.$once?.reset();
    }

    // K3: offline, a sheet's save is refused before anything is written, unless it is a crew-phone record that queues.
    kitOff() {
      const st = this.st;
      const id = String(st.shPop || "");
      const checkin = (st.kitDeliv ?? {}).mode === "checkin";
      const act = id === "P-73" ? (checkin ? "Checking in a delivery" : "Recording a delivery") : id === "K6" ? (st.kitReason ?? {}).offAct : OFF_ACTS[id];
      const queues = !!st.shPhone && (id === "P-73" ? checkin : QUEUES.includes(id));
      return offlineSave(act, !!this.me.shOffline(), queues);
    }

    // K4: the stale-edit alert, with K3's offline rule (kitOff above).
    kitSave(fn: () => void) {
      guardSave({ stale: !!this.st.kitStale, staleOk: !!this.st.kitStaleOk }, !!(this.me.props ?? {}).conflict, this.me.kitOff ? this.me.kitOff() : null, fn, () => this.me.setState({ kitStale: true }));
    }

    // K2: the panel states, with Retry.
    shPanel() {
      // The retry's end is null (the page's own state decides); the design has no data to read again, so here it reads ready.
      this.$retry ??= new PanelRetry((s) => this.me.setState({ shPanelRetry: s ?? "ready" }));
      const p = panelOf(((this.me.props ?? {}).panelState || "ready") as PanelTweak, !!this.me.shOffline(), this.st.shPanelRetry || null);
      return { ...p, retry: () => this.$retry!.retry() };
    }

    // K1: the setting chips.
    kitChip(id: unknown, here?: string) {
      const s = (id && typeof id === "object" ? id : setting(id) || this.me.kitSetting(id)) as SettingRow | null;
      if (!s) return null;
      const k = this.me.kitSetKey(s);
      return settingChip(s, !!this.me.kitIsSet(s), (e) => this.me.kitSetOpen(k, e, here));
    }

    // K12: the job address.
    kitHashRead() {
      let hash = "";
      try {
        hash = window.location.hash;
      } catch {
        // no window: the default job
      }
      return readJobHash(hash, (id) => !!this.me.kitJobOf(id), (page().defaultJob as string) || "P-1039");
    }
    // K12: going to the address: the job, the popup it names, and the section it names (scrolled to, its heading focused).
    kitHashGo(_first?: boolean) {
      const h = this.kitHashRead();
      this.me.setState({ kitJob: h.job, kitHash: h });
      if (h.open && this.me.pgOpen) setTimeout(() => this.me.pgOpen(h.open), 0);
      if (h.s) setTimeout(() => goToSection(h.s), 60);
    }

    // K8: the masked contacts and the electronic-records rule.
    kitMask(v: string | null, kind: "phone" | "email") {
      return mask(v, kind);
    }
    kitErBy(c: { erecords: string | false }, w: "email" | "text") {
      return erecordsBy(c, w);
    }
    // K8: a delivery row's record line. The design puts the sample's day in front of any time that starts with a digit,
    // so a typed "11/12 4:30 pm" read "Nov 14, 11/12 4:30 pm" (open items, row C7); the kit puts it before a bare clock
    // time only.
    kitRecLine(r: { note?: string; channel?: string; by?: string; at?: string }) {
      const p = (PEOPLE as Record<string, { name: string }>)[String(r.by)];
      return recordLine(r, p ? p.name.split(" ")[0]! : null, String((STORY_TIMES as Record<string, string>).other).replace(/, .*/, ""));
    }
    // K8: the hand-off's consent line (the second check): paper needs none; a text or an email needs that consent "yes".
    kitHandChecks(ho: Any, R: string) {
      const lines = sup(this, "kitHandChecks", ho, R) as { ok: boolean; t: string }[];
      lines[1] = handConsent((ho.to ?? { consent: {} }) as Contact, String(ho.channel));
      return lines;
    }

    // K9: Upload now and Retry: offline the upload fails at once; online it is uploading until the store confirms it
    // (the sample's store answers after UPLOAD_MS).
    kitTileSend(id: string) {
      upload(
        !!this.me.shOffline(),
        (s) => this.me.kitTileSet(id, s),
        (done) => {
          clearTimeout(this.me._kitTileT);
          this.me._kitTileT = setTimeout(done, UPLOAD_MS);
        },
      );
    }

    // K17: the map's zoom (which clears the status message), its drag and its keys.
    kitMapZoom(z: number, x?: number, y?: number) {
      this.me.kitMapSet(zoomTo({ ...(this.st.kitMapV ?? { z: 0, cx: 520, cy: 520 }) }, z, x, y));
    }
    kitMapVals(st: Any, who: string, me: Any, offline: boolean) {
      const out = sup(this, "kitMapVals", st, who, me, offline) as Any;
      const S = () => this.st;
      out.kitMapMove = (e: { clientX: number; clientY: number }) => {
        const d = this.me._kitDrag as { x: number; y: number; cx: number; cy: number; moved: boolean } | null;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved && !isDrag(dx, dy)) return;
        d.moved = true;
        const to = dragTo(d, dx, dy, this.me.kitMapGeo(S()).ppu);
        cancelAnimationFrame(this.me._kitRaf);
        this.me._kitRaf = requestAnimationFrame(() => this.me.kitMapSet(to));
      };
      out.kitMapKey = (e: { key: string; shiftKey?: boolean; currentTarget: unknown; preventDefault: () => void }) => {
        const k = e.key;
        const v = S().kitMapV as { z: number; cx: number; cy: number; cur?: string | null };
        const g = this.me.kitMapGeo(S()) as { x0: number; y0: number; uw: number; uh: number };
        if (k === "+" || k === "=" || k === "-" || k === "_") {
          e.preventDefault();
          this.kitMapZoom(v.z + (k === "+" || k === "=" ? 1 : -1));
          return;
        }
        const list = v.z && this.me.kitMapCfg().buildings ? inViewOrder(BUILDINGS as { id: string; x: number; y: number }[], g) : [];
        const pan = panBy(v, k, g.uw, g.uh);
        if (pan) {
          e.preventDefault();
          this.me.kitMapSet(e.shiftKey || !list.length ? pan : { cur: stepBuilding(list, v.cur, k), msg: "" });
          return;
        }
        if (k === "Enter" || k === " ") {
          e.preventDefault();
          if (!v.z) this.kitMapZoom(1);
          else if (v.cur) this.me.kitBldOpen(v.cur, e.currentTarget, true);
          else this.me.kitMapSet({ msg: PICK_FIRST });
        }
      };
      return out;
    }

    // K16: the paper's number line (English; a Spanish paper keeps the design's word list).
    kitPaperVals(st: Any) {
      const out = sup(this, "kitPaperVals", st) as Any;
      const d = (this.me.pgPaper ? this.me.pgPaper() : null) || {};
      if (out.kitPaper && out.kitPaper.lang === "en") out.kitPaper = { ...out.kitPaper, number: numberLine({ number: d.number, label: d.numLabel, title: d.title }) };
      return out;
    }

    // K15: the whole page gated by role.
    shVals() {
      const out = sup(this, "shVals") as Any;
      const P = page();
      const R = role(this.st.shWho);
      const area = P.area || P.tab || P.nav;
      const row = (ACCESS as Any[]).find((a) => a.area === area);
      const g = pageGate({ area: area ?? null, cell: row ? (row[R] as Cell) : null, gc: R === "gc", title: P.title || "", owner: OWNER_FIRST });
      return { ...out, shPageOk: g.ok, shPageDenied: g.denied, shPermTitle: g.title, shPermText: g.text, shPermLink: g.link };
    }

    // The shell template's kit index: K14's next-number line and K15's role-helper line, from the kit's words.
    pageVals() {
      const out = sup(this, "pageVals") as Any;
      if (page().file !== "_Shell.dc.html") return out;
      if (typeof out.pgNextP === "string") out.pgNextP = nextLine((nextP as (take?: boolean) => string)());
      if (typeof out.pgMayLine === "string") {
        const who = this.st.shWho;
        const R = role(who);
        const pay = may(who, "payments") as string;
        const idx = may(who, "index") as string;
        out.pgMayLine =
          (person(who) as { name: string }).name +
          ": Payments " +
          (pay !== "word" ? cellWords(pay) : R === "gc" ? "reads Paid, Not paid or Unknown, no amount" : "reads the balance as a word; schedule amounts " + (R === "pm" ? "on every job" : "on own jobs") + "; no ledger") +
          " · Quote " +
          cellWords(may(who, "quote") as string) +
          " · Index " +
          (R === "pm" && idx === "own" ? "every job" : cellWords(idx));
      }
      return out;
    }

    // The project frame: the track's words, the due chip, who is accountable, the context buttons.
    kitFrVals(st: Any, who: string, me: Any, offline: boolean) {
      const out = sup(this, "kitFrVals", st, who, me, offline) as Any;
      const id = st.kitJob || page().defaultJob || "P-1039";
      const now = this.me.kitStepNow(id) as string;
      const steps = STEPS as { id: string; name: string; color: string }[];
      const track = (out.kitFrTrack as Any[]).map((x, i) => {
        const w = trackWord(steps, i, now);
        return { ...x, word: w.word, cls: w.cls, cur: w.cur ? "step" : null, done: w.done, aria: x.name + ": " + w.word + (x.fact ? ", " + x.fact : "") + ". Open its tab" };
      });
      const nx = this.me.kitFrNext(id) as Any;
      const due = dueChip(nx.due);
      const acc = accountable(nx.who ? { name: out.kitFrWho, init: out.kitFrWhoInit } : null);
      const acts = frameActions(this.me.pgFrameActs ? this.me.pgFrameActs() : []);
      // The tab bar: the page's tab is current, except on the lead page (not one of the eight tabs); dots where something waits.
      const P = page();
      const leadTab = P.file === "Project-Lead.dc.html" && String(this.me.kitFrTabHref("overview", id)).indexOf(P.file) !== 0;
      const dots = (this.me.kitFrDots(id, me.role, who) ?? []) as string[];
      const tabs = (this.me.kitFrTabs() as [string, string][]).map(([tid, label]) => frameTab({ id: tid, label, href: this.me.kitFrTabHref(tid, id) }, leadTab ? null : P.tab || "overview", dots));
      return { ...out, kitFrTabsList: tabs, kitFrTrack: track, kitFrDue: due.text, kitFrDueCls: due.cls, kitFrWho: acc.who, kitFrWhoInit: acc.init, kitFrActs: acts, kitFrHasActs: acts.length > 0 };
    }

    // K6, K7, K9 and the K1 popover: their values and their Confirm and Save.
    kitVals() {
      const out = sup(this, "kitVals") as Any;
      const st = this.st;
      const S = () => this.st;
      const F = (out.kitF ?? {}) as Any;
      const R = role(st.shWho);
      const owner = R === "owner";
      const gc = R === "gc";
      const offline = !!this.me.shOffline();

      // K4: the stale alert's two ways out.
      out.kitStaleReload = () => {
        const r = reloadLatest((this.me._kitF0 ?? this.me.kitBlank()) as Any);
        this.me.setState({ kitStale: r.stale, kitStaleOk: r.staleOk, kitF: r.fields, kitE: {}, kitMsg: "", shDirty: r.dirty });
      };
      out.kitStaleKeep = () => {
        const r = keepMine();
        this.me.setState({ kitStale: r.stale, kitStaleOk: r.staleOk });
      };

      // K1 popover
      const cs = st.kitSet ? (this.me.kitSetting(st.kitSet) as SettingRow | null) : null;
      out.kitK1 = settingPopover(cs, cs ? !!this.me.kitIsSet(cs) : false, st.kitSetHere || "", owner, designLink);

      // K6 reason dialog
      const ask = (st.kitReason ?? null) as ReasonAsk | null;
      out.kitR = reasonView(ask, F, (x) => () => this.me.setState({ kitF: { ...S().kitF, list: x }, kitE: {}, kitMsg: "", shDirty: true }));
      out.kitRConfirm = () => {
        const f = (S().kitF ?? {}) as Any;
        const errs = reasonErrors(ask, f);
        if (this.me.kitBad(errs)) return;
        const done = this.me._kitReasonDo as ((r: string, t: string) => void) | undefined;
        const t = String(f.text || "").trim();
        this.kitSave(() =>
          this.kitRun(() => {
            this.me.setState({ shDirty: false }, () => {
              this.me.shClose(true);
              if (done) done(f.list || "", t);
            });
          }),
        );
      };

      // K7 evidence sheet
      const ev = st.kitEv ?? null;
      out.kitEvW = evidenceView(ev, F, !!st.kitEvAsk);
      out.kitEvFile = (e: { target?: { files?: FileList | null } }) => {
        const f0 = e?.target?.files ? e.target.files[0] : null;
        if (!f0) return;
        const r = evidenceFile(f0, ev?.version);
        this.me.setState({ kitF: { ...S().kitF, file: r.file }, kitE: { ...S().kitE, file: r.error }, shDirty: true });
      };
      out.kitEvSave = () => {
        const f = (S().kitF ?? {}) as Any;
        const errs = evidenceErrors(f, (S().kitE ?? {}).file);
        if (this.me.kitBad(errs)) return;
        const done = this.me._kitEvDo as ((r: unknown) => void) | undefined;
        this.kitSave(() =>
          this.kitRun(() => {
            this.me.kitDone((ev?.what ?? "") + " saved", null, true);
            if (done) done({ file: f.file, came: f.came, when: f.when, note: f.note });
          }),
        );
      };

      // K8 send sheet (P-31): who can be reached on each channel, the link's last day, and one send per opening.
      if (out.kitS31) {
        const sd = (st.kitSend ?? { doc: "contract-1039" }) as Any;
        const doc = this.me.kitDocInfo(sd.doc) as Any;
        const cts = this.me.kitContacts(doc.job) as Contact[];
        const Fn = (): Any => ({ ...this.me.kitBlank(), ...(S().kitF ?? {}) });
        const F31 = Fn();
        const s31 = out.kitS31 as Any;
        const checks = [...(s31.checks as Any[])];
        const u = untilCheck(F31.until);
        checks[checks.length - 1] = { t: u.t, ok: u.ok, bad: !u.ok, icon: u.ok ? "kitg-tick" : "kitg-stop" };
        const sent = !!F31.sent31;
        const off = (w: "email" | "text") => !!st.kitBusy || offline || sent || !!whyNot(cts, w);
        out.kitS31 = {
          ...s31,
          checks,
          stops: checks.filter((l) => !l.ok).length,
          offEmail: off("email"),
          offText: off("text"),
          whys: (sent ? ["Recorded above. Close the sheet, then open it again to send once more."] : (["email", "text"] as const).map((w) => whyNot(cts, w)).filter(Boolean)).map((t) => ({ t })),
        };
        const guard = (app: boolean, go: () => void) => () => {
          if (!maySend({ shut: String(s31.shut || ""), offline: !!this.me.shOffline(), app, noMail: !!s31.noMail, sent: !!Fn().sent31 })) return;
          go();
        };
        out.kitS31Email = guard(true, out.kitS31Email);
        out.kitS31Mine = guard(false, out.kitS31Mine);
        out.kitS31Text = guard(false, out.kitS31Text);
      }

      // K8 delivery rows: the status pill and what each row offers this person.
      const rows = (st.kitDel ?? []) as { id: string; status: string; link?: boolean; doc?: string | null }[];
      const withSteps = (r: Any) => {
        const raw = rows.find((x) => x.id === r.id);
        return raw ? { ...r, pill: pillClass(raw.status), ...rowSteps(raw, { gc, owner }) } : r;
      };
      if (Array.isArray(out.kitDelRows)) out.kitDelRows = (out.kitDelRows as Any[]).map(withSteps);
      if (Array.isArray(out.kitDelRowsJob)) out.kitDelRowsJob = (out.kitDelRowsJob as Any[]).map(withSteps);

      // K9 photo tiles: their words and offers, and Retake (a new photo beside the first, with Undo).
      const tiles = (st.kitTiles ?? []) as { id: string; subject: string; state: TileState }[];
      out.kitTileList = (out.kitTileList as Any[]).map((row, i) => ({
        ...row,
        ...tileView(tiles[i]!, !!row.act, SAMPLE_UPLOAD_PCT),
        retake: () => {
          const t = tiles[i]!;
          const nid = "n" + Date.now();
          this.me.setState({ kitTiles: retake((S().kitTiles ?? []) as typeof tiles, { id: t.id, subject: t.subject, state: t.state }, nid) });
          this.me.shToast("Retake added. The first photo is kept.", () => this.me.setState({ kitTiles: ((S().kitTiles ?? []) as typeof tiles).filter((x) => x.id !== nid) }));
        },
      }));
      out.kitTileStates = TILE_ORDER.map((k) => ({ word: tileWord(k, SAMPLE_UPLOAD_PCT), icon: TILE_STATES[k][1], cls: "kit-st is-" + k }));
      return out;
    }
  } as unknown as LogicClass;
}

