// What the sample test build remembers between two pages of one walk-through, in this browser tab only. Test builds
// only. Every read and write sits in try/catch: blocked storage falls back to the design's own rules.
const NEXT_KEY = "rooftec.sample.next";

/** Notes which design file a link named, so the next page shows that file even where two share an address. */
export function mark(to: string, file: string): void {
  try {
    window.sessionStorage.setItem(NEXT_KEY, JSON.stringify({ to, file }));
  } catch {
    // storage blocked: the address rules decide
  }
}

/** The design file the last link named, if it led to this address; the note is used once. */
export function takeMark(here: string): string | null {
  try {
    const raw = window.sessionStorage.getItem(NEXT_KEY);
    window.sessionStorage.removeItem(NEXT_KEY);
    const v = raw ? (JSON.parse(raw) as { to?: unknown; file?: unknown }) : null;
    return v && v.to === here && typeof v.file === "string" ? v.file : null;
  } catch {
    return null;
  }
}

/**
 * The Overview pair at /projects/:job: the file a link named, else the design's own rule (shJobHref): a job at the
 * leads or inspection step, or a lead filed during the walk-through, opens Project-Lead; any other job the Overview.
 */
export async function overviewFor(marked: string | null): Promise<(job: string) => "Survey2-Project" | "Project-Lead"> {
  if (marked === "Survey2-Project" || marked === "Project-Lead") return () => marked;
  const reg = (await import("../../fixtures/canvas/registry")) as unknown as {
    JOBS: Record<string, { step?: string } | undefined>;
    story: () => Record<string, unknown>;
  };
  const { JOBS } = reg;
  let story: Record<string, unknown> = {};
  try {
    story = reg.story() ?? {};
  } catch {
    // no saved walk-through
  }
  return (job) => {
    const step = JOBS[job]?.step;
    if (step === "leads" || step === "inspection") return "Project-Lead";
    if (!JOBS[job] && story["lead." + job] && typeof story["lead." + job] === "object") return "Project-Lead";
    return "Survey2-Project";
  };
}
