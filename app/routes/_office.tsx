import { useCallback, useState, type ChangeEvent } from "react";
import { Outlet, redirect, useLocation, type LoaderFunctionArgs, type ShouldRevalidateFunction } from "react-router";

import { NO_COUNTS, shellBag } from "../shell/bag";
import { OfficeFrame } from "../shell/Frame";
import { toTop, useKeys, useNarrow, useOnline, useSidebar } from "../shell/hooks";
import { liveValues } from "../shell/popups/live";
import { useOfficePopups } from "../shell/popups/usePopups";
import { navFor, shellHref } from "../shell/links";
import { viewerFrom, viewerSource, type Viewer } from "../lib/viewer";
// The design's shared styles (A2): the shell and kit sheets set element-wide rules, so they load with this layout only,
// never on the old screens, the phones or the link page. The tokens and fonts come from the root.
import kit from "../styles/kit.css?url";
import shell from "../styles/shell.css?url";

// The office layout (A4; plan 1.1, 1.2, 4.1): the one shell around every office page. It reads the viewer once, on the
// server, from the session (server/viewer.ts through the router context) and gives it to every page beneath it
// (useViewer in app/lib/viewer.ts), so no office page reads it again. A signed-out visitor goes to sign in; Crew work
// from the crew phone, never the office (permissions.md).
//
// No office page is replaced yet (A7a: no production address changes), so this tree holds no page in the production
// build; each screen task moves its page here from the old-screens layout. The sample test build draws the same frame
// (OfficeFrame, shellBag) around the design pages, and the pixel gate compares it with the design (tests/visual).
//
// The popups (A5) open, close and move here as the design has them (app/shell/popups/); what they list arrives with the
// tasks that build each record (app/shell/popups/live.ts says which), so until then each shows its empty state.

export const links = () => [shell, kit].map((href) => ({ rel: "stylesheet", href }));

export async function loader({ url, context }: LoaderFunctionArgs): Promise<Viewer> {
  const record = await context.get(viewerSource)();
  // `url` is the normalized address; `request.url` on a client navigation is `/page.data?_routes=…`, which 404s after sign-in.
  if (!record) throw redirect(`/sign-in?next=${encodeURIComponent(url.pathname + url.search)}`);
  if (record.role === "crew") throw redirect("/crew");
  return viewerFrom(record);
}

/** The viewer is read once: moving between office pages does not read it again; a form sent from a page does. */
export const shouldRevalidate: ShouldRevalidateFunction = ({ formMethod, defaultShouldRevalidate }) =>
  formMethod ? defaultShouldRevalidate : false;

export default function OfficeLayout({ loaderData }: { loaderData: Viewer }) {
  const location = useLocation();
  const side = useSidebar();
  const narrow = useNarrow();
  const online = useOnline();
  const keys = useKeys();
  const { m, store } = useOfficePopups(loaderData.userId);
  const [query, setQuery] = useState("");
  const [ntTab, setNtTab] = useState<"needs" | "all">("needs");
  // The search field (S2): two letters or more open the results (P-01) under it; fewer close them.
  const onQuery = useCallback(
    (e: ChangeEvent<HTMLInputElement> | { target: { value: string } }) => {
      const v = e.target.value;
      setQuery(v);
      const show = v.trim().length >= 2;
      if (show && !m.is("P-01")) m.open("P-01", e.target as Element);
      else if (!show && m.is("P-01")) store.set({ open: null });
    },
    [m, store],
  );
  const offline = !online;
  const bag = shellBag({
    viewer: loaderData,
    nav: navFor(location.pathname),
    companies: 1,
    teams: 1,
    counts: NO_COUNTS,
    side,
    narrow,
    offline,
    keys: keys.on,
    query,
    onQuery,
    link: (file, hash) => shellHref(file, hash),
    toTop,
    // View as is the Owner's read-only preview held by the server (A16b); until then nobody is viewing as anyone.
    backToOwner: () => undefined,
    pop: { m, asOf: "" },
  });
  m.opts = { keysOn: () => keys.on };
  const live = liveValues(m, { viewer: loaderData, query, offline, keys: keys.on, onKeys: keys.toggle, ntTab, onNtTab: setNtTab });
  return (
    <OfficeFrame
      bag={{
        ...bag,
        ...live,
        // Esc in the search field closes its results and keeps the typing.
        shQKey: (e: { key: string; preventDefault(): void; stopPropagation(): void }) => {
          if (e.key === "Escape" && m.is("P-01")) {
            e.preventDefault();
            e.stopPropagation();
            store.set({ open: null });
          }
        },
        shQFocus: (e: { target: Element }) => {
          if (query.trim().length >= 2 && !m.state.open) m.open("P-01", e.target);
        },
      }}
    >
      <Outlet />
    </OfficeFrame>
  );
}
