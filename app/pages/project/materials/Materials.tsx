// The Materials page (A35a, part 1: read only): the generated screen's Page (the project frame, then PageBody) and PageAfter
// (app/ui/generated/_pages/Project-Materials.tsx) drawn from the page bag (./bag.ts) on the job's orders (./data.ts). The shell's own values come
// from the office layout's bag (Outlet context). Nothing on it records, places, confirms, moves or changes anything yet: those controls are
// P3's, and no control that does nothing is drawn. The line events sheet opens read only.
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router";

import { syncModal, trapTab } from "../../../kit/Sheet";
import type { MemberRole } from "../../../lib/viewer";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Materials";
import type { Bag } from "../../../ui/runtime";
import { type Actions, materialsBag, NO_UI, TAB_IDS, type Tab, type UiState } from "./bag";
import { useMaterialsData } from "./data";
import { t } from "./words";

export function Materials({ office, jobId, role, timeZone }: { office: Bag; jobId: string; role: MemberRole; timeZone?: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab");
  const tab: Tab = TAB_IDS.find((x) => x === asked) ?? "picklist";
  const { data, reload } = useMaterialsData(jobId);
  // The clock is read only after mount (the frame's due chip is the one text that reads it), so the server's render and the first client render match.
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

  const act: Actions = useMemo(
    () => ({
      go: (href) => navigate(href),
      tab: (id) => {
        setParams(id === "picklist" ? {} : { tab: id }, { replace: true });
        // The arrow keys move between tabs: focus follows the chosen tab.
        setTimeout(() => document.getElementById("pg-tab-" + id)?.focus(), 0);
      },
      openLine: (id) => setUi({ line: id }),
      closeSheet: () => setUi(NO_UI),
      retry: reload,
      menuKey: () => {},
    }),
    [navigate, reload, setParams],
  );
  const v = useMemo(() => materialsBag({ jobId, role, timeZone, tab, data, now, ui, act, office }), [jobId, role, timeZone, tab, data, now, ui, act, office]);

  // The line sheet is modal: Tab stays inside, the page behind is inert, Escape closes it and focus goes back to the line's button.
  const lineOpen = ui.line !== "";
  const close = useCallback(() => setUi(NO_UI), []);
  useEffect(() => {
    if (!lineOpen) return undefined;
    const from = document.activeElement as HTMLElement | null;
    syncModal(false);
    document.getElementById("pg-line-h")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      setTimeout(() => {
        syncModal(false);
        if (from && document.contains(from)) from.focus();
      }, 0);
    };
  }, [lineOpen, close]);

  const loading = data.head === "loading" || data.materials === "loading";
  return (
    <div data-sh-words style={{ display: "contents" }}>
      {loading ? (
        <p className="kit-p" role="status">
          {t("Loading the order…")}
        </p>
      ) : null}
      {Page(v)}
      {host ? createPortal(PageAfter(v), host) : null}
    </div>
  );
}
