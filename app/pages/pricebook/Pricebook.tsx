// The Pricebook page (A43b): the generated screen's Page and PageAfter (app/ui/generated/_pages/Pricebook.tsx) drawn from the page bag (./bag.ts) on the book and the rate
// lines (./data.ts), as A29's Lead page is. The shell's own values come from the office layout's bag. What the person does here calls the real routes (./writes.ts); every
// write is gated by the server's `may` for that line, and by nothing the page works out from the role. The Owner viewing as someone else changes nothing.
// Fragments (#tab=…, #rates, #suppliers, #sku=…) are read after mount, so the server's first render and the browser's first render are the same (hydration).
// The price import sheet is ./import.ts (the file is read here and posted by its two writes). The Recipe list, the standing price and the Suppliers rows are ./tabs.ts. The Suppliers tab is live: Add and Edit are the P-75 kit sheet, mounted as Project Materials mounts it (below),
// over POST and PATCH /api/suppliers. The hidden-conditions tab is the PRC-10 chips and the tarp, live. Held (open item "A43b engine gap"): Retire, adding a product for the
// General contractor. Their controls say "not built yet" and change nothing.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import { AcknowledgeWarnings } from "../../kit/AcknowledgeWarnings";
import type { WarningView } from "../../lib/acknowledge";
import { newKey } from "../../lib/api";
import { offerLeavePreview } from "../../lib/view-as-retry";
import type { MemberRole } from "../../lib/viewer";
import { syncModal, trapTab } from "../../kit/Sheet";
import { useOnline } from "../../shell/hooks";
import { Page, PageAfter } from "../../ui/generated/_pages/Pricebook";
import type { Bag } from "../../ui/runtime";
import { type Actions, type HeldWhy, NO_SHEET, usd, NO_UI, parseHash, pricebookBag, rowsOf, type Pop, type SheetState, type UiState } from "./bag";
import { usePricebookData } from "./data";
import { confirmEnd, confirmImport, NO_IMPORT, previewImport, type ImportState } from "./import";
import { TARP_LABEL, tarpOf } from "./tabs";
import { addProduct, addSupplier, dollarsOf, editProduct, editSupplier, enterPrice, flagProduct, isStale, pitchOf, refusalText, restoreProduct, restoreRate, retireProduct, setRate, setStanding, type Done, type Gate } from "./writes";
import { t, tp } from "./words";
import { StatusLine } from "../../ui/StatusLine";

// The kit sheet P-75 (Add a supplier) is the shell's generated block (app/ui/generated/_shell/Sheets.tsx), which also holds the design's sample text for other sheets, so it loads on
// demand, when the sheet opens, and not with the route (client-bundle.test.ts reads static imports only). Mounted as Project Materials mounts it (materials/Materials.tsx).
const KitSheets = lazy(() =>
  import("../../ui/generated/_shell/Sheets").then((m) => ({
    default: function KitSheets({ v }: { v: Bag }) {
      useEffect(() => {
        syncModal(false);
        document.getElementById("kit-sheet-s-h")?.focus();
      }, []);
      return <>{m.Sheets(v)}</>;
    },
  })),
);

const FOCUS: Record<string, string> = { PGSUP: "kit-sheet-s-h", PGHIST: "pg-hist-h", PGPRICE: "pg-f-price", PGPROD: "pg-f-name", PGRATE: "pg-f-value", PGIMP: "pg-imp-h", PGTARP: "pg-f-amount" };

/** A modal box drawn by this page: focus on its heading, Tab kept inside, Escape closes. */
function Box({ id, title, close, closeAria, children }: { id: string; title: string; close: () => void; closeAria: string; children: ReactNode }) {
  useEffect(() => {
    syncModal(false);
    document.getElementById(`${id}-h`)?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      setTimeout(() => syncModal(false), 0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="sh-modal" style={{ zIndex: 110 }}>
      <div className="sh-scrim" aria-hidden="true" onClick={close} />
      <div id={id} className="sh-dlg kit-dlg" role="dialog" aria-modal="true" aria-labelledby={`${id}-h`} style={{ width: "440px" }}>
        <div className="sh-dlgh">
          <h2 id={`${id}-h`} tabIndex={-1}>{title}</h2>
          <button type="button" className="sv-btn sh-x sv-f" aria-label={closeAria} onClick={close}>
            <svg width="14" height="14" aria-hidden="true"><use href="#kitg-x" /></svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

type Ask = { kind: "stale" | "unavailable"; id: string } | { kind: "restore"; id: string } | null;

export function Pricebook({ office, role, timeZone, viewing }: { office: Bag; role: MemberRole; timeZone?: string; viewing?: boolean }) {
  const navigate = useNavigate();
  const { data, fresh, reload } = usePricebookData();
  const online = useOnline();
  const [ui, setUi] = useState<UiState>(NO_UI);
  const [sheet, setSheet] = useState<SheetState>(NO_SHEET);
  const [status, say] = useState("");
  const [ask, setAsk] = useState<Ask>(null);
  // Gates 2 (docs/spec/acknowledge.md): a second active product on a recipe line warns; Acknowledge sends the same save again.
  const [replace, setReplace] = useState<WarningView[] | null>(null);
  const replaceAck = useRef<string[]>([]);
  const [askText, setAskText] = useState("");
  const [askErr, setAskErr] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const [sku, setSku] = useState("");
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  const seeing = viewing === true;
  const busy = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const key = useRef(newKey());
  // The request the key belongs to: a retry of the same request after a lost reply keeps its key, so the server records it once.
  const keySig = useRef("");
  // The price import's file and its state. A reply that comes back after the sheet closed is dropped (impSeq).
  const [imp, setImp] = useState<ImportState>(NO_IMPORT);
  const impFile = useRef<{ name: string; bytes: ArrayBuffer } | null>(null);
  const impSeq = useRef(0);

  // The fragment, after mount and on every change: #tab=rates, #rates, #suppliers, #sku=<sku>.
  useEffect(() => {
    const read = () => {
      const h = parseHash(window.location.hash);
      if (h.tab) setUi((u) => ({ ...u, tab: h.tab }));
      if (h.sku) setSku(h.sku);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const book = typeof data.book === "string" ? null : data.book;
  const gate: Gate = useMemo(() => ({ book: book?.may, viewing: seeing }), [book, seeing]);
  const gateRef = useRef(gate);
  gateRef.current = gate;

  const closeSheet = useCallback(() => {
    // An Acknowledge press belongs to the save it was given for: closing the sheet drops it, so a later Save never sends an old press.
    replaceAck.current = [];
    setReplace(null);
    setSheet(NO_SHEET);
    impSeq.current += 1;
    impFile.current = null;
    setImp(NO_IMPORT);
    const el = opener.current;
    opener.current = null;
    if (el && document.contains(el)) setTimeout(() => el.focus(), 0);
  }, []);
  const open = useCallback((pop: Pop, sel: string, F: Record<string, string>, e?: unknown) => {
    if (!opener.current) opener.current = e && typeof e === "object" && "currentTarget" in e && (e as { currentTarget: unknown }).currentTarget instanceof HTMLElement ? (e as { currentTarget: HTMLElement }).currentTarget : document.activeElement instanceof HTMLElement ? document.activeElement : null;
    key.current = newKey();
    keySig.current = "";
    replaceAck.current = [];
    setReplace(null);
    setSheet({ ...NO_SHEET, pop, sel, F });
  }, []);
  // No reason: the engine has no route for it. A reason: the control is off for this person (viewing as someone else, or the server's `may`).
  const held = useCallback(
    (why?: HeldWhy) => {
      // Gates 3: while previewing, the same message comes with the one button that leaves the preview (nothing was sent, so there is nothing to repeat).
      if (why === "viewing") offerLeavePreview({ message: t("Nothing changes while you view as someone else."), repeat: null });
      say(why === "viewing" ? t("Nothing changes while you view as someone else.") : why === "role" ? t("Your role does not change this.") : t("This sheet is not built yet. Nothing was changed."));
    },
    [],
  );
  const rowOf = useCallback((id: string) => (typeof dataRef.current.book === "string" ? null : rowsOf(dataRef.current.book, timeZone).find((r) => r.id === id) ?? null), [timeZone]);

  // #sku=<sku>: that product's history opens once, when the book is read (a role that sees prices).
  useEffect(() => {
    if (!sku || !book?.showsCosts) return;
    const r = rowsOf(book, timeZone).find((x) => x.sku === sku || x.id === sku);
    setSku("");
    if (r && r.p) open("PGHIST", r.id, {});
  }, [sku, book, timeZone, open]);

  const after = useCallback(
    async (done: string, closeAll = true) => {
      say(done);
      if (closeAll) closeSheet();
      await fresh();
    },
    [closeSheet, fresh],
  );

  const act: Actions = useMemo(
    () => ({
      go: (href) => navigate(href),
      openImport: (e) => open("PGIMP", "", {}, e),
      impPick: () => {
        const el = document.createElement("input");
        el.type = "file";
        el.accept = ".csv,text/csv,text/plain";
        el.style.display = "none";
        document.body.appendChild(el);
        const drop = () => el.remove();
        el.addEventListener("cancel", drop);
        el.addEventListener("change", () => {
          const f = el.files?.[0];
          drop();
          if (!f) return;
          void f.arrayBuffer().then((bytes) => {
            impSeq.current += 1;
            impFile.current = { name: f.name, bytes };
            setImp({ ...NO_IMPORT, fileName: f.name });
          });
        });
        el.click();
      },
      impRead: () => void previewRef.current(""),
      impGo: () => void confirmRef.current(),
      retry: reload,
      setFilter: (f) => setUi((u) => ({ ...u, filter: f })),
      toggleRateHist: (id) => setUi((u) => ({ ...u, rateHist: { ...u.rateHist, [id]: !u.rateHist[id] } })),
      openHist: (id, e) => open("PGHIST", id, {}, e),
      openPrice: (id, e) => open("PGPRICE", id, { price: "", source: "", at: "" }, e),
      openAdd: (e) => {
        const b = dataRef.current.book;
        const empty = typeof b === "string" ? [] : b.lines.filter((l) => !l.products.some((p) => p.active));
        open("PGPROD", "", { line: empty.length === 1 ? empty[0]!.key : "", unit: empty.length === 1 ? empty[0]!.packageUnit : "", name: "", sku: "", cov: "", covFrom: "", active: "true" }, e);
      },
      openSupAdd: (e) => open("PGSUP", "", { sname: "", kind: "menards", phone: "", note: "" }, e),
      openSupEdit: (id, e) => {
        const s = typeof dataRef.current.suppliers === "object" ? dataRef.current.suppliers.suppliers.find((x) => x.id === id) : undefined;
        if (s) open("PGSUP", id, { sname: s.name, kind: s.kind, phone: s.phone ?? "", note: s.note ?? "" }, e);
      },
      openTarp: (e) => {
        const now = tarpOf(dataRef.current.standing);
        open("PGTARP", "", { amount: now?.state === "set" && now.price !== null ? now.price : "", covers: now?.note ?? "" }, e);
      },
      openEdit: (id, e) => {
        const r = rowOf(id);
        if (!r?.p) return;
        open("PGPROD", id, { name: r.p.name, sku: r.p.sku ?? "", unit: r.p.packageUnit, cov: r.p.coverage ?? "", covFrom: r.p.coverageSource ?? "", active: r.p.active ? "true" : "false" }, e);
      },
      openRate: (id, e) => {
        const l = typeof dataRef.current.rates === "string" ? null : dataRef.current.rates.lines.find((x) => x.id === id);
        const now = l && l.source === "custom" && l.value !== undefined && l.value !== null ? (typeof l.value === "object" ? String((l.value as { rise?: string }).rise ?? "") : String(l.value)) : "";
        open("PGRATE", id, { value: now, reason: "" }, e);
      },
      close: closeSheet,
      setField: (k, v) => setSheet((s) => ({ ...s, F: { ...s.F, [k]: v }, E: { ...s.E, [k]: "" }, msg: "" })),
      setFields: (patch) => setSheet((s) => ({ ...s, F: { ...s.F, ...patch }, E: Object.fromEntries(Object.entries(s.E).map(([k, v]) => [k, k in patch ? "" : v])), msg: "" })),
      save: () => void saveRef.current(),
      restoreRate: (id) => {
        const l = typeof dataRef.current.rates === "string" ? null : dataRef.current.rates.lines.find((x) => x.id === id);
        if (!l || busy.current || !navigator.onLine) return;
        busy.current = true;
        void Promise.resolve(restoreRate(fetch, { may: l.may, viewing: seeing }, { id, key: newKey() }))
          .then(async (r: Done) => {
            if (r.ok) await after(tp("{1} is back to its default.", l.name), false);
            else say(refusalText(r));
          })
          .finally(() => {
            busy.current = false;
          });
      },
      restoreProduct: (id) => setAsk({ kind: "restore", id }),
      retire: (id) => {
        const r = rowOf(id);
        if (!r?.p || busy.current) return;
        if (!navigator.onLine) return say(tp("{1} needs a connection. Nothing was saved.", t("Retiring a product")));
        busy.current = true;
        void Promise.resolve(retireProduct(fetch, gateRef.current, { id: r.p.id, revision: r.p.revision }))
          .then(async (d: Done) => {
            if (d.ok) await after(tp("{1} retired. Earlier prices stay in the history.", r.p!.name));
            else if (isStale(d)) {
              // The list is read again, so the next press carries the product's new revision.
              await fresh();
              say(t("This changed since you opened it. The list is up to date now; try again."));
            } else say(refusalText(d));
          })
          .finally(() => {
            busy.current = false;
          });
      },
      flag: (kind) => {
        setAskText("");
        setAskErr("");
        setAsk({ kind, id: sheetRef.current.sel });
      },
      staleReload: () => {
        const s = sheetRef.current;
        setSheet((x) => ({ ...x, busy: true }));
        void fresh().then((d) => {
          const r = typeof d.book === "string" ? null : rowsOf(d.book, timeZone).find((y) => y.id === s.sel);
          const sup = s.pop === "PGSUP" && typeof d.suppliers === "object" ? d.suppliers.suppliers.find((y) => y.id === s.sel) : undefined;
          if (sup) return setSheet((x) => ({ ...x, busy: false, stale: false, staleOk: true, E: {}, msg: "", F: { ...x.F, sname: sup.name, kind: sup.kind, phone: sup.phone ?? "", note: sup.note ?? "" } }));
          setSheet((x) => ({ ...x, busy: false, stale: false, staleOk: true, E: {}, msg: "", F: r?.p ? { ...x.F, name: r.p.name, sku: r.p.sku ?? "", active: r.p.active ? "true" : "false" } : x.F }));
        });
      },
      staleKeep: () => {
        setSheet((x) => ({ ...x, busy: true }));
        void fresh().then(() => setSheet((x) => ({ ...x, busy: false, stale: false, staleOk: true })));
      },
      held,
    }),
    [navigate, reload, open, closeSheet, held, rowOf, after, fresh, seeing, timeZone],
  );

  // "Read the file": the preview, which saves nothing. `message` is kept when the file is read again after a refusal.
  const previewRef = useRef<(message: string) => Promise<void>>(async () => {});
  previewRef.current = async (message) => {
    const file = impFile.current;
    if (!file || busy.current || !navigator.onLine) return;
    const seq = ++impSeq.current;
    busy.current = true;
    setImp((x) => ({ ...x, busy: true, message: "" }));
    let r: Done<import("./import").ImportPreview>;
    try {
      r = await previewImport(fetch, gateRef.current, { fileName: file.name, bytes: file.bytes });
    } finally {
      busy.current = false;
    }
    if (seq !== impSeq.current) return;
    if (r.ok) setImp((x) => ({ ...x, busy: false, preview: r.body, message }));
    else setImp((x) => ({ ...x, busy: false, preview: null, message: refusalText(r) }));
  };
  // Confirm: one press is one import (busy.current holds the second press; the server keeps one import per file, so a second request says "already imported").
  const confirmRef = useRef<() => Promise<void>>(async () => {});
  confirmRef.current = async () => {
    const file = impFile.current;
    const p = imp.preview;
    if (!file || !p || busy.current || imp.busy || !navigator.onLine) return;
    const seq = impSeq.current;
    busy.current = true;
    setImp((x) => ({ ...x, busy: true, message: "" }));
    let r: Done<{ changed: boolean; import?: unknown; saved: unknown[] }>;
    try {
      r = await confirmImport(fetch, gateRef.current, { fileName: file.name, fingerprint: p.fingerprint, bytes: file.bytes });
    } finally {
      busy.current = false;
    }
    // The sheet may have closed while the file was posted (impSeq moved on): an import that committed still refreshes the page and says so; nothing else of the sheet is touched.
    const end = confirmEnd(r, file.name, seq === impSeq.current);
    if (end.kind === "saved") await after(end.say, end.closeSheet);
    else if (end.kind === "nothing") {
      setImp((x) => ({ ...x, busy: false, message: end.message }));
      await fresh();
    } else if (end.kind === "reread") {
      // The file is not the one that was previewed: say so, and read it again so the lists and the fingerprint are the file's own.
      setImp((x) => ({ ...x, busy: false, preview: null }));
      await previewRef.current(end.message);
    } else if (end.kind === "refused") setImp((x) => ({ ...x, busy: false, message: end.message }));
  };

  const saveRef = useRef<() => Promise<void>>(async () => {});
  saveRef.current = async () => {
    const s = sheetRef.current;
    if (!s.pop || s.busy || busy.current) return;
    // One press is one event (the busy guard holds a second press). A press that repeats the same request after a lost reply keeps its key, so the server
    // records it once; a changed request, or one the server answered (saved or refused with a 4xx), gets a new key.
    const sig = JSON.stringify([s.pop, s.sel, s.F]);
    if (sig !== keySig.current) {
      key.current = newKey();
      keySig.current = sig;
    }
    const d = dataRef.current;
    const b = typeof d.book === "string" ? null : d.book;
    const F = s.F;
    const fail = (E: Record<string, string>, msg = "") => {
      setSheet((x) => ({ ...x, busy: false, E, msg }));
      const k = Object.keys(E).find((n) => E[n]);
      if (k) setTimeout(() => document.getElementById(`pg-f-${k}`)?.focus(), 0);
    };
    if (!navigator.onLine) return;
    let call: Promise<Done> | Done | null = null;
    let done = "";
    if (s.pop === "PGPRICE") {
      const r = rowOf(s.sel);
      const price = dollarsOf(F.price ?? "");
      const at = (F.at ?? "").trim();
      const when = at ? new Date(at) : null;
      const E = {
        price: price === null ? (r?.per === "each" ? t("Enter the price each in dollars and cents.") : tp("Enter the price per {1} in dollars and cents.", r?.per ?? t("package"))) : "",
        source: F.source ? "" : t("Choose where the price comes from."),
      };
      if (E.price || E.source) return fail(E);
      if (when && Number.isNaN(when.getTime())) return fail({}, t("Observed at is a date and time, like 2026-12-10 9:30 am."));
      done = tp("The price of {1} is saved as {2}.", r?.line ?? "", price ?? "");
      call = enterPrice(fetch, gateRef.current, { id: s.sel, price: price!, source: F.source!, ...(when ? { observedAt: when.toISOString() } : {}), key: key.current });
    } else if (s.pop === "PGPROD") {
      const editing = !!s.sel;
      const r = editing ? rowOf(s.sel) : null;
      const line = b?.lines.find((l) => l.key === (editing ? r?.lineKey : F.line));
      const name = (F.name ?? "").trim();
      const cov = (F.cov ?? "").trim();
      const fixed = !!r?.hasLast;
      const E = {
        line: editing || line ? "" : t("Choose the recipe line."),
        name: name ? "" : t("Enter the product’s name."),
        unit: editing || !line ? "" : (F.unit ?? "").trim() === line.packageUnit ? "" : tp("{1} is sold by the {2}.", line.label, line.packageUnit),
      };
      if (E.line || E.name || E.unit) return fail(E);
      if (!fixed && cov && (line?.key === "shingles" || !/^\d{1,8}(\.\d{1,4})?$/.test(cov) || !/[1-9]/.test(cov))) {
        return fail({ unit: "" }, line?.key === "shingles" ? t("Shingle coverage comes from the constants page (MAT-2), not the product.") : t("Coverage is a number of square feet, feet or pieces per package, more than 0."));
      }
      if (!fixed && cov && !(F.covFrom ?? "").trim()) return fail({}, t("Say where the coverage comes from."));
      if (editing) {
        if (!r?.p) return;
        done = tp("Product saved: {1}", name);
        call = editProduct(fetch, gateRef.current, { id: r.p.id, revision: r.p.revision, name, sku: F.sku ?? "", active: F.active !== "false", acknowledge: replaceAck.current, ...(fixed || line?.key === "shingles" ? {} : { coverage: cov, coverageSource: F.covFrom ?? "" }) });
      } else {
        done = tp("Product added: {1}", name);
        call = addProduct(fetch, gateRef.current, { recipeLine: line!.key, packageUnit: line!.packageUnit, name, sku: F.sku ?? "", coverage: cov, coverageSource: F.covFrom ?? "", key: key.current, acknowledge: replaceAck.current });
      }
    } else if (s.pop === "PGSUP") {
      // Project Materials' rule (materials/save.ts addSupplier): a name is required, and a name another supplier already has (case aside) is refused. An edit leaves its own name alone.
      const name = (F.sname ?? "").trim();
      if (!name) return fail({ sname: "Enter the supplier’s name." });
      const all = typeof d.suppliers === "object" ? d.suppliers.suppliers : [];
      if (all.some((x) => x.id !== s.sel && x.name.toLowerCase() === name.toLowerCase())) return fail({ sname: "A supplier with this name exists." });
      const kind = F.kind || "other";
      if (s.sel) {
        const cur = all.find((x) => x.id === s.sel);
        if (!cur) return fail({}, t("This changed since you opened it. Reload to see it, then try again."));
        done = `Supplier saved: ${name}`;
        call = editSupplier(fetch, gateRef.current, { id: cur.id, revision: cur.revision, name, kind, phone: F.phone ?? "", note: F.note ?? "" });
      } else {
        done = tp("Supplier added: {1}.", name);
        call = addSupplier(fetch, gateRef.current, { name, kind, phone: F.phone ?? "", note: F.note ?? "", key: key.current });
      }
    } else if (s.pop === "PGRATE") {
      const l = typeof d.rates === "string" ? null : d.rates.lines.find((x) => x.id === s.sel);
      if (!l) return;
      const isPitch = l.id === "LAB-2" || l.id === "LAB-4"; // a pitch is a plain decimal, never dollars: no "$", no comma
      const v = isPitch ? pitchOf(F.value ?? "") : dollarsOf(F.value ?? "");
      if (v === null) return fail({ value: isPitch ? t("Enter a pitch, like 7.00.") : t("Enter dollars per square, like 105.00.") });
      const inclusive = typeof l.value === "object" && l.value !== null && "inclusive" in l.value ? (l.value as { inclusive: boolean }).inclusive : typeof l.signedValue === "object" && l.signedValue !== null && "inclusive" in l.signedValue ? (l.signedValue as { inclusive: boolean }).inclusive : true;
      done = tp("The change to {1} is saved.", l.name);
      call = setRate(fetch, { may: l.may, viewing: seeing }, { id: l.id, value: l.id === "LAB-4" ? { rise: v, inclusive } : v, key: key.current });
    } else if (s.pop === "PGTARP") {
      const amount = dollarsOf(F.amount ?? "");
      const covers = (F.covers ?? "").trim();
      const E = { amount: amount === null ? t("Enter the amount in dollars, like 450.00.") : "", covers: covers ? "" : t("Say what the price covers.") };
      if (E.amount || E.covers) return fail(E);
      done = tp("Emergency tarp standing price: {1}", usd(amount ?? ""));
      call = setStanding(fetch, gateRef.current, { label: TARP_LABEL, price: amount!, note: covers });
    } else return;
    busy.current = true;
    setSheet((x) => ({ ...x, busy: true, msg: "", E: {} }));
    let r: Done;
    try {
      r = await call;
    } finally {
      busy.current = false;
    }
    // The server answered with a success or a refusal (4xx): the next press is a new request. A lost reply (status 0) or a gateway error (5xx, which may follow a commit)
    // keeps the key, so the same request pressed again is one event (the server replays it).
    if (r.ok || (r.status >= 400 && r.status < 500)) keySig.current = "";
    // Any failure other than "acknowledge first" drops the press: the next Save asks again instead of resending an old one.
    if (!r.ok && !(r.warnings && s.pop === "PGPROD")) replaceAck.current = [];
    if (!r.ok && r.warnings && s.pop === "PGPROD") {
      // The server asks to acknowledge first (nothing was changed): the warning shows with Acknowledge, and the same save goes again.
      setReplace(r.warnings);
      setSheet((x) => ({ ...x, busy: false }));
    } else if (r.ok) {
      replaceAck.current = [];
      setReplace(null);
      await after(done);
    } else if (isStale(r)) setSheet((x) => ({ ...x, busy: false, stale: true }));
    else if (s.pop === "PGRATE" && r.status === 400) setSheet((x) => ({ ...x, busy: false, E: { value: r.message } }));
    else setSheet((x) => ({ ...x, busy: false, msg: refusalText(r) }));
  };

  // A dialog sheet is modal: Tab stays inside, the page behind is inert, Escape closes it (not while this page's own box is on top).
  const pop = sheet.pop;
  // The supplier sheet's stale box (its own dialog over the kit sheet, whose built-in stale text is a design sample) has its own Escape.
  const supStale = pop === "PGSUP" && sheet.stale;
  useEffect(() => {
    if (!pop || ask || supStale) return undefined;
    syncModal(false);
    setTimeout(() => document.getElementById(FOCUS[pop] ?? "")?.focus(), 0);
    const keyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSheet();
      else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", keyDown);
    return () => {
      document.removeEventListener("keydown", keyDown);
      setTimeout(() => syncModal(false), 0);
    };
  }, [pop, ask, supStale, closeSheet]);

  const v = useMemo(
    () => pricebookBag({ role, timeZone, data, ui, sheet, imp, act, online, office, viewing: seeing }),
    [role, timeZone, data, ui, sheet, imp, act, online, office, seeing],
  );

  const closeAsk = () => {
    setAsk(null);
    setAskErr("");
  };
  const runAsk = async () => {
    if (!ask || askBusy || busy.current) return;
    const r0 = rowOf(ask.id);
    if (ask.kind !== "restore" && !askText.trim()) return setAskErr(t("Enter the reason."));
    setAskBusy(true);
    busy.current = true;
    let r: Done;
    try {
      r = await (ask.kind === "restore" ? restoreProduct(fetch, gateRef.current, { id: ask.id, key: newKey() }) : flagProduct(fetch, gateRef.current, { id: ask.id, kind: ask.kind, reason: askText, key: newKey() }));
    } finally {
      busy.current = false;
      setAskBusy(false);
    }
    if (r.ok) {
      closeAsk();
      await after(ask.kind === "restore" ? tp("{1}: the price now reads unknown. Earlier prices stay in the history.", r0?.line ?? "") : ask.kind === "stale" ? tp("{1} marked stale.", r0?.line ?? "") : tp("{1} marked unavailable.", r0?.line ?? ""), false);
    } else setAskErr(refusalText(r));
  };
  const line = ask ? rowOf(ask.id)?.line ?? "" : "";

  return (
    <div data-sh-words style={{ display: "contents" }}>
      <StatusLine text={status} />
      {Page(v)}
      {host ? createPortal(<>{PageAfter(v)}</>, host) : null}
      {host ? createPortal(<>
      {v.kitSheetS ? (
        <div data-sh-words style={{ display: "contents" }}>
          <Suspense fallback={null}>
            <KitSheets v={v} />
          </Suspense>
        </div>
      ) : null}
      {supStale ? (
        <Box id="pg-sup-stale" title={t("This changed since you opened it.")} close={() => setSheet((x) => ({ ...x, stale: false }))} closeAria="Close">
          <p className="kit-refuse" role="alert">{t("This changed since you opened it. Reload to see it, then try again.")}</p>
          <div className="sh-acts">
            <button type="button" id="pg-sup-stale-reload" className="sv-btn sv-pri sv-f" disabled={sheet.busy} onClick={v.pgStaleReload as () => void}>Reload latest</button>
            <button type="button" className="sv-btn sv-f" disabled={sheet.busy} onClick={v.pgStaleKeep as () => void}>Keep my text</button>
          </div>
        </Box>
      ) : null}
      {replace ? (
        <Box id="pg-ask-replace" title={t("Replace the active product?")} close={() => { replaceAck.current = []; setReplace(null); }} closeAria={t("Close replace the active product")}>
          <AcknowledgeWarnings
            warnings={replace.map((w) => (replaceAck.current.includes(w.fingerprint) && !w.acknowledged ? { ...w, acknowledged: { by: "", at: "", pending: true as const } } : w))}
            busy={sheet.busy}
            onAcknowledge={(fp) => {
              replaceAck.current = [...new Set([...replaceAck.current, fp])];
              if (replace.every((w) => w.acknowledged || replaceAck.current.includes(w.fingerprint))) {
                setReplace(null);
                void saveRef.current();
              } else setReplace([...replace]);
            }}
          />
        </Box>
      ) : null}
      {ask?.kind === "restore" ? (
        <Box id="pg-ask-restore" title={tp("Restore the default · {1}", line)} close={closeAsk} closeAria={t("Close restore the default")}>
          {askErr ? <p className="kit-refuse" role="alert">{askErr}</p> : null}
          <p className="kit-p">{t("A supplier price has no recorded default. The price will read “unknown”, never $0.00. Earlier prices stay in the history.")}</p>
          <div className="sh-acts">
            <button type="button" className="sv-btn sv-f" onClick={closeAsk}>{t("Cancel")}</button>
            <button type="button" id="pg-ask-go" className="sv-btn sv-pri sv-f" disabled={askBusy} onClick={() => void runAsk()}>{askBusy ? t("Saving…") : t("Restore the default")}</button>
          </div>
        </Box>
      ) : null}
      {ask && ask.kind !== "restore" ? (
        <Box id="pg-ask-flag" title={`${ask.kind === "stale" ? t("Mark stale") : t("Mark unavailable")} · ${line}`} close={closeAsk} closeAria={t("Close this dialog")}>
          {askErr ? <p className="kit-refuse" role="alert">{askErr}</p> : null}
          <p className="kit-p kit-muted">{t("The flag holds until a newer price is entered.")}</p>
          <label className="sv-lab">
            {ask.kind === "stale" ? t("Why the price is stale") : t("Why it is unavailable")}
            <textarea id="pg-ask-text" className="sv-fld sv-f kit-ta" value={askText} onChange={(e) => { setAskText(e.target.value); setAskErr(""); }} />
          </label>
          <div className="sh-acts">
            <button type="button" className="sv-btn sv-f" onClick={closeAsk}>{t("Cancel")}</button>
            <button type="button" id="pg-ask-go" className="sv-btn sv-pri sv-f" disabled={askBusy} onClick={() => void runAsk()}>{askBusy ? t("Saving…") : ask.kind === "stale" ? t("Mark stale") : t("Mark unavailable")}</button>
          </div>
        </Box>
      ) : null}
      </>, host) : null}
    </div>
  );
}
