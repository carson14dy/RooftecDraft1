// The three sheets the Materials page opens beside the page's own (A35a, P3): Record delivery (P-73), Add a supplier (P-75) and Move delivery (P-76).
// Drawn here on the kit's own classes (the sheet frame, the stepper, the option buttons) from the keys ./sheets.ts builds, and not from the shell's
// generated sheet block (app/ui/generated/_shell/Sheets.tsx): that file holds every other sheet's design text, and the live page draws none of it
// (the design's "This clears" list of the move sheet names a person and a step of the sample job; the live move says only what it does).
import { useEffect } from "react";

import { syncModal } from "../../../kit/Sheet";
import type { Bag } from "../../../ui/runtime";
import { sx } from "../../../ui/runtime";
import { t } from "./words";

type Opt = { label: string; pressed: string; pick: () => void };

function Options({ list }: { list: Opt[] }) {
  return (
    <div className="kit-opts kit-opts-row">
      {list.map((o, i) => (
        <button key={i} type="button" className="kit-opt sv-f" aria-pressed={o.pressed === "true"} onClick={o.pick}>
          <span className="kit-ind" aria-hidden="true" />
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Acts({ v, label, save }: { v: Bag; label: string; save: () => void }) {
  return (
    <div className="sh-acts">
      <button type="button" className="sv-btn sv-f" onClick={v.shCloseBtn}>
        {t("Cancel")}
      </button>
      <button type="button" className="sv-btn sv-pri sv-f" disabled={!!v.kitOffHold} onClick={save}>
        {label}
      </button>
      {v.kitOffLine ? (
        <p className="sh-off kit-offl" role="status">
          {v.kitOffLine}
        </p>
      ) : null}
    </div>
  );
}

export default function KitSheets({ v }: { v: Bag }) {
  const which = v.kitOn?.P73 ? "rec" : v.kitOn?.P75 ? "sup" : v.kitOn?.P76 ? "move" : "";
  useEffect(() => {
    syncModal(false);
    document.getElementById("kit-sheet-s-h")?.focus();
  }, [which]);
  if (!which) return null;
  const field = (k: string) => v.kitF?.[k] ?? "";
  return (
    <div className="sh-modal">
      <div className="sh-scrim" aria-hidden="true" onClick={v.shScrim} />
      <div id={"kit-s-" + v.kitSheetId} className="sh-dlg kit-dlg" role="dialog" aria-modal="true" aria-labelledby="kit-sheet-s-h" style={sx(v.kitSheetW)} data-sh-pop={v.kitSheetId}>
        <div className="sh-dlgh">
          <h2 id="kit-sheet-s-h" tabIndex={-1}>
            {v.kitSheetTitle}
          </h2>
          <button type="button" className="sh-x sv-f" aria-label={v.kitCloseAria} onClick={v.shCloseBtn}>
            <svg width="14" height="14" aria-hidden="true">
              <use href="#kitg-x" />
            </svg>
          </button>
        </div>
        {which === "rec" ? (
          <>
            <p className="kit-p kit-muted">{v.kitDv.intro}</p>
            <ul className="kit-steps">
              {(v.kitDv.lines as Bag[]).map((l, i) => (
                <li key={i} className="kit-stepr">
                  <span className="kit-stepn">
                    <b>{l.name}</b>
                    <span>{`${l.unit} · ${l.open} ${t("open")}`}</span>
                  </span>
                  <span className="kit-stepc">
                    <button type="button" className="kit-act sv-f" aria-label={`${t("One less")} ${l.name}`} onClick={l.down}>
                      −
                    </button>
                    <input id={l.fid} className="sv-fld sv-f kit-stepi" type="text" inputMode="numeric" aria-label={`${l.name} ${t("delivered")}`} value={l.v} aria-invalid={l.bad} onChange={l.set} />
                    <button type="button" className="kit-act sv-f" aria-label={`${t("One more")} ${l.name}`} onClick={l.up}>
                      +
                    </button>
                  </span>
                  {l.err ? <span className="sv-err kit-stepe">{l.err}</span> : null}
                </li>
              ))}
            </ul>
            <div className="kit-row">
              <button type="button" className="kit-act sv-f" onClick={v.kitDvPhoto}>
                {v.kitDv.photoLabel}
              </button>
              {v.kitDv.photo ? (
                <span className="kit-p kit-muted" role="status">
                  {v.kitDv.photoName}
                </span>
              ) : null}
            </div>
            <label className="sv-lab">
              {t("Note")}
              <textarea id="kit-f-note" className="sv-fld sv-f kit-ta" value={field("note")} onChange={v.kitIn.note} />
            </label>
            <p className="kit-p" role="status">
              {v.kitDv.sum}
            </p>
            <p className="kit-p kit-muted">{t("This is recorded and cannot be edited later. A correction is a new entry.")}</p>
            <Acts v={v} label={v.kitDv.label} save={v.kitDvSave} />
          </>
        ) : null}
        {which === "sup" ? (
          <>
            <label className="sv-lab">
              {t("Name")}
              <input id="kit-f-sname" className="sv-fld sv-f" type="text" autoComplete="off" value={field("sname")} aria-invalid={v.kitBad?.sname} onChange={v.kitIn.sname} />
            </label>
            {v.kitErr?.sname ? <p className="sv-err">{v.kitErr.sname}</p> : null}
            <fieldset className="kit-fs">
              <legend>{t("Kind")}</legend>
              <Options list={v.kitSu.kinds} />
            </fieldset>
            <label className="sv-lab">
              {t("Phone")}
              <input id="kit-f-phone" className="sv-fld sv-f" type="tel" autoComplete="off" value={field("phone")} onChange={v.kitIn.phone} />
            </label>
            <label className="sv-lab">
              {t("Note")}
              <textarea id="kit-f-note" className="sv-fld sv-f kit-ta" value={field("note")} onChange={v.kitIn.note} />
            </label>
            <Acts v={v} label={v.kitSu.label} save={v.kitSuSave} />
          </>
        ) : null}
        {which === "move" ? (
          <>
            <div className="kit-fixed">
              <span>{t("Now")}</span>
              <b>{v.kitRs.now}</b>
            </div>
            <label className="sv-lab">
              {v.kitRs.firstLabel}
              <input id="kit-f-date" className="sv-fld sv-f" type="text" autoComplete="off" value={field("date")} aria-invalid={v.kitBad?.date} onChange={v.kitIn.date} />
            </label>
            {v.kitErr?.date ? <p className="sv-err">{v.kitErr.date}</p> : null}
            <fieldset className="kit-fs">
              <legend>{t("Reason")}</legend>
              <Options list={v.kitRs.reasons} />
              {v.kitErr?.reason ? <p className="sv-err">{v.kitErr.reason}</p> : null}
            </fieldset>
            <p className="kit-p kit-muted">{t("A move clears the confirmation.")}</p>
            {v.kitMsg ? (
              <p className="kit-refuse" role="alert">
                {v.kitMsg}
              </p>
            ) : null}
            <Acts v={v} label={v.kitRs.label} save={v.kitRsSave} />
          </>
        ) : null}
      </div>
    </div>
  );
}
