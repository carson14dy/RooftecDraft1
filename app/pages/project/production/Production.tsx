// The Production page (A36a-1 screen, part 1): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Project-Production.tsx) drawn from
// the page bag (./bag.ts) on the job's reads (./data.ts). Read-only: no sheet opens yet, and a control says it is not on this page yet. The job's Production tab at
// `projects/:id/production`.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import type { MemberRole } from "../../../lib/viewer";
import { useOnline } from "../../../shell/hooks";
import { Page, PageAfter } from "../../../ui/generated/_pages/Project-Production";
import type { Bag } from "../../../ui/runtime";
import { type Actions, productionBag } from "./bag";
import { useProductionData } from "./data";

export function Production({ office, jobId, role, timeZone }: { office: Bag; jobId: string; role: MemberRole; timeZone?: string }) {
  const navigate = useNavigate();
  const online = useOnline();
  const { data, reload } = useProductionData(jobId, role);
  // The clock is read only after mount, so the server's render and the first client render match.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  // The page's popups are drawn on the body, beside the app, as the sheets of the other job pages are.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  const toastOf = (office as unknown as { m?: { toast?: { show: (text: string, undo?: (() => void) | null) => void } } }).m?.toast;
  const toastRef = useRef(toastOf);
  toastRef.current = toastOf;
  const say = useCallback((text: string) => toastRef.current?.show(text, null), []);
  const act: Actions = useMemo(() => ({ go: (href) => navigate(href), retry: reload, menuKey: () => {}, notice: say }), [navigate, reload, say]);
  const v = useMemo(() => productionBag({ jobId, role, timeZone, data, now, online, act, office }), [jobId, role, timeZone, data, now, online, act, office]);
  return (
    <div data-sh-words style={{ display: "contents" }}>
      {Page(v)}
      {host ? createPortal(<div data-sh-words style={{ display: "contents" }}>{PageAfter(v)}</div>, host) : null}
    </div>
  );
}
