import { useEffect, useState } from "react";

import { fetchCredits } from "../pages/maps/client";
import type { CreditLine, MapsLoad } from "../pages/maps/types";

// The map's credits page (A41b): every credit line GET /api/maps/credits gives, word for word, and the document that lists each source's licence.
// Each source's own line is shown here and inside the map area, and no third-party name appears anywhere else (app/map/credits.ts).
export const DOCS_LINK = "https://github.com/carson14dy/RooftecDraft1/blob/main/docs/reference/map-sources.md";

export function meta() {
  return [{ title: "Map credits · Rooftec" }];
}

export default function MapsCreditsRoute() {
  const [credits, setCredits] = useState<MapsLoad<CreditLine[]>>({ status: "loading" });
  useEffect(() => {
    let live = true;
    void fetchCredits().then((c) => { if (live) setCredits(c); });
    return () => { live = false; };
  }, []);
  return (
    <div className="kit-fr" data-sh-words="">
      <h1 id="pg-h1" tabIndex={-1}>Map credits</h1>
      <p className="kit-p"><a href="/maps">Back to Maps</a></p>
      {credits.status === "loading" ? <p className="kit-p" role="status">Loading the credits.</p> : null}
      {credits.status === "unavailable" || credits.status === "denied" ? <p className="kit-p" role="alert">The credits could not be read. Try again in a moment.</p> : null}
      {credits.status === "ok" ? (
        <ul aria-label="Credit lines" data-testid="credit-lines">
          {credits.data.map((c) => (
            <li key={c.id} className="kit-p">{c.credit}</li>
          ))}
        </ul>
      ) : null}
      <p className="kit-p"><a href={DOCS_LINK} rel="noopener noreferrer" target="_blank">Every source and its licence line</a></p>
    </div>
  );
}
