import { useEffect } from "react";

// Two tabs share one browser's cookie. When another tab signs in as someone else, or moves the session to another company
// (the active company is session-wide), this tab's saves go out as that person or into that company while the page still
// shows the first. So a page that regains focus asks who and which company the cookie says, and a different person or
// company reloads the page (its loader or GET /api/me then reads the new viewer). This narrows the window; a save sent
// before the answer arrives still goes through as the cookie's person.

/** What GET /api/me gave: its status and, on 200, the `userId` and `companyId`; null when nothing answered (offline, network error). */
export type MeResult = { status: number; userId?: string; companyId?: string } | null;

/** "reload" only when the server names a different person or company than the page shows; no answer, a 401 or anything else stays.
 *  The company is compared only when both the page and the answer name one. */
export function sessionAction(pageUserId: string | undefined, pageCompanyId: string | undefined, me: MeResult): "reload" | "stay" {
  if (!pageUserId || !me || me.status !== 200 || !me.userId) return "stay";
  if (me.userId !== pageUserId) return "reload";
  return pageCompanyId && me.companyId && me.companyId !== pageCompanyId ? "reload" : "stay";
}

const MIN_GAP_MS = 2000;

/** Checks the viewer when the window regains focus or the tab becomes visible; a different person or company reloads the page. */
export function useSessionWatch(pageUserId: string | undefined, pageCompanyId?: string): void {
  useEffect(() => {
    if (!pageUserId) return;
    let inFlight = false;
    let last = 0;
    let gone = false;
    const check = async () => {
      if (inFlight || Date.now() - last < MIN_GAP_MS) return;
      inFlight = true;
      last = Date.now();
      let me: MeResult = null;
      try {
        const res = await fetch("/api/me", { cache: "no-store", headers: { accept: "application/json" } });
        if (res.status === 200) {
          const body = (await res.json()) as { userId?: string; companyId?: string };
          me = { status: 200, userId: body.userId, companyId: body.companyId };
        } else me = { status: res.status };
      } catch {
        me = null;
      } finally {
        inFlight = false;
      }
      if (!gone && sessionAction(pageUserId, pageCompanyId, me) === "reload") window.location.reload();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      gone = true;
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pageUserId, pageCompanyId]);
}
