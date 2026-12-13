// The Agreement page (A33c2): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Project-Agreement.tsx) drawn from the page bag (./bag.ts) on the job's agreement
// (./data.ts). The sheets' Save calls the real routes (./save.ts) and reads the page again after a write. Drawn at `projects/:id/agreement-next` (office layout) until A33d2 switches `projects/:id/agreement`.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import { syncModal, trapTab } from "../../../kit/Sheet";
import { newKey } from "../../../lib/api";
import type { MemberRole } from "../../../lib/viewer";
import { useOnline } from "../../../shell/hooks";
import { todayIn } from "../../../shell/ProjectFrame";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Agreement";
import type { Bag } from "../../../ui/runtime";
import { type Actions, agreementBag, NO_UI, type UiState } from "./bag";
import { useAgreementData } from "./data";
import { type FileLike, type Outcome, planSheet, runPreview, runSheet } from "./save";
import { t } from "./words";

// The company identity (P-60) is the shell's own sheet and the void's reason (K6) the shell's reason dialog: both are generated blocks (app/ui/generated/_shell) that also hold the design's sample text for other
// sheets, so each loads on demand, when its sheet opens, and not with the route (client-bundle.test.ts reads static imports only).
const KitSheets = lazy(() =>
  import("../../../ui/generated/_shell/Sheets").then((m) => ({
    default: function KitSheets({ v }: { v: Bag }) {
      useEffect(() => {
        syncModal(false);
        document.getElementById("kit-sheet-s-h")?.focus();
      }, []);
      return <>{m.Sheets(v)}</>;
    },
  })),
);
const ReasonSheet = lazy(() =>
  import("../../../ui/generated/_shell/Kit").then((m) => ({
    default: function ReasonSheet({ v }: { v: Bag }) {
      useEffect(() => {
        syncModal(false);
        document.getElementById("kit-sheet-k-h")?.focus();
      }, []);
      return <>{m.Kit(v)}</>;
    },
  })),
);

/** The heading each sheet puts focus on when it opens. */
const FOCUS: Record<string, string> = { p50: "pg-50-h", p51: "pg-51-h", p52: "pg-52-h", p53: "pg-53-h", p54: "pg-54-h", p55: "pg-55-h", void: "kit-sheet-k-h", co: "kit-sheet-s-h" };
/** The first field of a refused sheet that has a problem gets focus: the generated field ids, by field. */
const FIELD_ID = (k: string): string => (k.startsWith("route:") ? "pg-f-route0" : k === "text" ? "kit-f-text" : /^(dname|legal|laddr|phone|email|lic1|lic2)$/.test(k) ? "kit-f-" + k : "pg-f-" + k);

const sizeText = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

export function Agreement({ office, jobId, role }: { office: Bag; jobId: string; role: MemberRole }) {
  const navigate = useNavigate();
  const online = useOnline();
  const { data, reload } = useAgreementData(jobId, role);
  // The clock is read only after mount, so the server's render and the first client render match.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  // The sheet is modal: while it is open the app behind it is inert (app/kit/Sheet.ts), so it is drawn on the body, beside the app.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  const [ui, setUi] = useState<UiState>(NO_UI);
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const key = useRef(newKey());
  const file = useRef<FileLike | null>(null);
  const toastOf = (office as unknown as { m?: { toast?: { show: (text: string, undo?: (() => void) | null) => void } } }).m?.toast;
  const toastRef = useRef(toastOf);
  toastRef.current = toastOf;
  const say = useCallback((text: string) => toastRef.current?.show(text, null), []);
  const dataRef = useRef(data);
  dataRef.current = data;

  // Another job: nothing of the last one stays (an open sheet, typed text, the file, the key of an unfinished write).
  const lastJob = useRef(jobId);
  useEffect(() => {
    if (lastJob.current === jobId) return;
    lastJob.current = jobId;
    key.current = newKey();
    file.current = null;
    setUi(NO_UI);
  }, [jobId]);

  const finish = useCallback(
    (o: Outcome) => {
      if (o.done) {
        key.current = newKey();
        file.current = null;
        setUi(NO_UI);
        say(o.notice);
        reload();
        return;
      }
      setUi((u) => ({ ...u, busy: false, err: o.err ?? {}, msg: o.msg ?? "" }));
      if (o.reload) reload();
    },
    [reload, say],
  );

  /** Plan the open sheet (or a preview, or an attach) and send it; a plan that is refused in words says so in the sheet and focuses the first field with a problem. */
  const send = useCallback(
    (as: "save" | "preview" | "attach", over?: { file: FileLike; signer: string }) => {
      const cur = uiRef.current;
      const d = dataRef.current;
      const page = typeof d.agreement === "string" ? null : d.agreement;
      if (cur.busy || !page || !now) return;
      const today = todayIn(now, page.company.timeZone);
      const company = typeof d.company === "string" ? null : d.company;
      const env = { ui: as === "attach" ? { ...cur, sheet: "attach" as const, signer: over!.signer } : cur, page, company, file: as === "attach" ? over!.file : file.current, today, key: key.current };
      const plan = planSheet(env, as === "preview" ? "preview" : "save");
      if (!plan.ok) {
        if (as === "attach") return say(plan.msg);
        setUi((u) => ({ ...u, err: plan.err, msg: plan.msg }));
        const first = Object.keys(plan.err).find((k) => plan.err[k]);
        setTimeout(() => document.getElementById(first ? FIELD_ID(first) : "pg-refuse")?.focus(), 0);
        return;
      }
      if (as === "attach") {
        void runSheet((...x) => fetch(...x), plan).then((o) => (o.done ? (say(o.notice), reload()) : say(o.msg ?? "")));
        return;
      }
      setUi((u) => ({ ...u, busy: true, msg: "" }));
      void (as === "preview" ? runPreview((...x) => fetch(...x), plan).then((o) => setUi((u) => ({ ...u, busy: false, err: o.err ?? {}, msg: o.msg ?? "" }))) : runSheet((...x) => fetch(...x), plan).then(finish));
    },
    [now, finish, reload, say],
  );

  const act: Actions = useMemo(
    () => ({
      go: (href) => navigate(href),
      retry: reload,
      menuKey: () => {},
      open: (sheet, init) => {
        key.current = newKey();
        file.current = null;
        setUi({ ...NO_UI, sheet, f: init?.f ?? {}, signer: init?.signer ?? "", sigId: init?.sigId ?? "" });
      },
      close: () => {
        file.current = null;
        setUi((u) => ({ ...NO_UI, refuse: u.refuse }));
      },
      field: (k, v) => {
        key.current = newKey();
        setUi((u) => ({ ...u, f: { ...u.f, [k]: v }, err: { ...u.err, [k]: "" }, msg: "" }));
      },
      save: () => send("save"),
      pickFile: (e) => {
        const picked = (e as { target?: { files?: FileList | null } })?.target?.files?.[0] ?? null;
        file.current = picked;
        // The file is part of the request: a new file is a new intent.
        key.current = newKey();
        setUi((u) => ({ ...u, file: picked ? { name: picked.name, size: sizeText(picked.size) } : null, err: { ...u.err, file: "" }, msg: "" }));
      },
      askFile: () => setUi((u) => ({ ...u, ask: true })),
      // Sales: the browser's own file chooser opens, and the chosen file is stored at once (it holds no typed field).
      attach: (signer) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "application/pdf,image/jpeg,image/png";
        input.onchange = () => {
          const picked = input.files?.[0];
          if (picked) send("attach", { file: picked, signer });
        };
        input.click();
      },
      clearRefuse: () => setUi((u) => ({ ...u, refuse: "" })),
      notice: say,
    }),
    [navigate, reload, send, say],
  );

  const v = useMemo(() => agreementBag({ jobId, role, data, now, ui, act, online, office }), [jobId, role, data, now, ui, act, online, office]);

  // A sheet is modal: Tab stays inside, the page behind is inert, Escape closes it and focus goes back to the control that opened it.
  const sheet = ui.sheet;
  useEffect(() => {
    if (!sheet) return undefined;
    const from = document.activeElement as HTMLElement | null;
    syncModal(false);
    document.getElementById(FOCUS[sheet] ?? "")?.focus();
    const keyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") act.close();
      else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", keyDown);
    return () => {
      document.removeEventListener("keydown", keyDown);
      setTimeout(() => {
        syncModal(false);
        if (from && document.contains(from)) from.focus();
      }, 0);
    };
  }, [sheet, act]);

  // The Preview in Prepare's sheet is a link in the generated page: its click runs the preview (a post that writes nothing) and the page stays where it is.
  const onPreview = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest?.('a[href="#preview"]');
    if (!a) return;
    e.preventDefault();
    send("preview");
  };

  const waiting = data.agreement === "loading" && data.head !== "loading";
  return (
    <div data-sh-words style={{ display: "contents" }}>
      {Page(v)}
      {waiting ? (
        <p className="kit-p" role="status">
          {t("Loading the agreement…")}
        </p>
      ) : null}
      {host
        ? createPortal(
            // eslint-disable-next-line jsx-a11y/no-static-element-interactions
            <div data-sh-words style={{ display: "contents" }} onClick={onPreview}>
              {PageAfter(v)}
              {ui.sheet === "co" ? (
                <Suspense fallback={null}>
                  <KitSheets v={v} />
                </Suspense>
              ) : null}
              {ui.sheet === "void" ? (
                <Suspense fallback={null}>
                  <ReasonSheet v={v} />
                </Suspense>
              ) : null}
            </div>,
            host,
          )
        : null}
    </div>
  );
}
