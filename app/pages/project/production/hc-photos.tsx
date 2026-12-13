// The PG-HC photo picker (A36b, PR 4, review round 1): the person chooses which of the job's uploaded inspection and decking photos show what the crew found; none is chosen for him. The generated
// sheet has no hole for it, so this page draws it into the open sheet above its buttons by a portal, as Measure draws its waste box (app/pages/project/measure/Measure.tsx). Every value comes
// from the page's bag (`hcPhotos`, ./hc-bag.ts); the markup is the sheet's own (the kit's fieldset, checkbox and error classes), and no style is added.
import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

import type { Bag } from "../../../ui/runtime";

export function HcPhotos({ v }: { v: Bag }) {
  const r = v.hcPhotos as Record<string, any> | undefined;
  const on = r?.on === true;
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!on) return undefined;
    const acts = document.querySelector<HTMLElement>('[data-sh-pop="PG-HC"] .sh-acts');
    if (!acts?.parentElement) return undefined;
    const d = document.createElement("div");
    acts.parentElement.insertBefore(d, acts);
    setHost(d);
    return () => {
      d.remove();
      setHost(null);
    };
  }, [on]);
  if (!r || !on || !host) return null;
  return createPortal(
    <>
      <fieldset id="pg-f-photos" className="kit-fs" tabIndex={-1}>
        <legend>{r.legend}</legend>
        {r.none ? (
          <p className="kit-p" role="status">{r.noneText}</p>
        ) : (
          <>
            <p className="kit-p kit-muted">{r.hint}</p>
            <div className="kit-opts">
              {(r.rows as Array<Record<string, any>>).map((p) => (
                <label key={p.id} className="kit-opt">
                  <input type="checkbox" checked={p.checked} onChange={p.pick} />
                  <span className="kit-ind is-box" aria-hidden="true" />
                  {p.label}
                </label>
              ))}
            </div>
          </>
        )}
      </fieldset>
      {r.err ? <p className="sv-err" role="alert">{r.err}</p> : null}
    </>,
    host,
  );
}
