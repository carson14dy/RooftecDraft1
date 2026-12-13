// The Return dialog (P-41, A36b PR 3): a reason is typed and nothing is sent until it is. The generated page and the shell's sheets hold no such dialog, so this page draws it, as Quote draws its own
// K6 (app/pages/project/quote/Quote.tsx). Every value comes from the page's bag (`coRet`, ./co-bag.ts); the focus, Tab and Escape of an open sheet are Production.tsx's.
import type { Bag } from "../../../ui/runtime";

export function ReturnDialog({ v }: { v: Bag }) {
  const r = v.coRet as Record<string, any> | undefined;
  if (!r?.on) return null;
  return (
    <div className="sh-modal">
      <div className="sh-scrim" aria-hidden="true" onClick={r.close} />
      <div id="co-ret" className="sh-dlg kit-dlg" role="dialog" aria-modal="true" aria-labelledby="co-ret-h" style={{ width: "440px" }}>
        <div className="sh-dlgh">
          <h2 id="co-ret-h" tabIndex={-1}>{r.title}</h2>
          <button type="button" className="sv-btn sh-x sv-f" aria-label={r.closeAria} onClick={r.close}>
            <svg width="14" height="14" aria-hidden="true"><use href="#kitg-x" /></svg>
          </button>
        </div>
        {r.msg ? <p className="kit-refuse" role="alert">{r.msg}</p> : null}
        <p className="kit-p kit-muted">{r.hint}</p>
        <label className="sv-lab">
          {r.label}
          <textarea id="pg-f-reason" className="sv-fld sv-f kit-ta" maxLength={r.max} value={r.text} aria-invalid={r.err ? "true" : "false"} onChange={r.change} />
        </label>
        {r.err ? <p className="sv-err" role="alert">{r.err}</p> : null}
        <div className="sh-acts">
          <button type="button" className="sv-btn sv-f" onClick={r.close}>{r.cancel}</button>
          <button type="button" className="sv-btn sv-pri sv-f" disabled={r.off} onClick={r.go}>{r.confirm}</button>
        </div>
      </div>
    </div>
  );
}
