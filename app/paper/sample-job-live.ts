// The Owner's sample job page (Sample 2): the plain words, and what the server's answers become. Live only.
// GET, POST and DELETE /api/sample-job (server/sample-job-routes.ts); Owner/Admin only.

export const SJ = {
  settingsLink: "Sample job",
  title: "Sample job",
  lead: "A sample street, Sample Court in west Missoula, to practise on: twelve made-up homes at different stages, with the full replacement job at 107 Sample Ct. Its people are fictional. Nothing for it leaves the app: no email, text, letter or payment. It is left out of totals, the CPA export and the Index CSV unless you include it there.",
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
  tilesNote: "The map's picture tiles may still show the Sample Court pins for up to an hour after you remove it.",
  lotsTitle: "The twelve homes",
  stepsTitle: "What was done",
  legacyJob: "Remove the old sample job first, then Add.",
  resume: "A home held for the company's legal details or the labor warranty years picks up on the next Add, once you have set them in Settings.",
  needsMissoula: "Add the Missoula area first (Settings, Areas).",
  signedOut: "You are signed out. Sign in again.",
  denied: "Only the Owner or an Admin can add or remove the sample job.",
  unavailable: "The sample job could not be read or changed right now. Try again in a minute.",
} as const;

const STEP_NAMES: Record<string, string> = {
  project: "The job",
  household: "A second household contact",
  price_book: "The SAMPLE price book",
  consent: "The customer's consent for their preferred way to be contacted",
  customer_file: "The customer and household sheet (a job file)",
  wants_file: "The wants and needs sheet (a job file)",
  insurance_file: "The insurance claim paper (an Insurance job file)",
  inspection_file: "The roof inspection summary (a job file)",
  inspection_checklist: "The inspection checklist",
  quote_option_2: "The second quote option (upgrades)",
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
  buildings: "The twelve buildings on the map",
  building: "The building on the map",
  lot: "This home",
  not_visited: "Not visited",
  no_answer: "Knocked, no answer",
  not_interested: "Knocked, not interested",
  interested: "Knocked, interested",
  come_back: "Knocked, come back later",
  inspection_booking: "The inspection booking (calendar)",
  signed: "Signed",
  in_production: "In production",
  completed: "Completed",
  photos_before: "The before photos (the old roof)",
  photos_during: "The during photos (the tear-off)",
  photos_after: "The after photos (the new roof)",
  hand_over: "The agreement handed over in person",
  signature: "The practice signature",
  oral_notice: "The oral notice",
  execute: "The agreement executed",
  deposit_payment: "The deposit payment",
  deposit_receipt: "The deposit receipt",
  work_order: "The work order",
  material_purchase: "The material purchase",
  permit_final: "The permit's final inspection",
  closeout_checks: "The six closeout checks",
  physical_completion: "Physical completion",
  completion_certificate: "The completion certificate",
  warranty_record: "The warranty record",
  warranty_document: "The warranty document",
  paperwork: "Paperwork completion",
  installments_paid: "The remaining installments paid",
  closed: "The job closed",
};

/** The stage each home shows, in words. */
export const STAGE_WORDS: Record<string, string> = {
  new_lead: "New lead",
  measured: "Measured",
  not_visited: "Not visited",
  no_answer: "Knocked, no answer",
  not_interested: "Not interested",
  interested: "Interested: a lead",
  inspection_booked: "Inspection booked",
  inspected: "Inspected with storm damage",
  main_job: "The main job: a full replacement",
  quoted: "Quoted",
  signed: "Signed, with a deposit",
  in_production: "In production, mid tear-off",
  come_back: "Come back later",
  completed: "Closed out, with its warranty",
};

const RESULT_WORDS: Record<string, string> = {
  added: "added",
  present: "already there",
  previewed: "previewed",
  drafted: "drafted",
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
  required_fields: "the company's legal name, address and phone are not set, and the sample never enters them. Set them in Settings; this home picks up on the next Add",
  labor_years_not_set: "the company's labor warranty years are not set, and the sample never enters them. Set them in Settings; this home picks up on the next Add",
  order_hold: "the order hold is on (the cancellation window is open and Montana's mail days are not set), so nothing is bought; that hold stays",
  contract_total_unknown: "the contract total is not known yet",
  payment_schedule_not_set: "the payment schedule is not set yet",
  no_receipt: "no receipt was made for the deposit",
  no_material_order: "there is no material order to buy from yet",
  no_phase_photos: "the build has no photos for this step",
  no_phase_manifest: "the build has no photo list for this home",
  nothing_leaves_the_app: "nothing for a sample job leaves the app",
  no_peddler_licence_on_file: "no peddler licence is on file for you, and the sample never enters one",
  no_owner_connection: "the server has no owner connection for this step",
  no_sample_building: "the building is not on the map yet",
  total_unknown: "the total is unknown until the sample prices are set, so the quote stays a draft",
  acknowledge_required: "the total is unknown, and approving it needs your acknowledgement on the Quote tab; the sample leaves that choice to you",
};

export type SampleStep = { step: string; result: string; reason?: string };
/** The sentence after an Add that found the job already there: the server's own hint, else the fixed one. */
export function alreadyNote(body: any): string {
  return `${SJ.already} ${typeof body?.hint === "string" && body.hint !== "" ? body.hint : SJ.alreadyHint}`;
}

export type SampleLot = { lot: number; address: string; stage: string; steps: SampleStep[] };
export type SampleView = { present: boolean; projectId: string | null; jobNumber: number | null };

/** The lots of an Add answer, or none when it is not the shape of one. */
export function sampleLots(body: any): SampleLot[] {
  if (!Array.isArray(body?.lots)) return [];
  return body.lots
    .filter((l: any) => typeof l?.lot === "number" && typeof l?.address === "string" && Array.isArray(l?.steps))
    .map((l: any) => ({ lot: l.lot, address: l.address, stage: String(l.stage ?? ""), steps: l.steps }));
}

/** One home as a heading: "Lot 4, 104 Sample Ct, Missoula, MT 59808: Interested: a lead." */
export function lotHeading(l: SampleLot): string {
  return `Lot ${l.lot}, ${l.address}: ${STAGE_WORDS[l.stage] ?? l.stage.replace(/_/g, " ")}.`;
}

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
  if (code === "sample_legacy_job") return SJ.legacyJob;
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

/** The one sentence about resuming, shown when a home is held by a hold the Owner can lift (the company's legal details or the labor warranty years). */
export function resumeNote(lots: SampleLot[]): string {
  return lots.some((l) => l.steps.some((s) => s.reason === "required_fields" || s.reason === "labor_years_not_set")) ? SJ.resume : "";
}
