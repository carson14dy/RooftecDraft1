// The rail's Activity (P-13) and Website (P-14) reads, and the rail's badges (A23): Activity and Website are read when their popup opens
// (and again for the person, the company or an online return); the badges when the page loads for the person and when a page that changed them says so (refreshBadges). No timer. Answers are
// held with the person they were read for. A failed badge read leaves the counts as they were.
import { useEffect, useRef, useState } from "react";

import { api } from "../lib/api";
import { activity, website } from "../pages/tools/client";
import type { ActivityAnswer, WebsiteAnswer } from "../pages/tools/values";
import { afterRead, noHeld, onBadgesRefresh, parseBadges, whenNoRead, type RailBadges, type RailHeld, type RailRead } from "./popups/rail-activity";
import { railWho } from "./popups/rail";

function useHeldRead<T>(who_: { userId: string; companyId: string }, want: boolean, read: () => Promise<T>, offline: boolean): RailRead<T> {
  const who = railWho(who_);
  const [held, setHeld] = useState<RailHeld<T>>(noHeld<T>());
  const seq = useRef(0);
  const heldRef = useRef(held);
  heldRef.current = held;
  const readRef = useRef(read);
  readRef.current = read;
  useEffect(() => {
    seq.current += 1;
  }, [who]);
  useEffect(() => {
    if (!want || offline) return;
    const n = ++seq.current;
    void (async () => {
      let data: T | null = null;
      try {
        data = await readRef.current();
      } catch {
        // a failed read is never "none": the last good answer stays, marked stale
      }
      if (n !== seq.current) return;
      const next = afterRead(heldRef.current, who, data);
      heldRef.current = next;
      setHeld(next);
    })();
  }, [want, who, offline]);
  return whenNoRead(held.who === who ? held.state : noHeld<T>().state, offline);
}

/** `open` is the popup now open (m.state.open). */
export function useRailActivity(who: { userId: string; companyId: string }, open: string | null, offline: boolean): RailRead<ActivityAnswer> {
  return useHeldRead(who, open === "P-13", () => activity("all"), offline);
}
export function useRailWebsite(who: { userId: string; companyId: string }, open: string | null, offline: boolean): RailRead<WebsiteAnswer> {
  return useHeldRead(who, open === "P-14", () => website(), offline);
}

/** The rail's badge numbers, read once with the page for the person and again when a page calls refreshBadges(). Every seat reads them: the
 *  server answers 0 to a seat that holds neither permission. Null until read, and after a failed read of a person never read. */
export function useRailBadges(who: { userId: string; companyId: string }, offline: boolean): RailBadges | null {
  const [got, setGot] = useState<{ who: string; b: RailBadges } | null>(null);
  const [again, setAgain] = useState(0);
  const key = railWho(who);
  useEffect(() => onBadgesRefresh(() => setAgain((n) => n + 1)), []);
  useEffect(() => {
    if (offline) return;
    const ctl = new AbortController();
    api<unknown>("GET", "/api/tools/badges", undefined, ctl.signal)
      .then((x) => {
        const b = parseBadges(x);
        if (b && !ctl.signal.aborted) setGot({ who: key, b });
      })
      .catch(() => undefined);
    return () => ctl.abort();
  }, [key, offline, again]);
  return got && got.who === key ? got.b : null;
}
