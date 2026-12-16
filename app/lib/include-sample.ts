// Sample 2: a sample job is left out of totals, the CPA export and the Index CSV unless the person ticks "Include sample job". The tick
// is kept for the page's life and adds includeSample=1 to the request.
let on = false;

export const includeSampleOn = (): boolean => on;
export const setIncludeSample = (v: boolean): void => {
  on = v;
};

/** The path with includeSample=1 added when the box is ticked. */
export function withSample(path: string): string {
  return on ? `${path}${path.includes("?") ? "&" : "?"}includeSample=1` : path;
}
