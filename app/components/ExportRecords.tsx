import { useRef, useState } from "react";

import { api } from "../lib/api";
import { Icon } from "./Icon";

/**
 * "Export records and photos" (T9, Owner/Admin): one flow, rendered in the sidebar and on the Settings hub.
 * The export is planned when the Owner asks for it, so it holds every photo synced up to that moment. One part
 * downloads at once; more parts (4 GB each) get one button each, all pinned to that same plan. Plain form posts:
 * the browser streams each zip to disk, however large the photos make it.
 */
export function ExportRecords({ variant, collapsed = false }: { variant: "nav" | "page"; collapsed?: boolean }) {
  const [exportPlan, setExportPlan] = useState<{ asOf: string; parts: number } | null>(null);
  const exportForm = useRef<HTMLFormElement>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const startExport = async () => {
    setExportError(null);
    const x = await api<{ asOf: string; parts: number }>("GET", "/api/exports/parts").catch(() => null);
    if (!x) {
      setExportError("The export could not be planned. Try again.");
      return;
    }
    setExportPlan(x);
    if (x.parts === 1 && exportForm.current) {
      exportForm.current.action = `/api/exports?${new URLSearchParams({ part: "1", asOf: x.asOf }).toString()}`;
      exportForm.current.submit();
    }
  };
  const cls = variant === "nav" ? "nav-item" : "btn";
  return (
    <>
      <form ref={exportForm} method="post" action="/api/exports" hidden />
      <button className={cls} type="button" onClick={() => void startExport()} title={variant === "nav" && collapsed ? "Export records and photos" : undefined}>
        <Icon name="export" />
        <span className={variant === "nav" ? "nav-label" : undefined}>Export records and photos</span>
      </button>
      {exportPlan && exportPlan.parts > 1
        ? Array.from({ length: exportPlan.parts }, (_, i) => (
            <form key={`${exportPlan.asOf}-${i}`} method="post" action={`/api/exports?${new URLSearchParams({ part: String(i + 1), asOf: exportPlan.asOf }).toString()}`}>
              <button className={cls} type="submit">
                <Icon name="export" />
                <span className={variant === "nav" ? "nav-label" : undefined}>
                  Download part {i + 1} of {exportPlan.parts}
                </span>
              </button>
            </form>
          ))
        : null}
      {exportError ? (
        <p className="hint export-error" role="alert">
          {exportError}
        </p>
      ) : null}
    </>
  );
}
