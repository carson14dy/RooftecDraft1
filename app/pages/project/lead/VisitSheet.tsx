// The visit sheet's drawing (sample 4): Book a visit, Reschedule and Cancel the visit, in the kit's own dialog classes (the design draws none of the three). The rules
// and the writes are ./visit-sheet.ts. The day and time field is named for the job's zone ("Day and time, Mountain"). A refusal or a stale answer keeps the sheet open.
import type { ReactNode } from "react";

import { AcknowledgeWarnings } from "../../../kit/AcknowledgeWarnings";
import { staleText } from "./sheets";
import { t, tp } from "./words";
import { type VisitSheet, type VisitMode, visitWords, zoneWord } from "./visit-sheet";

export function VisitDialog({ s, zone, offline, close, set, save, acknowledge, reload, keep }: {
  s: VisitSheet & { mode: VisitMode };
  zone: string;
  offline: boolean;
  close: () => void;
  set: (k: "when" | "reason", v: string) => void;
  save: () => void;
  /** Acknowledge a warning the server asked for (the visit arrived before it is cancelled or moved): the same save is sent again with it. */
  acknowledge: (fingerprint: string) => void;
  reload: () => void;
  keep: () => void;
}): ReactNode {
  const w = visitWords(s.mode, s.busy);
  const cancel = s.mode === "cancel";
  return (
    <div className="sh-modal" data-testid="visit-sheet">
      <div className="sh-scrim" aria-hidden="true" onClick={close} />
      <div id="pg-visit" className="sh-dlg kit-dlg" role="dialog" aria-modal="true" aria-labelledby="pg-visit-h" style={{ width: "440px" }} data-sh-pop="PG-VISIT">
        <div className="sh-dlgh">
          <h2 id="pg-visit-h" tabIndex={-1}>{w.title}</h2>
          <button type="button" className="sh-x sv-f" aria-label={t("Close")} onClick={close}>
            <svg width="14" height="14" aria-hidden="true"><use href="#kitg-x" /></svg>
          </button>
        </div>
        {s.stale ? (
          <div className="kit-alert" role="alert">
            <p>{staleText(s.stale, zone)}</p>
            <div className="kit-row">
              <button type="button" className="kit-act sv-f" onClick={reload}>{t("Reload latest")}</button>
              <button type="button" className="kit-act sv-f" onClick={keep}>{t("Keep my text")}</button>
            </div>
          </div>
        ) : null}
        {cancel ? (
          <>
            <label className="sv-lab">
              {t("Why is the visit cancelled?")}
              <textarea id="pg-visit-reason" className="sv-fld sv-f kit-ta" value={s.F.reason} aria-invalid={s.E.reason ? "true" : "false"} onChange={(e) => set("reason", e.target.value)} />
            </label>
            {s.E.reason ? <p className="sv-err">{s.E.reason}</p> : null}
          </>
        ) : (
          <>
            <label className="sv-lab">
              {tp("Day and time, {1}", zoneWord(zone))}
              <input id="pg-visit-when" className="sv-fld sv-f" type="datetime-local" value={s.F.when} aria-invalid={s.E.when ? "true" : "false"} onChange={(e) => set("when", e.target.value)} />
            </label>
            {s.E.when ? <p className="sv-err">{s.E.when}</p> : null}
          </>
        )}
        {s.warnings.length ? <AcknowledgeWarnings warnings={s.warnings} busy={s.busy} onAcknowledge={acknowledge} /> : null}
        {s.msg ? <p className="sv-err" role="alert">{s.msg}</p> : null}
        {offline ? <p className="kit-p kit-muted">{w.offline}</p> : null}
        <div className="sh-acts">
          <button type="button" className="sv-btn sv-f" onClick={close}>{cancel ? t("Keep the visit") : t("Cancel")}</button>
          <button type="button" id="pg-visit-go" className="sv-btn sv-pri sv-f" disabled={offline || s.busy} onClick={save}>{w.go}</button>
        </div>
      </div>
    </div>
  );
}
