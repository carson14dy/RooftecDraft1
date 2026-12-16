import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router";

import { acknowledgeRequired, type WarningView } from "../../../lib/acknowledge";
import { ApiError, newKey } from "../../../lib/api";
import { AcknowledgeWarnings } from "../../../kit/AcknowledgeWarnings";
import { useViewer } from "../../../lib/viewer";
import { useOnline } from "../../../shell/hooks";
import { useOffice } from "../../../shell/office-context";
import { PageAfter as DrawerAfter, Page as DrawerPage } from "../../../ui/generated/_pages/CustomerDrawer";
import { PageAfter as ListAfter, Page as ListPage } from "../../../ui/generated/_pages/TeamHub-Customers";
import { clearStop, loadDetail, loadList, mergeInto, recordStop, undoMerge, type DetailLoad, type ListLoad } from "./client";
import type { Channel } from "./panel";
import { customersUndrawn, customersValues, madeByCode, selectedOf, type Board, type CustomersActions, type CustomersUi } from "./values";

// Customers and the customer panel (A45): the fifth live office page, on A21's pattern. It sits inside the office layout, reads the frame bag and
// the one popup manager through useOffice(), reads and writes through app/pages/team/customers/client.ts, and reads again after each write. The
// values the generated boards read come from values.ts (the list and the drawer) and panel.ts (the panel).
//
// /team/customers draws the Customers board with the panel of the open row (the first, until one is picked); /team/customers?customer=<id> draws
// the panel board over it. Parts with no live meaning are hidden by their place in the markup (customersUndrawn), never by label: in Español the
// word walk rewrites every label. A read that fails is never drawn as empty: the page says so in a toast with Retry.
//
// Deviations from the design, recorded (docs/changes/2026-12-10-A45-screen.md):
//  - the design's list loading and failed lines say "conversations", so pgPn.loading and pgPn.unavailable stay false: nothing is drawn while a
//    read is out, and a failed list read is said in the list's own none slot ("Customers can't be shown right now." with Try again, which stays),
//    in the switcher as one row, and in the merge picker, as well as in a toast whose Retry reads the page again;
//  - the merge picker's button reads "Attach" in the design: pressing it after a pick merges at once (the shell has no confirm dialog for it); the
//    toast names both customers and offers Undo. The picked customer is merged into the one open.

const FAILED = "Could not save. Check the connection and try again.";
const OFFLINE = "Changing a customer needs a connection. Nothing was saved.";
const LIST_DOWN = "The customers cannot be shown right now. That is not the same as none.";
const ONE_DOWN = "This customer cannot be shown right now. That is not the same as none.";
const MISSING = "That customer is not on your list.";
const PICK_FIRST = "Pick a customer first.";
const RETRY_MS = 15_000;

const EMPTY_LIST: ListLoad = { state: "loading", customers: [] };
const EMPTY_DETAIL: DetailLoad & { forId: string | null } = { state: "loading", detail: null, forId: null };

export function CustomersPage() {
  const { bag, m } = useOffice();
  const viewer = useViewer();
  const online = useOnline();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const customerParam = search.get("customer");
  const board: Board = customerParam ? "drawer" : "list";

  const [list, setList] = useState<ListLoad>(EMPTY_LIST);
  const [detail, setDetail] = useState(EMPTY_DETAIL);
  const [tries, setTries] = useState(0);
  // The warnings a merge was answered with (409 acknowledge_required) and the fingerprints pressed so far: drawn only while there are warnings.
  const [mergeAck, setMergeAck] = useState<{ pickedId: string; warnings: WarningView[]; pressed: string[] } | null>(null);
  const [ui, setUi] = useState<CustomersUi>({});
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const root = useRef<HTMLDivElement | null>(null);
  const popRoot = useRef<HTMLDivElement | null>(null);

  const listRef = useRef(list);
  listRef.current = list;
  const detailRef = useRef(detail);
  detailRef.current = detail;
  const boardRef = useRef(board);
  boardRef.current = board;
  const toast = (t: string, undo?: () => void) => m.toast.show(t, undo ?? null);
  // The Undo of a merge just made: a read that fails right after it must not take Undo away (the failure toast carries it too).
  const lastUndo = useRef<{ fn: () => void; at: number } | null>(null);
  /** A failed read: said once, with Retry (the toast's link reads the page again). */
  const down = (text: string) => {
    const u = lastUndo.current && Date.now() - lastUndo.current.at < RETRY_MS ? lastUndo.current.fn : null;
    m.toast.show(text, u, false, { href: window.location.pathname + window.location.search, label: "Retry" }, RETRY_MS);
  };

  // The customer the panel opens: the one the address names, else the list's first row.
  const target = customerParam ?? (list.state === "ready" ? (selectedOf(list.customers, null)?.id ?? null) : null);
  const targetRef = useRef(target);
  targetRef.current = target;

  // ---- reads: every read takes a number and only the newest answer is drawn. After a write the last good data stays if the read fails.
  const listSeq = useRef(0);
  const readList = useCallback(async (afterWrite: boolean) => {
    const mine = ++listSeq.current;
    const d = await loadList();
    if (mine !== listSeq.current) return;
    if (d.state === "unavailable") {
      down(LIST_DOWN);
      if (afterWrite && listRef.current.state === "ready") return;
    }
    setList(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const detailSeq = useRef(0);
  const readDetail = useCallback(async (id: string, afterWrite: boolean) => {
    const mine = ++detailSeq.current;
    const d = await loadDetail(id);
    if (mine !== detailSeq.current) return;
    if (d.state === "missing") {
      toast(MISSING);
      if (boardRef.current === "drawer") navigate("/team/customers", { replace: true });
      setDetail({ state: "ready", detail: null, forId: id });
      return;
    }
    if (d.state === "unavailable") {
      down(ONE_DOWN);
      if (afterWrite && detailRef.current.state === "ready" && detailRef.current.forId === id) return;
    }
    setDetail({ ...d, forId: id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const refreshAll = async () => {
    const id = targetRef.current;
    await Promise.all([readList(true), id ? readDetail(id, true) : Promise.resolve()]);
  };

  useEffect(() => {
    void readList(false);
  }, [tries, readList]);
  useEffect(() => {
    // Another customer's data is never drawn under this one's name: a new target starts from loading.
    if (!target) {
      if (list.state === "ready") setDetail({ state: "ready", detail: null, forId: null });
      return;
    }
    setDetail((d) => (d.forId === target ? d : { state: "loading", detail: null, forId: target }));
    void readDetail(target, false);
  }, [target, tries, readDetail]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- writes: one at a time; a stale revision (409) or any refusal is said, then the page reads again
  const busy = useRef(false);
  const run = async (what: () => Promise<void>) => {
    if (busy.current) return;
    if (!online) return toast(OFFLINE);
    busy.current = true;
    try {
      await what();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : FAILED);
    } finally {
      busy.current = false;
    }
    await refreshAll();
  };

  // One key stands for one merge attempt: a retry of the same pick sends the same key; any change to what would be merged starts a new one.
  const mergeKey = useRef<{ pair: string; key: string } | null>(null);

  const actions: CustomersActions = {
    retry: () => setTries((n) => n + 1),
    pick: (id) => {
      m.close(true);
      navigate(`/team/customers?customer=${encodeURIComponent(id)}`);
    },
    search: (q) => setUi((u) => ({ ...u, q })),
    swOpen: (e) => m.toggle("PG-SWITCH", e as { currentTarget: EventTarget | null }),
    swSearch: (q) => setUi((u) => ({ ...u, swQ: q })),
    close: (e) => {
      (e as { preventDefault?: () => void } | undefined)?.preventDefault?.();
      navigate("/team/customers");
    },
    toggleDetails: () => setUi((u) => ({ ...u, details: u.details === false })),
    stop: (channels: Channel[]) =>
      void run(async () => {
        const d = detailRef.current.detail;
        if (!d || !channels.length) return;
        await recordStop(d.id, d.revision, channels);
        toast("Do not contact is on for " + d.name + ".");
      }),
    clear: (channels: Channel[]) =>
      void run(async () => {
        const d = detailRef.current.detail;
        if (!d || !channels.length) return;
        await clearStop(d.id, d.revision, channels);
        toast("Do not contact is off for " + d.name + ".");
      }),
    mergeOpen: (e) => {
      mergeKey.current = null;
      setMergeAck(null);
      setUi((u) => ({ ...u, pickId: null, mergeErr: "" }));
      m.open("CP-PICK", (e as { currentTarget?: Element | null } | undefined)?.currentTarget ?? null);
    },
    mergePick: (id) => setUi((u) => ({ ...u, pickId: id, mergeErr: "" })),
    mergeNeedsPick: () => setUi((u) => ({ ...u, mergeErr: PICK_FIRST })),
    merge: (pickedId) => doMerge(pickedId, []),
  };

  function doMerge(pickedId: string, pressed: string[]): void {
      void run(async () => {
        const d = detailRef.current.detail;
        const row = listRef.current.customers.find((c) => c.id === pickedId);
        if (!d || !row) return setUi((u) => ({ ...u, mergeErr: FAILED }));
        const pair = `${pickedId}>${d.id}@${row.revision}`;
        if (mergeKey.current?.pair !== pair) mergeKey.current = { pair, key: newKey() };
        try {
          const r = await mergeInto(pickedId, d.id, row.revision, mergeKey.current.key, pressed);
          mergeKey.current = null;
          setMergeAck(null);
          m.close(true);
          setUi((u) => ({ ...u, pickId: null, mergeErr: "" }));
          const undo = () => {
            lastUndo.current = null;
            void (async () => {
              try {
                await undoMerge(pickedId, r.revision);
              } catch (e) {
                toast(e instanceof ApiError ? e.message : FAILED);
              }
              await refreshAll();
            })();
          };
          lastUndo.current = { fn: undo, at: Date.now() };
          toast(row.name + " merged into " + d.name + ".", undo);
        } catch (e) {
          const warned = acknowledgeRequired(e);
          if (warned) return setMergeAck({ pickedId, warnings: warned, pressed });
          setMergeAck(null);
          // Said in the dialog, which stays open; the page reads again so a stale revision is not sent twice.
          setUi((u) => ({ ...u, mergeErr: e instanceof ApiError ? e.message : FAILED }));
        }
      });
  }

  // Esc closes the drawer, unless a popup is open (that Esc closes the popup): read before the popup manager's own key handler runs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && boardRef.current === "drawer" && !m.state.open) navigate("/team/customers");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [m, navigate]);

  // ---- the board's values
  const open = bag.shp?.CPPICK ? "CP-PICK" : bag.shp?.PGSWITCH ? "PG-SWITCH" : null;
  const panelState = list.state !== "ready" && board === "list" ? list.state : detail.state === "missing" ? "ready" : detail.state;
  const values: Record<string, any> = (() => {
    const v: Record<string, any> = {
      ...customersValues({
        viewer, board, list, selectedId: target, panel: { state: panelState, detail: detail.forId === target ? detail.detail : null },
        ui: { ...ui, pop: open }, actions, office: bag, timeZone: viewer.timeZone,
      }),
    };
    return { ...bag, ...v, kitAnch: String(bag.shAnchStyle ?? ""), shPageOk: true, shPageDenied: false };
  })();

  // ---- by DOM, after each draw (a layout effect: the marks are on before the words walk that follows the draw)
  useLayoutEffect(() => {
    const r = root.current;
    if (!r) return;
    // Parts with no live meaning are found by place (customersUndrawn), never by label: in Español the words walk rewrites the labels.
    for (const sel of customersUndrawn(viewer)) r.querySelectorAll<HTMLElement>(sel).forEach((b) => (b.style.display = "none"));
    // What came from the records (a name, an address, a phone number, an email) is theirs: the words walk (app/shell/words.ts) leaves it as it is.
    // A node that holds a word this code made ("not on file", "no address yet", "no job yet", the failed-list line) is not marked, so it reads in
    // the person's language; a record's own text never matches those (madeByCode).
    const mark = (scope: ParentNode | null) =>
      scope?.querySelectorAll<HTMLElement>(".th-nm, .th-prev, .th-tth, .cp-det .th-dl dd, .cd-job b, .cd-swl b, .cd-swl b + span, .cp-pkl b, .cp-pkl b + span, .th-lks b").forEach((b) => {
        if (madeByCode(b.textContent)) b.removeAttribute("data-sh-nw");
        else b.setAttribute("data-sh-nw", "");
      });
    mark(r);
    mark(popRoot.current);
  });

  const Page = board === "drawer" ? DrawerPage : ListPage;
  const After = board === "drawer" ? DrawerAfter : ListAfter;
  return (
    <>
      {/* data-sh-words: the page reads in the person's language through the word files (app/shell/words.ts). */}
      <div data-sh-words="" style={{ display: "contents" }} ref={root}>
        {Page(values)}
      </div>
      {/* The popups are drawn outside <main>, as the sample frame draws them (its `after`). */}
      {mounted ? createPortal(<div data-sh-words="" style={{ display: "contents" }} ref={popRoot}>{After(values)}</div>, document.body) : null}
      {mounted && mergeAck
        ? createPortal(
            <div style={{ position: "fixed", left: "50%", bottom: 24, transform: "translateX(-50%)", zIndex: 10000, maxWidth: 520, width: "calc(100% - 32px)", background: "#fff", padding: 16, borderRadius: 8, boxShadow: "0 4px 24px rgba(0,0,0,.25)" }}>
              <AcknowledgeWarnings
                warnings={mergeAck.warnings}
                onAcknowledge={(fp) => doMerge(mergeAck.pickedId, [...new Set([...mergeAck.pressed, fp])])}
              />
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
