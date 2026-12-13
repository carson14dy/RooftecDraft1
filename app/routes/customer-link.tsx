import { CustomerLinkPage } from "../pages/customer-link/CustomerLink";
import live from "../pages/customer-link/live.css?url";
import page from "../styles/pages/Customer-Link.css?url";
import kit from "../styles/kit.css?url";
import shell from "../styles/shell.css?url";
import popups from "../shell/popups/live.css?url";

// The customer's link (A38; T13; FX15-f) at /l#t=<token>: the design's Customer-Link board, bare (no office frame, no viewer, no session), drawn by app/pages/customer-link/.
// It is its own route module, outside every layout, like the Document page. The token rides in the address's fragment, which browsers never send to a server; the page
// keeps it in memory, clears it from the address bar at once and sends it only in the x-rooftec-link header (app/pages/customer-link/data.ts). No text here: every word is the page's own.
export function meta() {
  return [{ title: "Your documents" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" }];
}

/** The page itself is never cached or indexed, and leaks no referrer. */
export function headers() {
  return {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex",
  };
}

export const links = () => [shell, kit, popups, page, live].map((href) => ({ rel: "stylesheet", href }));

export default function CustomerLinkRoute() {
  return <CustomerLinkPage />;
}
