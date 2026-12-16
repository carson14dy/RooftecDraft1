import { IncludeSample } from "../../kit/IncludeSample";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import { AcknowledgeWarnings } from "../../kit/AcknowledgeWarnings";
import { acknowledgeRequired } from "../../lib/acknowledge";
import { useViewer } from "../../lib/viewer";
import { useOnline } from "../../shell/hooks";
import { useOffice } from "../../shell/office-context";
import { PageAfter, Page } from "../../ui/generated/_pages/Index";
import { Kit } from "../../ui/generated/_shell/Kit";
import { Sheets } from "../../ui/generated/_shell/Sheets";
import { loadList as loadCustomers, mergeInto, undoMerge } from "../team/customers/client";
import { addressLine, statusWord, type CustomerRow } from "../team/customers/panel";
import {
  ApiError, deleteJob, loadCsv, loadJobIds, loadRevision, loadTab, loadWindowDays, newKey, NOT_LOADED, purgeJob, restoreDeleted, restoreRetired, TABS,
  type LoadState, type TabKey, type TabLoad,
} from "./client";
import { hashOf, indexUndrawn, indexValues, jobIdsOf, mergeArgs, readHash, tabOf, tabsFor, type DupPair, type IndexActions, type IndexUi, type ReasonKind } from "./values";

// The Index (A47): the generated Index board (app/ui/generated/_pages/Index.tsx) on the engine's lists (GET /api/index/:tab). It sits in the office
// layout, reads the frame bag and the one popup manager through useOffice(), and reads and writes through the engine's routes (server/index-lists.ts,
// server/index-delete.ts) and A45's merge (server/customers.ts), so authorize(), cookies and View as apply. Every tab is read when the page opens
// (the tab strip counts them) and again after each write; a read that fails is "unavailable", never "none".
//
// What the design draws with no source here is left undrawn by its place (indexUndrawn), never by label (in Español the words walk rewrites every
// label): the leads not filed yet, the legal-clock and unpaid chips, the customers' phone and consent, the warranties' callbacks, Repeat job, and
// Delete for good on the Archive (the server deletes for good only a job already in Deleted).

const FAILED = "Could not save. Check the connection and try again.";
const OFFLINE = "Changing the Index needs a connection. Nothing was saved.";
const NO_ID = "That job could not be found. Reload the page and try again.";

const triggerOf = (e: unknown): Element | null => ((e as { currentTarget?: Element | null } | undefined)?.currentTarget ?? null) as Element | null;
const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : FAILED);

/** Pairs of customer records with the same name (the Owner's rail): the first two records of a name, kept first. */
function duplicatePairs(rows: readonly CustomerRow[]): DupPair[] {
  const by = new Map<string, CustomerRow[]>();
  for (const c of rows) {
    const k = c.name.trim().toLowerCase();
    if (k) by.set(k, [...(by.get(k) ?? []), c]);
  }
  const out: DupPair[] = [];
  for (const group of by.values()) {
    if (group.length < 2) continue;
    // The record with more jobs is kept.
    const [a, b] = [...group].sort((x, y) => y.jobs.length - x.jobs.length) as [CustomerRow, CustomerRow];
    const rec = (c: CustomerRow) => ({
      id: c.jobs[0]?.jobNumber ?? "no job yet", href: `/team/customers?customer=${encodeURIComponent(c.id)}`, name: c.name, where: addressLine(c.jobs[0]),
      phone: c.jobs.length === 1 ? "1 job" : c.jobs.length + " jobs", step: c.jobs[0] ? statusWord(c.jobs[0].status) : "no job yet",
    });
    out.push({ key: [a.id, b.id].sort().join(">"), why: "The same name on two records", ids: [a.id, b.id], revisions: [a.revision, b.revision], names: [a.name, b.name], recs: [rec(a), rec(b)] });
  }
  return out;
}

export function IndexPage() {
  const { bag, m } = useOffice();
  const viewer = useViewer();
  const online = useOnline();
  const navigate = useNavigate();
  const owner = viewer.seat === "owner";
  const wanted = tabsFor(viewer);
  const wantedKey = wanted.join(",");

  const [hash, setHash] = useState("");
  const [now, setNow] = useState<Date | null>(null);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [tabs, setTabs] = useState<Partial<Record<TabKey, TabLoad>>>({});
  const [projectIds, setProjectIds] = useState<ReadonlyMap<string, string>>(new Map());
  const [windowDays, setWindowDays] = useState<number | null>(null);
  const [customers, setCustomers] = useState<{ state: LoadState; rows: CustomerRow[] }>({ state: "loading", rows: [] });
  const [ui, setUi] = useState<IndexUi>({});
  const [tries, setTries] = useState(0);
  const [mounted, setMounted] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);

  // ---- the address: #tab=…&q=…&source=…
  useEffect(() => {
    setMounted(true);
    setNow(new Date());
    const read = () => {
      const h = readHash(window.location.hash);
      setHash(window.location.hash);
      if (window.location.hash) setUi((u) => ({ ...u, q: h.q, src: h.source }));
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const tab = tabOf(readHash(hash).tab, viewer);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const writeHash = (q: string, src: string) => {
    try {
      window.history.replaceState(null, "", hashOf(tabRef.current, q, src));
    } catch {
      // no history: the address stays as it was
    }
  };

  // ---- reads: every read takes a number and only the newest answer is drawn
  const seq = useRef(0);
  const readAll = useCallback(async () => {
    const mine = ++seq.current;
    await Promise.all(
      wantedKey.split(",").map(async (t) => {
        const r = await loadTab(t as TabKey, t === "deleted" && !!uiRef.current.old);
        if (mine === seq.current) setTabs((x) => ({ ...x, [t]: r }));
      }),
    );
    if (mine === seq.current) setFetchedAt(new Date());
    const ids = await loadJobIds();
    if (mine === seq.current) setProjectIds(ids);
    if (owner) {
      const c = await loadCustomers();
      if (mine === seq.current) setCustomers({ state: c.state, rows: c.customers });
    }
  }, [wantedKey, owner]);
  useEffect(() => {
    void readAll();
  }, [readAll, tries]);
  useEffect(() => {
    void loadWindowDays().then(setWindowDays);
  }, []);
  // The Deleted tab reads again when the "more than N days ago" chip is pressed.
  const oldOn = !!ui.old;
  useEffect(() => {
    if (!owner) return;
    let live = true;
    void loadTab("deleted", oldOn).then((r) => live && setTabs((x) => ({ ...x, deleted: r })));
    return () => {
      live = false;
    };
  }, [oldOn, owner]);

  // The window as the server's own dates say it, when the Settings list could not be read: a deleted job's restorable-until less its deleted time.
  const window0 = windowDays ?? (() => {
    const r = tabs.deleted?.rows.find((x) => x.deletedAt && x.restorableUntil);
    const n = r ? Math.round((Date.parse(String(r.restorableUntil)) - Date.parse(String(r.deletedAt))) / 86_400_000) : NaN;
    return Number.isInteger(n) && n >= 0 ? n : null;
  })();

  // ---- writes
  const toast = (t: string, undo?: () => void) => m.toast.show(t, undo ?? null);
  const busy = useRef(false);
  const keys = useRef(new Map<string, string>());
  const keyFor = (k: string) => {
    if (!keys.current.has(k)) keys.current.set(k, newKey());
    return keys.current.get(k)!;
  };
  const revision = useRef<number | null>(null);
  // The ids the page acts on (open, delete, restore, purge): the rows' own `projectId` (Jobs, Archive and Deleted: a deleted job is in no other list),
  // then the job routes' lists. The links in the other tabs use the jobs and archive rows and the job routes' lists, never a deleted job.
  const actIds = new Map([...projectIds, ...jobIdsOf(tabs, ["jobs", "archive", "deleted"])]);
  const jobIds = new Map([...projectIds, ...jobIdsOf(tabs)]);
  const actIdsRef = useRef(actIds);
  actIdsRef.current = actIds;
  const idOf = (job: string) => actIdsRef.current.get(job) ?? "";

  const openReason = (kind: ReasonKind, job: string, e?: unknown) => {
    if (!online) return toast(OFFLINE);
    const id = idOf(job);
    if (!id) return toast(NO_ID);
    revision.current = null;
    setUi((u) => ({ ...u, reason: { kind, job, text: "", err: "", msg: "", busy: false, ready: kind !== "restore-retired" } }));
    m.open("K6", triggerOf(e));
    if (kind === "restore-retired") {
      void loadRevision(id).then(
        (rev) => {
          revision.current = rev;
          setUi((u) => (u.reason?.job === job ? { ...u, reason: { ...u.reason, ready: true } } : u));
        },
        () => setUi((u) => (u.reason?.job === job ? { ...u, reason: { ...u.reason, msg: "The job could not be read. Close this and try again." } } : u)),
      );
    }
  };
  const reasonGo = async (acknowledged: readonly string[] = []) => {
    const r = uiRef.current.reason;
    if (!r || busy.current) return;
    const id = idOf(r.job);
    const text = r.text.trim().slice(0, 500);
    if (r.kind !== "restore-deleted" && !text) return setUi((u) => ({ ...u, reason: u.reason && { ...u.reason, err: "Enter a reason." } }));
    if (!online) return setUi((u) => ({ ...u, reason: u.reason && { ...u.reason, msg: OFFLINE } }));
    if (!id) return setUi((u) => ({ ...u, reason: u.reason && { ...u.reason, msg: NO_ID } }));
    if (r.kind === "restore-retired" && revision.current === null) return setUi((u) => ({ ...u, reason: u.reason && { ...u.reason, msg: "Still reading the job. Try again in a moment." } }));
    busy.current = true;
    setUi((u) => ({ ...u, reason: u.reason && { ...u.reason, busy: true, err: "", msg: "" } }));
    try {
      if (r.kind === "delete") await deleteJob(id, text, keyFor(`delete ${id}`), acknowledged);
      else if (r.kind === "restore-deleted") await restoreDeleted(id, keyFor(`restore ${id}`));
      else await restoreRetired(id, text, revision.current!);
      keys.current.delete(`${r.kind === "delete" ? "delete" : "restore"} ${id}`);
      m.close(true);
      setUi((u) => ({ ...u, reason: null }));
      toast(r.kind === "delete" ? `${r.job} deleted. Restore it from Deleted.` : r.kind === "restore-deleted" ? `${r.job} restored to the Archive.` : `${r.job} restored. It is back in the open list.`);
    } catch (e) {
      // Deleting an open job retires it first: the server's warning is shown with Acknowledge, and the same request goes again (nothing was written).
      const warned = r.kind === "delete" ? acknowledgeRequired(e) : null;
      if (warned) setUi((u) => ({ ...u, reason: u.reason && { ...u.reason, busy: false, warnings: warned, acked: [...acknowledged] } }));
      else setUi((u) => ({ ...u, reason: u.reason && { ...u.reason, busy: false, msg: messageOf(e) } }));
    } finally {
      busy.current = false;
    }
    await readAll();
  };

  /** Acknowledge one warning of the delete; the request goes again once every warning the server named is acknowledged. */
  const acknowledgeDelete = (fingerprint: string) => {
    const r = uiRef.current.reason;
    if (!r?.warnings) return;
    const acked = [...new Set([...(r.acked ?? []), fingerprint])];
    setUi((u) => ({ ...u, reason: u.reason && { ...u.reason, acked } }));
    if (r.warnings.every((w) => w.acknowledged || acked.includes(w.fingerprint))) void reasonGo(acked);
  };

  const openPurge = (job: string, e?: unknown) => {
    if (!online) return toast(OFFLINE);
    setUi((u) => ({ ...u, df: { id: job, typed: "", err: "", blocked: "", busy: false } }));
    m.open("PG-DFG", triggerOf(e));
  };
  const purgeGo = async () => {
    const d = uiRef.current.df;
    if (!d || busy.current || !online) return;
    const id = idOf(d.id);
    if (d.typed.trim().toUpperCase() !== d.id) return setUi((u) => ({ ...u, df: u.df && { ...u.df, err: `Type ${d.id} exactly to delete it for good.` } }));
    if (!id) return setUi((u) => ({ ...u, df: u.df && { ...u.df, err: NO_ID } }));
    busy.current = true;
    setUi((u) => ({ ...u, df: u.df && { ...u.df, busy: true, err: "" } }));
    try {
      await purgeJob(id, d.id, keyFor(`purge ${id}`));
      keys.current.delete(`purge ${id}`);
      m.close(true);
      setUi((u) => ({ ...u, df: null }));
      toast(`${d.id} deleted for good`);
    } catch (e) {
      // A refusal (409 purge_refused) names what the job holds; it stays on file and can still be restored.
      // The server's sentence ends with "can still be restored", so none is added here.
      if (e instanceof ApiError && e.status === 409 && e.code === "purge_refused") setUi((u) => ({ ...u, df: u.df && { ...u.df, busy: false, blocked: `${d.id} cannot be deleted for good. ${e.message}` } }));
      else setUi((u) => ({ ...u, df: u.df && { ...u.df, busy: false, err: messageOf(e) } }));
    } finally {
      busy.current = false;
    }
    await readAll();
  };

  const exGo = async () => {
    const x = uiRef.current.ex;
    if (!x || busy.current || !online) return;
    if (x.pick === "all") {
      m.close(true);
      navigate("/settings#st-backup");
      return;
    }
    busy.current = true;
    setUi((u) => ({ ...u, ex: u.ex && { ...u.ex, busy: true, err: "" } }));
    try {
      const t = tabRef.current;
      const { blob, file } = await loadCsv(t, t === "deleted" && !!uiRef.current.old);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const n = tabs[t]?.rows.length ?? 0;
      setUi((u) => ({ ...u, ex: u.ex && { ...u.ex, busy: false, file, out: [`Rows in the file: ${n}`, "The whole list is in the file; the search and filters on the screen are not applied", t === "photos" || t === "documents" ? "Left out: the files themselves; Everything on file holds them" : "Left out: nothing"] } }));
    } catch (e) {
      setUi((u) => ({ ...u, ex: u.ex && { ...u.ex, busy: false, err: messageOf(e) } }));
      toast(messageOf(e));
    } finally {
      busy.current = false;
    }
  };

  // ---- the duplicates rail: "Compare and merge…" opens the compare sheet (P-126) with both records; Merge there calls A45's merge (the record not kept
  // into the one kept), Cancel closes it with nothing merged. Undo goes through A45's undo.
  const pairs = duplicatePairs(customers.rows);
  const dupCompare = (pair: DupPair, e?: unknown) => {
    if (!online) return toast(OFFLINE);
    setUi((u) => ({ ...u, cmp: { key: pair.key, keep: 0, busy: false } }));
    m.open("P-126", triggerOf(e) ?? document.getElementById("pg-dup-cmp"));
  };
  const dupMerge = async (pair: DupPair, pick: 0 | 1) => {
    if (!online) return toast(OFFLINE);
    if (busy.current) return;
    busy.current = true;
    setUi((u) => ({ ...u, cmp: u.cmp && { ...u.cmp, busy: true } }));
    const { keep, gone, revision, names } = mergeArgs(pair, pick);
    const key = `merge ${gone}>${keep}`;
    try {
      const r = await mergeInto(gone, keep, revision, keyFor(key));
      keys.current.delete(key);
      const undo = () => {
        void (async () => {
          try {
            await undoMerge(gone, r.revision);
            setUi((u) => ({ ...u, merged: null }));
          } catch (e) {
            toast(messageOf(e));
          }
          await readAll();
        })();
      };
      m.close(true);
      setUi((u) => ({ ...u, cmp: null, merged: { key: pair.key, text: `Kept the record for ${names[0]}. Both records now list under one customer.`, undo } }));
      toast(`${names[1]} merged into ${names[0]}.`, undo);
    } catch (e) {
      // 409 open_job_conflict comes with its reason in plain words: it is shown as the server said it, and nothing was merged.
      m.close(true);
      setUi((u) => ({ ...u, cmp: null }));
      toast(messageOf(e));
    } finally {
      busy.current = false;
    }
    await readAll();
  };

  const actions: IndexActions = {
    retry: () => setTries((n) => n + 1),
    q: (q) => {
      setUi((u) => ({ ...u, q }));
      writeHash(q, uiRef.current.src ?? "");
    },
    patch: (p) => {
      setUi((u) => ({ ...u, ...p }));
      if ("src" in p) writeHash(uiRef.current.q ?? "", p.src ?? "");
    },
    sort: (k) => setUi((u) => ({ ...u, sort: u.sort?.k === k ? { k, dir: (u.sort.dir * -1) as 1 | -1 } : { k, dir: 1 } })),
    openReason,
    openPurge,
    purgeType: (t) => setUi((u) => ({ ...u, df: u.df && { ...u.df, typed: t, err: "" } })),
    purgeGo: () => void purgeGo(),
    exOpen: (e) => {
      setUi((u) => ({ ...u, ex: { pick: "csv", out: null, busy: false, file: "", err: "" } }));
      m.open("PG-EXP", triggerOf(e));
    },
    exPick: (pick) => setUi((u) => ({ ...u, ex: u.ex && { ...u.ex, pick } })),
    exGo: () => void exGo(),
    reasonType: (t) => setUi((u) => ({ ...u, reason: u.reason && { ...u.reason, text: t.slice(0, 500), err: "" } })),
    reasonGo: () => void reasonGo(),
    dupCompare: (p, e) => dupCompare(p, e),
    dupPick: (keep) => setUi((u) => ({ ...u, cmp: u.cmp && { ...u.cmp, keep } })),
    dupMerge: (p, keep) => void dupMerge(p, keep),
    dupNot: (p) => {
      setUi((u) => ({ ...u, notDup: [...(u.notDup ?? []), p.key] }));
      toast(`Marked not a duplicate: ${p.names[0]} and ${p.names[1]}`, () => setUi((u) => ({ ...u, notDup: (u.notDup ?? []).filter((k) => k !== p.key) })));
    },
    dupUndo: () => uiRef.current.merged?.undo(),
  };

  // The tabs for counts and the window: the page draws the open tab, and the other tabs' counts from what they read.
  const loaded: Partial<Record<TabKey, TabLoad>> = {};
  for (const t of TABS) loaded[t] = tabs[t] ?? NOT_LOADED;
  const values: Record<string, any> = {
    ...bag,
    ...indexValues({
      viewer, office: bag, tab, tabs: loaded, jobIds, ui, actions, online, now, fetchedAt, windowDays: window0, dups: pairs, dupState: owner ? customers.state : "ready",
      openSetting: () => navigate("/settings"),
    }),
    kitAnch: String(bag.shAnchStyle ?? ""),
  };

  // ---- by DOM, after each draw: the parts with no live meaning, found by place
  useLayoutEffect(() => {
    const r = root.current;
    if (!r) return;
    for (const sel of indexUndrawn(viewer, tab)) r.querySelectorAll<HTMLElement>(sel).forEach((b) => (b.style.display = "none"));
  });

  const showKit = !!bag.shp?.K6;
  // The compare sheet (P-126) is the shared Sheets block, drawn only while it is the open popup and the pair it shows is still there.
  const showMerge = !!bag.shp?.P126 && !!values.kitG;
  const mergeGone = !!bag.shp?.P126 && !values.kitG;
  useEffect(() => {
    if (mergeGone) m.close(true);
  }, [mergeGone, m]);
  // The warning of a delete sits in the reason dialog, above its buttons (the generated block has no place for it).
  const askWarnings = ui.reason?.warnings ?? null;
  const [warnSpot, setWarnSpot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!askWarnings || !showKit) return setWarnSpot(null);
    const acts = document.querySelector(".sh-acts");
    if (!acts) return setWarnSpot(null);
    const host = document.createElement("div");
    acts.before(host);
    setWarnSpot(host);
    return () => host.remove();
  }, [askWarnings, showKit]);
  return (
    <>
      {/* data-sh-words: the page reads in the person's language through the word files (app/shell/words.ts). */}
      <div data-sh-words="" style={{ display: "contents" }} ref={root}>
        {Page(values)}
        {viewer.role === "owner_admin" ? <IncludeSample /> : null}
      </div>
      {/* The popups are drawn outside <main>, as the sample frame draws them (its `after`). The kit's block carries the reason dialog (K6). */}
      {mounted ? createPortal(<div data-sh-words="" style={{ display: "contents" }}>{PageAfter(values)}{showKit ? Kit(values) : null}{showMerge ? Sheets(values) : null}</div>, document.body) : null}
      {warnSpot && askWarnings ? createPortal(<AcknowledgeWarnings warnings={askWarnings.filter((w) => !ui.reason?.acked?.includes(w.fingerprint))} busy={!!ui.reason?.busy} onAcknowledge={acknowledgeDelete} />, warnSpot) : null}
    </>
  );
}
