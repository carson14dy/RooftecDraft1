import { data } from "react-router";

import { OldScreenWords } from "../shell/old-words";
import { StatusLine } from "../shell/route-error";
import kit from "../styles/kit.css?url";
import shell from "../styles/shell.css?url";

// Any address no screen has: the design draws no 404 page, so this is the plain status line on the new base styles with a way home
// (a51-inventory question 3, answered 2026-12-14 by the recommended option). Its own route module, outside every layout, like the
// paper pages: no office frame, and a signed-out visitor is answered 404 here, not sent to sign in.
export const links = () => [shell, kit].map((href) => ({ rel: "stylesheet", href }));

export function meta() {
  return [{ title: "Not found · Rooftec" }];
}

/** The 404 answer, for the catch-all and for a Planned address that names no item (routes/planned.tsx). */
export function notFound() {
  return data(null, { status: 404, statusText: "Not Found" });
}

export function loader() {
  return notFound();
}

export default function NotFound() {
  // The walk reads the member's language from GET /api/me; a signed-out visitor has none and it does nothing.
  return (
    <div className="kit-fr" data-sh-words="">
      <OldScreenWords />
      <StatusLine status={404} />
      <p className="kit-p">There is no page at this address.</p>
      <p className="kit-p">
        <a href="/">Back to the Dashboard</a>
      </p>
    </div>
  );
}
