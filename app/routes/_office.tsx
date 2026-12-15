import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { Outlet, redirect, useLocation, useNavigate, type LoaderFunctionArgs, type ShouldRevalidateFunction } from "react-router";

import { OfficeFrame } from "../shell/Frame";
import { LeadSheets, makeOpeners } from "../shell/lead-sheets/LeadSheets";
import { prefillOf } from "../shell/lead-sheets/new-lead";
import type { OfficeContext } from "../shell/office-context";
import { useKeys, useNarrow, useOnline, useSidebar } from "../shell/hooks";
import { LIVE_LOCAL, officeBag, type LiveLocal } from "../shell/popups/live";
import { useOfficePopups } from "../shell/popups/usePopups";
import { useNotices } from "../shell/notices";
import { useNoticeChoices } from "../shell/notice-choices";
import { useHelp, useMayFromAccess } from "../shell/help";
import { kindsOn, useSearch } from "../shell/search";
import { useRail } from "../shell/rail";
import { useRailCal } from "../shell/rail-cal";
import { useRailActivity, useRailBadges, useRailWebsite } from "../shell/rail-activity";
import { usePeopleActions } from "../shell/people";
import { useShellWords } from "../shell/words";
import { useSignOut } from "../shell/signout";
import { useSessionWatch } from "../shell/session-watch";
import { markPhotosWaiting, takeCrewReturn } from "../lib/launch";
import { listPhotos } from "../lib/photo-store";
import { viewerIsStale, viewerFrom, viewerSource, type Viewer } from "../lib/viewer";
// The design's shared styles (A2): the shell and kit sheets set element-wide rules, so they load with this layout only,
// never on the old screens, the phones or the link page. The tokens and fonts come from the root.
import kit from "../styles/kit.css?url";
import shell from "../styles/shell.css?url";
// What the office layout's popups leave undrawn until their data exists (app/shell/popups/live.css).
import live from "../shell/popups/live.css?url";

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

export const links = () => [shell, kit, live].map((href) => ({ rel: "stylesheet", href }));

export async function loader({ url, context }: LoaderFunctionArgs): Promise<Viewer> {
  const record = await context.get(viewerSource)();
  // `url` is the normalized address; `request.url` on a client navigation is `/page.data?_routes=…`, which 404s after sign-in.
  // The front door has nothing to come back to: a visitor at / goes to plain sign-in (A24), and sign-in then lands them by role.
  if (!record) throw redirect(url.pathname === "/" && !url.search ? "/sign-in" : `/sign-in?next=${encodeURIComponent(url.pathname + url.search)}`);
  if (record.role === "crew") throw redirect("/crew");
  // Sales (stored as estimator) open Maps from the front door, as A24 sent them (the Dashboard is the Owner's view, A25a).
  if (record.role === "estimator" && url.pathname === "/") throw redirect("/maps");
  return viewerFrom(record);
}

/** The viewer is read once: moving between office pages does not read it again; a form sent from a page does. */
export const shouldRevalidate: ShouldRevalidateFunction = ({ formMethod, defaultShouldRevalidate }) =>
  // markViewerStale(): the person changed a name, a team or the language in the header, so the read is let through until
  // that revalidation finishes (A13; usePeopleActions clears it), however many times the router asks.
  viewerIsStale() ? true : formMethod ? defaultShouldRevalidate : false;

export default function OfficeLayout({ loaderData }: { loaderData: Viewer }) {
  const location = useLocation();
  // owner7: keeps the photos-waiting cookie in step (a phone that held photos at deploy, or lost the cookie), so the server
  // lets /crew draw for it; after the server's redirect off /crew, photos waiting send the Owner back there to recover them.
  useEffect(() => {
    if (typeof indexedDB === "undefined") return;
    const back = takeCrewReturn();
    listPhotos()
      .then((ps) => {
        const waiting = ps.filter((p) => p.state !== "synced").length;
        markPhotosWaiting(waiting);
        if (waiting > 0 && back) window.location.replace(back);
      })
      .catch(() => {});
  }, []);
  const side = useSidebar();
  const narrow = useNarrow();
  const online = useOnline();
  const keys = useKeys();
  // The springs are bound again for each person and each page: a move between office pages draws new cards.
  const { m, store } = useOfficePopups(loaderData.userId + " " + location.pathname);
  // "Sign out" in the profile menu ends the session, then opens the sign-in page; a failure stays and says so through
  // the toast (app/shell/signout.ts).
  useSignOut(m);
  // Another tab signing in as someone else changes the cookie under this page: reload when focus returns (app/shell/session-watch.ts).
  useSessionWatch(loaderData.userId, loaderData.companyId);
  // Help's message to support and its contact (app/shell/help.ts), and whether the New menu offers New lead (GET /api/me/access).
  const help = useHelp(loaderData, location.pathname, !online);
  const may = useMayFromAccess(loaderData);
  const mayAddLead = may.addLead;
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [local, setLocal] = useState<LiveLocal>(LIVE_LOCAL);
  const onLocal = useCallback(
    (patch: Partial<LiveLocal> | ((latest: LiveLocal) => Partial<LiveLocal>)) => setLocal((l) => ({ ...l, ...(typeof patch === "function" ? patch(l) : patch) })),
    [],
  );
  // The company and team switchers call the real API (app/shell/people.ts); a rename or a team change is read back once.
  const act = usePeopleActions(loaderData);
  // The notifications button: the person's notices, read once with the page and again after one is marked read (app/shell/notices.ts).
  const notices = useNotices(loaderData);
  // The notices the person has chosen, for Settings' "Notifications for me" (GET /api/notifications/choices; app/shell/notice-choices.ts).
  const choices = useNoticeChoices(loaderData, m.state.open, !online);
  // The search results (P-01) for what is typed and the places left on in the filter (P-02): read from GET /api/search (app/shell/search.ts).
  const search = useSearch(loaderData, query, kindsOn(local.searchIn), !online);
  // The rail's Notes and Tasks popups (P-11, P-12): the person's own notes and tasks, read when one opens (app/shell/rail.ts).
  const rail = useRail(loaderData, m, m.state.open, !online, {
    note: () => onLocal({ note: "" }),
    task: () => onLocal({ task: "" }),
    restoreNote: (note) => onLocal({ note }),
  });
  // The rail's Calendar popup (P-10): the Tools page's calendar feed, read when it opens (app/shell/rail-cal.ts).
  const railCal = useRailCal(loaderData, m.state.open, !online);
  // Activity and Website (P-13, P-14) read when they open; the rail's two badges once with the page (app/shell/rail-activity.ts). The crew phone has no Tools rail.
  const railAct = useRailActivity(loaderData, m.state.open, !online);
  const railSite = useRailWebsite(loaderData, m.state.open, !online);
  const badges = useRailBadges(loaderData, !online);
  // The frame reads in the person's own language (A39a): Español through the word files, English as drawn.
  useShellWords(loaderData.language, loaderData.companyId);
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
  // New lead (P-15) and Log a call (P-17): the sheets this layout draws (app/shell/lead-sheets/), opened from the New menu, N and the pages through the outlet context.
  // Nothing opens while the Owner views as someone else (every write is refused then). New lead opens offline too: the sheet says it needs a connection (held).
  const openers = useMemo(() => makeOpeners(m, store), [m, store]);
  const viewing = !!loaderData.viewingAs || !!loaderData.previewing;
  const canNewLead = mayAddLead && !viewing;
  // Log a contact follows the server's answer on the Pipeline's Full cell (project.manage), never a role name.
  const canLogCall = may.logCall && !viewing;
  const zone = loaderData.timeZone || "America/Chicago";
  const today = useCallback(() => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()), [zone]);
  // A29: "/pipeline?new=lead" (the old shell's "+ Project", and the old map's hand-off) opens New lead (P-15), prefilled from
  // lat, lng, building and address when they are given, then drops the question so a reload does not open it again.
  const askedNewLead = location.search.includes("new=lead");
  useEffect(() => {
    if (!askedNewLead || !canNewLead) return; // the question waits for the server's answer on who may add leads
    const q = new URLSearchParams(location.search);
    if (q.get("new") !== "lead") return;
    const prefill = prefillOf(q);
    openers.openNewLead(prefill);
    // Drop only what this hand-off carried; any other parameter and the hash stay.
    for (const k of ["new", "lat", "lng", "building", "address"]) q.delete(k);
    const rest = q.toString();
    navigate({ pathname: location.pathname, search: rest ? `?${rest}` : "", hash: location.hash }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askedNewLead, canNewLead]);
  m.opts = { keysOn: () => keys.on, canNewLead: () => canNewLead };
  const bag = officeBag(m, {
    viewer: loaderData,
    pathname: location.pathname,
    side,
    narrow,
    offline: !online,
    keys: keys.on,
    onKeys: keys.toggle,
    query,
    onQuery,
    local,
    onLocal,
    act,
    notices,
    choices,
    search,
    rail,
    railCal,
    railAct,
    railSite,
    badges,
    help,
    mayAddLead: canNewLead,
    openNewLead: () => openers.openNewLead(),
    openLogCall: canLogCall ? () => openers.openLogCall() : undefined,
  });
  return (
    <>
      <OfficeFrame bag={bag}>
        <Outlet context={{ bag, m, ...openers } satisfies OfficeContext} />
      </OfficeFrame>
      <LeadSheets m={m} store={store} bag={bag} role={loaderData.role} viewing={viewing} online={online} navigate={navigate} today={today} />
    </>
  );
}
