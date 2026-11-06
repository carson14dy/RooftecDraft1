/**
 * The stale-response guard (B1.1, FX01): every request takes a ticket, and only the newest ticket's answer
 * may change the screen. Selecting a new property therefore never shows a late answer for the previous one.
 */
export interface Latest {
  /** Takes a ticket for a new request; every older ticket becomes stale. */
  next(): number;
  /** Whether a ticket is still the newest. */
  isCurrent(ticket: number): boolean;
}

export function createLatest(): Latest {
  let newest = 0;
  return {
    next: () => ++newest,
    isCurrent: (ticket) => ticket === newest,
  };
}
