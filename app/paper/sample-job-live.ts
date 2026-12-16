// The Owner's sample job page (Sample 2): the plain words, and what the server's answers become. Live only.
// GET, POST and DELETE /api/sample-job (server/sample-job-routes.ts); Owner/Admin only.

export const SJ = {
  settingsLink: "Sample job",
  title: "Sample job",
  lead: "A sample job at 409 Woodford St, Missoula, to practise on. Its people are fictional. Nothing for it leaves the app: no email, text, letter or payment. It is left out of totals, the CPA export and the Index CSV unless you include it there.",
  loading: "Loading…",
  absent: "There is no sample job yet.",
  present: "The sample job is in your account:",
  add: "Add sample job",
  adding: "Adding…",
  remove: "Remove sample job",
  removing: "Removing…",
  confirm: "Remove the sample job and everything under it? This cannot be undone.",
  confirmYes: "Yes, remove it",
  confirmNo: "Keep it",
  added: "The sample job was added.",
  already: "The sample job was already there.",
  alreadyHint: "Remove, then Add, to pick up the sample house and any new steps.",
  removed: "The sample job was removed.",
  stepsTitle: "What was done",
  needsMissoula: "Add the Missoula area first (Settings, Areas).",
  signedOut: "You are signed out. Sign in again.",
  denied: "Only the Owner or an Admin can add or remove the sample job.",
  unavailable: "The sample job could not be read or changed right now. Try again in a minute.",
} as const;

const STEP_NAMES: Record<string, string> = {
  project: "The job",
  household: "A second household contact",
  note: "A note",
  task: "A task",
  measurements: "Measurements",
  photos: "Photos",
  photo_links: "Photos linked to the inspection",
  quote: "The quote",
  agreement: "The agreement",
  inspection: "The inspection (storm damage)",
  schedule: "The install date",
  schedule_delivery: "The material delivery date",
  permit: "A permit entry",
  payment_schedule: "The payment schedule",
  deposit_invoice: "A deposit invoice",
  payment: "A recorded payment",
  change_order: "A change order",
  material_order: "A material order",
  work_day: "A work day",
  closeout: "Closeout and its documents",
  review_request: "A review request",
  photos_skipped: "Photos left out",
  storm: "A storm report",
};

const RESULT_WORDS: Record<string, string> = {
  added: "added",
  held: "held back",
  waiting_for_sample_house: "waiting for the sample house files",
  waiting_for_measurements: "waiting for measurements",
  waiting_for_quote: "waiting for the quote",
  waiting_for_agreement: "waiting for the agreement",
};

const REASON_WORDS: Record<string, string> = {
  no_route_adds_a_second_contact: "the app has no way yet to add a second contact",
  rule_set_unknown: "Montana's rules are not set yet, so the agreement warns instead of stopping",
  agreement_not_executed: "it needs an executed agreement",
  nothing_leaves_the_app: "nothing for a sample job leaves the app",
};

export type SampleStep = { step: string; result: string; reason?: string };
/** The sentence after an Add that found the job already there: the server's own hint, else the fixed one. */
export function alreadyNote(body: any): string {
  return `${SJ.already} ${typeof body?.hint === "string" && body.hint !== "" ? body.hint : SJ.alreadyHint}`;
}

export type SampleView = { present: boolean; projectId: string | null; jobNumber: number | null };

/** One step as a sentence: "The quote: waiting for measurements." A reason the app refused with is added in words, never as a code. */
export function stepLine(s: SampleStep): string {
  const name = STEP_NAMES[s.step] ?? s.step.replace(/_/g, " ");
  const result = RESULT_WORDS[s.result] ?? s.result.replace(/_/g, " ");
  const why = s.reason ? ` (${REASON_WORDS[s.reason] ?? s.reason.replace(/_/g, " ")})` : "";
  return `${name}: ${result}${why}.`;
}

/** What the person is told when the server refused: by status and code. */
export function sampleFailure(status: number, code?: string, message?: unknown): string {
  if (code === "sample_needs_missoula") return SJ.needsMissoula;
  // The server's own words, written for people: which real record blocks Remove, or that a real property is at the sample's address.
  if ((code === "sample_purge_refused" || code === "sample_property_exists") && typeof message === "string" && message !== "") return message;
  if (status === 401) return SJ.signedOut;
  if (status === 403) return SJ.denied;
  return SJ.unavailable;
}

/** The server's read, or null when it is not the shape of one. */
export function sampleView(body: any): SampleView | null {
  if (typeof body?.present !== "boolean") return null;
  return { present: body.present, projectId: typeof body.projectId === "string" ? body.projectId : null, jobNumber: typeof body.jobNumber === "number" ? body.jobNumber : null };
}
