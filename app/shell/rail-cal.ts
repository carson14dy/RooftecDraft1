// The rail's Calendar (A22): the week's events and dates, read lazily when P-10 opens (and again for the person, the company or an
// online return), never on a timer and never on every page load. It uses the one Tools client's calendar feed
// (../pages/tools/client.ts, the Tools page's own). Rows are held with the person they were read for.
import { useEffect, useMemo, useRef, useState } from "react";

import { calendar } from "../pages/tools/client";
import { afterCalRead, NO_CAL_HELD, NO_RAIL_CAL, onReopen, whenNoRead, type RailCalHeld, type RailCalState } from "./popups/rail-cal";
import { railWho } from "./popups/rail";

/** `open` is the popup now open (m.state.open). */
export function useRailCal(who_: { userId: string; companyId: string }, open: string | null, offline: boolean): RailCalState {
  const who = railWho(who_);
  const [held, setHeld] = useState<RailCalHeld>(NO_CAL_HELD);
  const seq = useRef(0);
  const heldRef = useRef(held);
  heldRef.current = held;
  const whoRef = useRef(who);
  whoRef.current = who;
  const want = !offline && open === "P-10";

  // A read in flight for the person before is dropped when the person changes.
  useEffect(() => {
    seq.current += 1;
  }, [who]);
  const read = useMemo(
    () => async () => {
      const n = ++seq.current;
      const w = whoRef.current;
      let feed = null;
      try {
        feed = await calendar();
      } catch {
        // a failed read is never an empty week: the last good feed stays, marked stale
      }
      if (n !== seq.current) return;
      const next = afterCalRead(heldRef.current, w, feed);
      heldRef.current = next;
      setHeld(next);
    },
    [],
  );
  useEffect(() => {
    if (!want) return;
    // What was read before is out of date until this read lands (a read that fails keeps it, marked).
    const marked = onReopen(heldRef.current, whoRef.current);
    if (marked !== heldRef.current) {
      heldRef.current = marked;
      setHeld(marked);
    }
    void read();
  }, [want, open, who, read]);

  // Offline there is no read: nothing held is "unavailable", not "Loading" for good.
  return whenNoRead(held.who === who ? held.state : NO_RAIL_CAL, offline);
}
