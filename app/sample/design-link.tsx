// A design link that reached the server (`…/<File>.dc.html#…`): the design logic sets location.href to a file name,
// and a link opened in a new tab skips the page's click handler. A file whose address needs nothing from the hash is
// redirected here (the browser keeps the hash across a redirect); any other is sent on by the page itself, which
// reads the hash. Any other unknown path is a 404. Test builds only.
import { useEffect } from "react";
import { data, type LoaderFunctionArgs, redirect } from "react-router";

import { addressFor, boardInPath, FIXED } from "./addresses";
import { mark } from "./memory";

export function loader({ request }: LoaderFunctionArgs) {
  const file = boardInPath(new URL(request.url).pathname);
  if (!file) throw data("Not found", { status: 404, statusText: "Not found" });
  if (file in FIXED) throw redirect(FIXED[file]!);
  return null;
}

export default function DesignLink() {
  useEffect(() => {
    const file = boardInPath(window.location.pathname);
    const to = file ? addressFor(file, window.location.hash) : null;
    if (!file || !to) return;
    mark(to, file);
    window.location.replace(to + window.location.hash);
  }, []);
  return null;
}
