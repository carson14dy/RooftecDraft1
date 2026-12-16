import { IncludeSample } from "../../kit/IncludeSample";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { ApiError, newKey } from "../../lib/api";
import { useViewer } from "../../lib/viewer";
import { useOnline } from "../../shell/hooks";
import { useOffice } from "../../shell/office-context";
import { PageAfter, Page } from "../../ui/generated/_pages/Reports";
import { ExportParts } from "../../components/ExportParts";
import type { ExportPlan } from "../../lib/export-parts";
import { cpaPath, downloadCsv, exportRecords, listPath, loadAges, loadBaseline, loadDraftMeasured, loadFixes, loadJobChoices, loadLevel, loadMargin, loadPaperwork, loadQuotes, loadReceivables, loadRetired, loadReviews, loadSignedDocs, loadSources, loadTimers, writePilot } from "./client";
import { attemptAfter, attemptFor, baselineBody, COUNT_PARTS, countHidden, countStatuses, fixBody, fixNeeds, LINES, LIST_TABS, LOADING, needsLine, NO_SHEET, OWNER_ONLY, personRows, PILOT_PARTS, pilotHidden, pilotStatuses, REPORTS_UNDRAWN, reportsValues, reviewBody, reviewNeeds, SAVE_LINES, secFromHash, sheetRefusal, statusOf, type AgesBody, type Attempt, type BaselineBody, type DraftBody, type FixesBody, type Level, type Load, type MarginBody, type PaperworkBody, type QuotesBody, type ReceivablesBody, type ReportsInput, type RetiredBody, type ReviewsBody, type Sec, type SheetState, type SourcesBody, type TimersBody } from "./values";

// Reports (A48b): the live office page on A21's pattern. It sits inside the office layout, reads the frame bag and the one popup manager through
// useOffice(), reads through app/pages/reports/client.ts, and draws the generated `Reports` board from values.ts. The section on show is the hash's
// (#dates #receivables #margin #quality #exports), as the design has it.
//
// Who sees what: the person's level on the Reports area comes from GET /api/me/access (`may.reports`), never from a role name. Full draws the Owner's
// board; Read (a stored Reports Read for Sales, the Project manager or the General contractor) draws the Sales board: the paperwork dates, every other
// section "Owner only."; None is the refusal panel. Each section also says "Owner only." when its own route answers 403, and an error line, never an
// empty table, when a read fails.
//
// Deviations from the design, recorded (docs/changes/2026-12-12-A48b-screen.md):
//  - parts with no source are off and draw no sample rows (REPORTS_UNDRAWN: found by place, never by label); the Canvass (door counts) tab is not listed;
//  - the receivables table draws a job's receivable only (the other columns have no source); unpaid invoices by age are counts, one total row;
//  - the margin table draws the contract and, under the job, its direct cost and realized margin (unknown with its reason);
//  - "Export for the CPA…" takes the person to From and To days under the exports list (the design's sheet has a period and a basis; the export is a cash ledger
//    for the days named), and the CPA download is fetched so a refusal while the revenue switch is off is said; the list CSVs sit beside it.

const dayIn = (tz: string, at = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(at);

export function ReportsPage() {
  const { bag, m } = useOffice();
  const viewer = useViewer();
  const online = useOnline();
  const tz = viewer.timeZone ?? "America/Chicago";
  const [sec, setSec] = useState<Sec>("dates");
  const [tries, setTries] = useState(0);
  const [level, setLevel] = useState<Level>("loading");
  const [paperwork, setPaperwork] = useState<Load<PaperworkBody>>(LOADING);
  const [receivables, setReceivables] = useState<Load<ReceivablesBody>>(LOADING);
  const [ages, setAges] = useState<Load<AgesBody>>(LOADING);
  const [margin, setMargin] = useState<Load<MarginBody>>(LOADING);
  const [timers, setTimers] = useState<Load<TimersBody>>(LOADING);
  const [draft, setDraft] = useState<Load<DraftBody>>(LOADING);
  const [sources, setSources] = useState<Load<SourcesBody>>(LOADING);
  const [quotes, setQuotes] = useState<Load<QuotesBody>>(LOADING);
  const [retired, setRetired] = useState<Load<RetiredBody>>(LOADING);
  const [fixes, setFixes] = useState<Load<FixesBody>>(LOADING);
  const [baseline, setBaseline] = useState<Load<BaselineBody>>(LOADING);
  const [reviews, setReviews] = useState<Load<ReviewsBody>>(LOADING);
  const [sheet, setSheet] = useState<SheetState>(NO_SHEET);
  const [soon, setSoon] = useState(false);
  const [fig, setFig] = useState<string | undefined>();
  const [mounted, setMounted] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  const popRoot = useRef<HTMLDivElement | null>(null);
  const today = useMemo(() => dayIn(tz), [tz]);

  // The section on show is the hash's; a plain "#receivables" link changes it with no navigation.
  useEffect(() => {
    setMounted(true);
    const on = () => setSec(secFromHash(window.location.hash));
    on();
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  // ---- reads: every round takes a number and only the newest round's answers are drawn (an older answer never overwrites a newer one)
  const epoch = useRef(0);
  const readAll = useCallback(async () => {
    const mine = ++epoch.current;
    const live = <T,>(set: (l: Load<T>) => void) => (l: Load<T>) => {
      if (mine === epoch.current) set(l);
    };
    setPaperwork(LOADING); setReceivables(LOADING); setAges(LOADING); setMargin(LOADING); setTimers(LOADING); setDraft(LOADING); setSources(LOADING); setQuotes(LOADING); setRetired(LOADING);
    setFixes(LOADING); setBaseline(LOADING); setReviews(LOADING);
    const got = await loadLevel();
    if (mine !== epoch.current) return;
    setLevel(got);
    // The Owner's board reads every section; the Sales board only the dates. A person with no level reads nothing.
    if (got === "full" || got === "read") void loadPaperwork().then(live(setPaperwork));
    if (got === "full") {
      void loadReceivables().then(live(setReceivables));
      void loadAges().then(live(setAges));
      void loadMargin().then(live(setMargin));
      void loadTimers().then(live(setTimers));
      void loadDraftMeasured().then(live(setDraft));
      // The three W8 counts are the full level's alone (the Owner and an Admin): a Reports Read keeps "Owner only." with no request.
      void loadSources().then(live(setSources));
      void loadQuotes().then(live(setQuotes));
      void loadRetired().then(live(setRetired));
      // The pilot records are the full level's alone too: a Reports Read makes no request for them.
      void loadFixes().then(live(setFixes));
      void loadBaseline().then(live(setBaseline));
      void loadReviews().then(live(setReviews));
    }
  }, []);
  useEffect(() => {
    void readAll();
    return () => {
      epoch.current++;
    };
  }, [tries, readAll]);

  // ---- the page's own export parts: the CPA ledger for two days, the list CSVs, the records export
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`);
  const [to, setTo] = useState(today);
  const [basis, setBasis] = useState<"cash" | "accrual">("cash");
  const [exp, setExp] = useState<{ busy: string; msg: string }>({ busy: "", msg: "" });
  // The records export's plan, kept when it has more than one part: part 1 downloads at once, the others from the buttons it draws.
  const [plan, setPlan] = useState<ExportPlan | null>(null);
  const toast = (t: string) => m.toast.show(t, null);
  const runCpa = async () => {
    if (exp.busy) return;
    if (!online) return setExp({ busy: "", msg: LINES.offline });
    if (!from || !to) return setExp({ busy: "", msg: LINES.cpaDays });
    if (from > to) return setExp({ busy: "", msg: LINES.cpaOrder });
    setExp({ busy: "cpa", msg: "" });
    try {
      await downloadCsv(cpaPath(from, to, basis), `cpa-export${basis === "accrual" ? "-accrual" : ""}-${from}-to-${to}.csv`);
      setExp({ busy: "", msg: LINES.cpaDone });
    } catch (e) {
      // 403 revenue_totals_off is said, not hidden: the CPA ledger is a company total.
      setExp({ busy: "", msg: e instanceof ApiError ? (e.code === "revenue_totals_off" ? LINES.cpaOff : e.status === 403 ? OWNER_ONLY : LINES.cpaFailed) : LINES.cpaFailed });
    }
  };
  const runList = async (tab: string) => {
    if (exp.busy) return;
    if (!online) return setExp({ busy: "", msg: LINES.offline });
    setExp({ busy: tab, msg: "" });
    try {
      await downloadCsv(listPath(tab), `index-${tab}.csv`);
      setExp({ busy: "", msg: LINES.listDone });
    } catch (e) {
      setExp({ busy: "", msg: e instanceof ApiError && e.status === 403 ? OWNER_ONLY : LINES.listFailed });
    }
  };
  const runRecords = async () => {
    if (exp.busy) return;
    if (!online) return toast(LINES.offline);
    setExp({ busy: "records", msg: "" });
    setPlan(null);
    try {
      const x = await exportRecords();
      if (x.parts > 1) {
        setPlan(x);
        toast(LINES.recordsParts.replace("{1}", String(x.parts)));
      }
    } catch {
      toast(LINES.recordsFailed);
    }
    setExp({ busy: "", msg: "" });
  };


  // ---- the three sheets (PG-FIX, PG-BASE, PG-REV): each Save writes through its route with one idempotency key per attempt. The key is kept while the
  // same body is sent again (a retry after a refusal or a lost answer) and is new after a success or when the person changed what is sent.
  const attempt = useRef<Attempt | null>(null);
  const saving = useRef(false);
  const chosenJob = useRef("");
  // Each opened sheet takes a number; a save that finishes after its sheet was closed (and another opened) is stale and leaves the new sheet alone.
  const sheetEpoch = useRef(0);
  const openSheet = (id: string, F: Record<string, string>, e: unknown) => {
    sheetEpoch.current++;
    attempt.current = null;
    chosenJob.current = "";
    setSheet({ ...NO_SHEET, F });
    m.open(id, (e as { currentTarget?: Element | null } | undefined)?.currentTarget ?? null);
  };
  const setField = (key: string, value: string) => {
    if (key === "job") {
      chosenJob.current = value;
      if (value) void loadSignedDocs(value, tz).then((docs) => { if (chosenJob.current === value) setSheet((s) => ({ ...s, docs })); });
    }
    setSheet((s) => ({ ...s, F: { ...s.F, [key]: value, ...(key === "job" ? { doc: "" } : {}) }, E: { ...s.E, [key]: "" }, msg: "", ...(key === "job" ? { docs: value ? LOADING : null } : {}) }));
  };
  const save = async (kind: "fix" | "base" | "rev") => {
    if (saving.current || !online) return;
    const F = sheet.F;
    const needs = kind === "fix" ? fixNeeds(F) : kind === "rev" ? reviewNeeds(F) : {};
    const first = Object.keys(needs)[0];
    if (first) {
      setSheet((s) => ({ ...s, E: needs, msg: needsLine(needs[first]!) }));
      window.setTimeout(() => document.getElementById(`pg-f-${first}`)?.focus(), 0);
      return;
    }
    const path = kind === "fix" ? "/api/pilot/fixes" : kind === "base" ? "/api/pilot/baseline" : "/api/pilot/reviews";
    const body = kind === "fix" ? fixBody(F) : kind === "base" ? baselineBody(F) : reviewBody(F);
    const json = JSON.stringify(body);
    const sent = attemptFor(attempt.current, kind, json, newKey);
    attempt.current = sent;
    const mine = sheetEpoch.current;
    saving.current = true;
    setSheet((s) => ({ ...s, busy: true, E: {}, msg: "" }));
    const r = await writePilot(path, { idempotencyKey: sent.key, ...body });
    saving.current = false;
    const stale = mine !== sheetEpoch.current;
    if (stale) {
      // The sheet this save came from is gone and another may be open: the saved record is still said and drawn, but nothing of the new sheet is reset or closed.
      if (r.ok) {
        toast(SAVE_LINES[kind]);
        if (kind === "fix") void loadFixes().then(setFixes);
        else if (kind === "base") void loadBaseline().then(setBaseline);
        else void loadReviews().then(setReviews);
      }
      return;
    }
    attempt.current = attemptAfter(sent, r);
    if (r.ok) {
      setSheet(NO_SHEET);
      m.close(true);
      toast(SAVE_LINES[kind]);
      if (kind === "fix") void loadFixes().then(setFixes);
      else if (kind === "base") void loadBaseline().then(setBaseline);
      else void loadReviews().then(setReviews);
      return;
    }
    // A refused value is the server's own message on its field; anything else (no answer, a 5xx) is said as not saved, and the same key is tried again.
    const said = r.message && r.status >= 400 && r.status < 500 ? sheetRefusal(r.field, r.message) : { E: {}, msg: SAVE_LINES.failed };
    setSheet((s) => ({ ...s, busy: false, ...said }));
    const at = Object.keys(said.E)[0];
    if (at) window.setTimeout(() => document.getElementById(`pg-f-${at}`)?.focus(), 0);
  };

  const input: ReportsInput = {
    viewer, level, sec, today, paperwork, receivables, ages, margin, timers, draft, sources, quotes, retired, fixes, baseline, reviews, sheet, ui: { soon, fig, offline: !online }, office: bag,
    actions: {
      datesAll: () => setSoon(false),
      datesSoon: () => setSoon(true),
      retry: () => setTries((n) => n + 1),
      openFig: (id, e) => {
        sheetEpoch.current++; // the figure's popup replaces any sheet: a save still on its way no longer owns what is on show
        setFig(id);
        m.open("PG-FIG", (e as { currentTarget?: Element | null } | undefined)?.currentTarget ?? null);
      },
      cpa: () => {
        const el = document.getElementById("pg-own-from");
        el?.scrollIntoView({ block: "center" });
        el?.focus();
      },
      records: () => void runRecords(),
      fixOpen: (e) => {
        openSheet("PG-FIX", { what: "", job: "", doc: "", min: "" }, e);
        void loadJobChoices().then((jobs) => setSheet((x) => ({ ...x, jobs })));
      },
      baseOpen: (e) => openSheet("PG-BASE", {}, e),
      revOpen: (e) => openSheet("PG-REV", { fig: "", res: "", date: today, who: "", note: "" }, e),
      fixSave: () => void save("fix"),
      baseSave: () => void save("base"),
      revSave: () => void save("rev"),
      field: setField,
    },
  };
  const values: Record<string, any> = { ...bag, ...reportsValues(input), kitAnch: String(bag.shAnchStyle ?? "") };
  const status = statusOf(input);
  const partLines = [...countStatuses(input), ...pilotStatuses(input)];
  const hideNow = new Set([...countHidden(input), ...pilotHidden(input)]);
  const people = personRows(quotes);
  const ownBlock = level === "full" && sec === "exports";

  // ---- by DOM, after each draw (a layout effect: the marks are on before the words walk that follows the draw)
  useLayoutEffect(() => {
    const r = root.current;
    if (!r) return;
    // Parts with no live meaning are found by place (REPORTS_UNDRAWN), never by label: in Español the words walk rewrites the labels.
    for (const sel of REPORTS_UNDRAWN) r.querySelectorAll<HTMLElement>(sel).forEach((b) => (b.style.display = "none"));
    // The W8 parts draw once their own read answered; until then, or after a failure or a 403, the table stays off and the line below says why (never 0).
    for (const p of [...COUNT_PARTS, ...PILOT_PARTS]) for (const sel of p.hide) r.querySelectorAll<HTMLElement>(sel).forEach((b) => (b.style.display = hideNow.has(sel) ? "none" : ""));
    // A fix row (its words, the day, minutes and who logged it) and its job number are the records' own text: the words walk leaves them as they are.
    r.querySelectorAll<HTMLElement>('[data-s="quality"] > .pg-sub2:nth-child(7) ul.pg-log > li > span, [data-s="quality"] > .pg-sub2:nth-child(7) a.pg-lk').forEach((b) => b.setAttribute("data-sh-nw", ""));
    // A person's name in the By person rows is the records' own text: the words walk leaves it as it is (the server's "No seller recorded" is a word).
    r.querySelectorAll<HTMLElement>('[data-s="accepted"] tbody:nth-of-type(1) tr:not(.pg-gh) > th').forEach((b, n) => (people[n] ? b.setAttribute("data-sh-nw", "") : b.removeAttribute("data-sh-nw")));
    // A job number is the records' own text: the words walk leaves it as it is.
    r.querySelectorAll<HTMLElement>(".pg-jt tbody th.sv-num, .pg-jt a.pg-lk.sv-num").forEach((b) => b.setAttribute("data-sh-nw", ""));
  });

  // The fix sheet's job choices are the company's own text (a job number and an address).
  useLayoutEffect(() => {
    popRoot.current?.querySelectorAll<HTMLElement>("#pg-f-job > option:not(:first-child)").forEach((b) => b.setAttribute("data-sh-nw", ""));
  });

  const Own: ReactNode = ownBlock ? (
    <section className="sv-card sv-sf pg-sec" aria-labelledby="pg-own-h">
      <div className="sv-hdr">
        <h2 id="pg-own-h" className="sv-h2" tabIndex={-1}>{LINES.cpaH}</h2>
      </div>
      <p className="kit-p kit-muted">{LINES.cpaNote}</p>
      <div className="kit-row">
        <label className="sv-lab">
          {LINES.from}
          <input id="pg-own-from" className="sv-fld sv-f" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="sv-lab">
          {LINES.to}
          <input id="pg-own-to" className="sv-fld sv-f" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="sv-lab">
          {LINES.basis}
          <select id="pg-own-basis" className="sv-fld sv-f" value={basis} onChange={(e) => setBasis(e.target.value === "accrual" ? "accrual" : "cash")}>
            <option value="cash">{LINES.cash}</option>
            <option value="accrual">{LINES.accrual}</option>
          </select>
        </label>
        <button type="button" className="sv-btn sv-pri sv-f" disabled={!!exp.busy} onClick={() => void runCpa()}>{LINES.csv}</button>
      </div>
      {exp.msg ? <p className="kit-refuse" role="alert">{exp.msg}</p> : null}
      <h3 className="kit-h3">{LINES.lists}</h3>
      <ul className="pg-exl">
        {LIST_TABS.map(([tab, name]) => (
          <li key={tab}>
            <div><b>{name}</b></div>
            <button type="button" className="kit-act sv-f" disabled={!!exp.busy} aria-label={LINES.listAria.replace("{1}", name)} onClick={() => void runList(tab)}>{LINES.csv}</button>
          </li>
        ))}
      </ul>
    </section>
  ) : null;

  return (
    <>
      {/* data-sh-words: the page reads in the person's language through the word files (app/shell/words.ts). */}
      <div data-sh-words="" style={{ display: "contents" }} ref={root}>
        {Page(values)}
        {status ? (
          <div className="kit-panel" role={status.kind === "loading" ? "status" : "alert"}>
            <p>{status.text}</p>
            {status.retry ? <button type="button" className="kit-act sv-f" onClick={() => setTries((n) => n + 1)}>{LINES.retry}</button> : null}
          </div>
        ) : null}
        {viewer.role === "owner_admin" ? <IncludeSample onChange={() => setTries((n) => n + 1)} /> : null}
        <ExportParts plan={plan} />
        {partLines.map((l) => (
          <div key={l.part} className="kit-panel" role={l.kind === "loading" ? "status" : "alert"}>
            <p>{l.text}</p>
            {l.retry ? <button type="button" className="kit-act sv-f" onClick={() => setTries((n) => n + 1)}>{LINES.retry}</button> : null}
          </div>
        ))}
        {Own}
      </div>
      {/* The popups are drawn outside <main>, as the sample frame draws them (its `after`). */}
      {mounted ? createPortal(<div data-sh-words="" style={{ display: "contents" }} ref={popRoot}>{PageAfter(values)}</div>, document.body) : null}
    </>
  );
}
