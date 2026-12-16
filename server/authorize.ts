import { covers, defaultLevel, effectiveLevel, FIXED_LOCKS, type Level, lockedRoles, type MemberRole, type StoredAccess, storeAllows, storeMax } from "@rooftec/domain";

/**
 * API authorization: the first layer (permissions.md, invariant 1). Row-level security is the second.
 * Pure: the actor comes from the session's membership, read fresh on every request, so a role change
 * or a stored permission applies at the next authenticated action (FX02).
 *
 * The order that answers "may this person do this" (plan 1.4a): the fixed locks, written in packages/domain/src/access.ts;
 * then the permissions added for the person (and the three named grants); then the stored changes to the role; then the
 * role's default, which comes from the design's access table (access.generated.ts) with the extras and withheld lines below.
 */

/** Five stored values: owner_admin (the Owner or an Admin), project_manager, estimator (Sales), general_contractor and crew. */
export type Role = MemberRole;

export interface Actor {
  userId: string;
  /** From the session's membership, never from the request (invariant 8). */
  companyId: string;
  membershipId: string;
  role: Role;
  /** The authorized-PM grant (Stage C); only ever on an Estimator. */
  readinessGrant: boolean;
  /** An Estimator's explicit permission to see internal costs: labor amounts, supplier prices and rates (D8). */
  internalCostGrant: boolean;
  /** An Estimator's explicit permission to confirm roof-history conflicts (Dec. 9, D8). */
  historyConfirmGrant: boolean;
  /** The Owner (the marked Owner/Admin): the one member who makes or removes an Admin. Read with the role; false when absent. */
  isOwner?: boolean;
  /** What Owner/Admin stored for this person's role and for this person, read with the membership on every request. */
  stored?: StoredAccess;
  /** View as (A16b): set when this actor is the previewed person, answered for the Owner/Admin who started the preview. Reads only. */
  viewingAs?: { name: string; realUserId: string; realMembershipId: string };
}

export const ACTIONS = [
  "company.read",
  "company.configure",
  "signin.locks", // owner 9 (docs/briefs/owner9-sign-in-lockout.md): see the sign-in locks and clear them: Owner/Admin only. In no area and no extra, so no stored permission opens it (like studio.import)
  "area.manage", // A60a (docs/briefs/a60a-areas-foundation.md): create, edit, set the default and delete a service area: Owner/Admin only (fixed lock); every member reads the list with company.read
  "sample.manage", // sample 2 (docs/briefs/sample2-missoula-job.md): add and remove the plainly labelled SAMPLE Missoula job: Owner/Admin only. In no area and no extra, so no stored permission opens it (like signin.locks)
  "member.read",
  "member.manage",
  "rates.read", // Carson's recorded labor and selling rates: money, never shown to Crew (FX02)
  "audit.read",
  "source.read",
  "source.manage",
  "evidence.read",
  "evidence.append",
  "project.read", // leads and Projects (T7); Crew gets its assigned work through work orders later
  "project.manage",
  "export.create", // the company's record export (T9): Owner/Admin manages exports (permissions.md)
  "property.read", // properties, the map and address search (T6)
  "property.manage",
  "history.confirm", // confirming a roof-history conflict: Owner/Admin (Dec. 9); an Estimator only with explicit permission
  "crew.assign", // assigning Crew to a job: Owner/Admin manages assignments (permissions.md)
  "job.read", // the crew job view (T8): Crew see only their assigned jobs, without prices or contact details
  "photo.upload", // capturing and uploading photos (T8): Crew only on an assigned job, and only their own captures
  "photo.read", // the company's photos and their originals: Owner/Admin
  "backup.read", // the nightly backups' state (T9): Owner/Admin is warned when one fails, is overdue or stays local
  "measurement.read", // structures, sections and their measurements (T11): no money
  "measurement.write", // structures, sections and measurements: Owner/Admin and Estimator edit by default (Dec. 10)
  "estimate.read", // the draft quote (T11): customer prices, quantities and warnings; costs only with cost.read
  "estimate.prepare", // freezing a quote version for approval (T12): Owner/Admin and Estimator (Dec. 15: Estimators prepare)
  "estimate.price_final", // typing the final selling price (PRC-11): Owner/Admin for now (provisional, T12)
  "estimate.approve", // approving or returning a quote version: Owner/Admin and Project manager (access.ts FIXED_LOCKS "quote-approve"); voiding is estimate.void, Owner/Admin
  "estimate.accept", // recording a customer's acceptance with its evidence (T12, before T13's signing): Owner/Admin only
  "cost.read", // internal costs: labor amounts, supplier prices, materials, D, overhead, margin and the floor
  "pricebook.read", // the pricebook's products and price states; prices only with cost.read
  "pricebook.manage", // products and manual prices: Owner/Admin
  "pricebook.price", // A43: changing a supplier price (a price, a flag, a restore, an import) without adding or changing a product: the right the General contractor holds in place of a role-wide Full
  "agreement.read", // agreements, their clocks, signatures, deliveries and the order gate (T13): Owner/Admin and Estimator
  "agreement.manage", // preparing (and so approving), recording signatures, executing, the hold and cancellations: Owner/Admin
  "delivery.send", // queueing, reviewing and handing deliveries to Carson's phone or mailbox, and revoking links: Owner/Admin
  "payment.read", // the payment ledger, schedule, payment documents, waiting events and work days (T14): Owner/Admin only, never Crew or an Estimator
  "payment.manage", // entering schedules, recording payments, resuming events, invoices, credit memos and work days: Owner/Admin
  "storm.read", // NOAA storm reports and radar estimates, shared by every company (MX3): Owner/Admin and Estimator; never Crew
  "canvass.read", // the company's canvass statuses, notes, assignments and territories (MX4): Owner/Admin and Estimator
  "canvass.record", // recording a canvass status or note on a building (MX4, decision 3): Owner/Admin and Estimator
  "canvass.manage", // assigning buildings, territories, canvassers' peddler licences (W6) and the canvass export: Owner/Admin
  "crew.manage", // crew records, their documents and the 1099 view: Owner/Admin
  "schedule.manage", // schedule entries and work orders: Owner/Admin
  "readiness.read", // readiness facts: Owner/Admin, or an Estimator with the readiness grant (the authorized PM)
  "readiness.sign", // site reviews: the same people as readiness.read (A11 adds the sign-off)
  "workorder.decide", // Crew accepts or declines its own work order; Owner/Admin on its behalf; the General contractor decides his own on a job the count rule lets him write (A36a E2, docs/plan/rooftec-app-plan.md:288)
  "permit.read", // the permit record on a job (1.4g): Owner/Admin and the Estimator role (the Project manager and Sales); the fee still needs cost.read
  "permit.record", // writing the permit record (1.4g): Owner/Admin now; the General contractor joins with A14. "No permit needed" is Owner/Admin only, always
  "material.read", // material orders, pick lists and receipts (A11): Owner/Admin, or an Estimator with the internal-cost grant; prices still need cost.read
  "material.manage", // material orders, events, reorders, supplier costs and suppliers (A11): Owner/Admin
  "closeout.read", // the closeout page, certificate and warranty documents (A12a): the closeout area, Owner/Admin and the General contractor full, Sales and the Project manager read (access table)
  "closeout.manage", // closeout flags, the certificate, warranty and callbacks (A12a): the closeout area at Full, Owner/Admin and the General contractor
  // A14 (plan 1.4a, 1.4b): the roles and the permission store.
  "lead.create", // creating a lead (2026-11-16 "sales may create leads"): Owner/Admin, Sales and the Project manager
  "delivery.handover", // handing over an approved quote or agreement: Owner/Admin, Sales and the Project manager; the version must be approved
  "estimate.void", // voiding a quote version: Owner/Admin (fixed lock)
  "changeorder.approve", // approving, returning, voiding or applying a change-order version: Owner/Admin (fixed lock)
  "amounts.read", // customer amounts: the estimate, quote, contract and change-order amounts and the customer rates
  "purchase.read", // purchase money: unit prices, line totals, supplier invoices, credits and payments, rebates (the General contractor sees them)
  "cost.record", // recording a job cost entry on the Costs tab: Owner/Admin and the General contractor
  "permit.fee", // the permit fee and card fee (plan 1.4g, W46): Owner/Admin, the General contractor, Sales with "Sees internal costs"; never the Project manager
  "sitereview.record", // recording a site review: Owner/Admin, the Project manager, the General contractor and a member with the readiness grant
  "crew.rate", // one crew record's rate override: read and change; never pay-to or terms (Owner/Admin, the General contractor)
  "closeout.paperwork", // paperwork completion and the certificate and warranty documents: Owner/Admin
  "job.close", // closing a job: Owner/Admin (fixed lock)
  "job.assign", // assigning a person to a job: Owner/Admin and the Project manager (fixed lock; the record is A15)
  "payment.take", // sending a pay link, taking a card: Owner/Admin only (fixed lock; A34, A38b)
  "permission.manage", // a role's rights and one person's added permissions: Owner/Admin (fixed lock)
  "job.balance", // A15: a job's balance as one word (Paid, Outstanding or Not paid, Unknown) and the payment schedule's amounts where the role may read them: every office role, never Crew
  "schedule.read", // A15: the payment schedule's deposit and installment amounts: the Owner, an Admin, the Project manager; Sales on their own jobs (job-scope.ts); a stored change applies
  "commission.read", // A15b: commission lines: the Owner or an Admin read all, Sales their own (fixed lock; never the Project manager or the General contractor)
  "commission.manage", // A15b: approve a line, mark it paid out, the two rates, a job's lead type: Owner/Admin (fixed lock)
  "city.read", // A15c: the City's permit facts and parcel sites (number, type, status, dates, tag, description, address, outline): Owner/Admin, the Project manager, Sales, the General contractor
  "city.owner", // A15c: owner names on record and the owner-occupied status: Owner/Admin, the Project manager, Sales; never the General contractor or Crew
  "city.private", // A15c: an owner's mailing address and a permit's contractor name: Owner/Admin only (fixed lock)
  "city.refresh", // A15c: refresh a City store, upload a City export, change a permit tag: Owner/Admin only (fixed lock)
  "customer.read", // A45: the customer list and one customer's panel: Owner/Admin, the Project manager, the General contractor (read only); Sales on their own jobs (job-scoped in server/customers.ts). Never Crew
  "customer.manage", // A45: clear a customer's stop, merge and undo a merge: Owner/Admin only. In no area and no extra, so no stored permission opens it
  "customer.stop", // A45: record a customer's stop on a channel (it only restricts contact, and never touches consent): Owner/Admin, the Project manager and Sales on their own-job customers (the handler also needs customer.read); never the General contractor or Crew
  "tools.notes", // A21: a member's own notes on the Tools page: every role but Crew (the Tools area; the rows are the member's own)
  "tools.tasks", // A21: a member's own tasks and saved lists on the Tools page: every role but Crew
  // A22: the Calendar and its bookings.
  "calendar.read", // A22: the Calendar feed, the booking list: the Tools area's read (every role but Crew)
  "calendar.write", // A22: add and change a Calendar event, the Tools area's full; the General contractor adds install, delivery and closeout only (the route holds calendar.office back from him)
  "calendar.office", // A22: inspection and office events: the Project manager and Sales (an extra on top of calendar.write)
  "booking.decide", // A22: accept, decline, reschedule and match a booking request, and copy the booking contact: the Project manager and Sales (the people who hold lead.create)
  "booking.settings", // A22: the booking availability and the booking contact: Owner/Admin only. In no area and no extra, so no stored permission opens it
  // A23: the Activity and Website tabs.
  "activity.read", // A23: the Activity feed and the needs-attention queue: the Tools area's read (every role but Crew); each row is filtered by role and amounts need payment.read
  "website.read", // A23: the Website tab (inquiry counts and list, visit figures): the Tools area's read; the inquiry's address and notes need lead.create
  "index.read", // A47: the Index lists (the `index` area's read): Owner/Admin, the Project manager and Sales (their own jobs, job-scoped in the lists), the General contractor read only; never Crew
  "index.export", // A47: "this list as CSV": Owner/Admin only. In no area and no extra, so no stored permission opens it (the Project manager's export is open for Carson)
  "index.manage", // A47: delete a retired job, restore a deleted one, delete for good, the Deleted tab: Owner/Admin only. In no area and no extra, like customer.manage
  // A30 (2026-12-10, docs/briefs/a30-measure-engine.md decision 5):
  "inspection.record", // checklist answers and findings (plan row :283, "change a measurement or a finding"): Measure's Full: Owner/Admin, Sales, the Project manager; the General contractor reads only
  "waste.set", // the job's order waste (plan row :287, "waste for the order is entered on Materials"): Materials' Full: Owner/Admin and the General contractor (the "count" rule)
  "hidden.report", // a hidden condition found under the roof (plan row :283): Owner/Admin, and the General contractor on a job assigned to him (the "assigned" rule)
  // Roof Layer Studio intake, draft 1 (2026-12-10, docs/briefs/studio-intake-draft1.md):
  "studio.import", // previewing and saving a Roof Layer Studio project file on a job: Owner/Admin only. In no area and no extra, so no stored permission opens it (confirming a line is measurement.write)
  // A36b (docs/briefs/a36b-change-orders.md): the change request, the General contractor's scope, quantities and costs of a change, with no price.
  "change.request", // submitting a change request on a job with an executed agreement: Owner/Admin and the General contractor (the route holds him to the count rule). In no area and no extra for anyone else, so no stored permission opens it for Sales, the Project manager or Crew
] as const;

export type Action = (typeof ACTIONS)[number];

/** What each access-table area opens, as actions: the read ones and the full ones. An area with none is not built yet (the matrix test lists it). */
export const AREA_ACTIONS: Readonly<Record<string, { read: readonly Action[]; full: readonly Action[] }>> = {
  pipeline: { read: ["project.read"], full: ["project.manage"] },
  leads: { read: [], full: ["lead.create"] },
  maps: { read: ["property.read", "storm.read"], full: [] },
  canvass: { read: ["canvass.read"], full: ["canvass.record"] },
  measure: { read: ["measurement.read"], full: ["measurement.write", "inspection.record"] }, // A30: inspection.record (plan row :283, 2026-12-10)
  quote: { read: ["estimate.read"], full: ["estimate.prepare", "delivery.handover"] },
  cost: { read: ["purchase.read"], full: ["cost.record"] },
  margin: { read: ["cost.read", "rates.read"], full: [] },
  amounts: { read: ["amounts.read"], full: [] },
  agreement: { read: ["agreement.read"], full: [] },
  payments: { read: ["payment.read"], full: [] },
  paymentSchedule: { read: ["schedule.read"], full: [] },
  materials: { read: ["material.read"], full: ["material.manage", "waste.set"] }, // A30: waste.set (plan row :287, 2026-12-10)
  production: { read: ["permit.read"], full: ["schedule.manage", "sitereview.record"] },
  closeout: { read: ["closeout.read"], full: ["closeout.manage"] },
  pricebook: { read: ["pricebook.read"], full: ["pricebook.manage", "pricebook.price"] },
  permitRecord: { read: ["permit.read"], full: ["permit.record"] },
  cityPermitFacts: { read: ["city.read"], full: [] },
  cityOwnerNames: { read: ["city.owner"], full: [] },
  // A45: reads only. Clearing a stop and merging (customer.manage) are not behind the area's Full; recording a stop (customer.stop) is a role default below.
  customers: { read: ["customer.read"], full: [] },
  tools: { read: ["calendar.read", "activity.read", "website.read"], full: ["tools.notes", "tools.tasks", "calendar.write"] },
  // A47: reads only. Export, delete, restore and delete for good (index.export, index.manage) are not behind the area's Full: Owner/Admin only.
  index: { read: ["index.read"], full: [] },
};

/** The areas an action belongs to, with the level it needs there: a person may use it when any of them covers it. */
const ACTION_REFS: ReadonlyMap<Action, ReadonlyArray<{ area: string; need: "read" | "full" }>> = (() => {
  const m = new Map<Action, Array<{ area: string; need: "read" | "full" }>>();
  for (const [area, { read, full }] of Object.entries(AREA_ACTIONS)) {
    for (const a of read) m.set(a, [...(m.get(a) ?? []), { area, need: "read" }]);
    for (const a of full) m.set(a, [...(m.get(a) ?? []), { area, need: "full" }]);
  }
  return m;
})();

/** Answers that carry a customer amount: refused unless the person's Customer amounts level is at least Read (the General contractor sees none). */
export const AMOUNT_BEARING: ReadonlySet<Action> = new Set<Action>(["estimate.read", "agreement.read"]);

/**
 * Role defaults that are not an access-table area: what a role does by being that role. The Project manager is the authorized PM
 * (readiness, plan 1.4b) and assigns jobs and crew; the General contractor assigns crew, reads the company's photos (the visual record)
 * and his own crew's rate override, and sees the permit fee, a job cost; every office role reads sources and evidence.
 */
const EXTRAS: Readonly<Record<Role, readonly Action[]>> = {
  project_manager: ["company.read", "source.read", "evidence.read", "evidence.append", "readiness.read", "readiness.sign", "sitereview.record", "crew.assign", "job.balance", "customer.stop", "calendar.office", "booking.decide"],
  // A15: Sales read every open job (2026-11-16: "without amounts on a job that is not their own") and every office role reads a job's balance word (job.balance); the amounts of a job that is not theirs are left out by the server (job-scope.ts).
  estimator: ["company.read", "source.read", "evidence.read", "evidence.append", "project.read", "job.balance", "schedule.read", "customer.read", "customer.stop", "index.read", "calendar.office", "booking.decide"],
  // A15: photos and the readiness sign-off follow his assignment; the route and the database refuse them on any other job.
  general_contractor: ["company.read", "source.read", "evidence.read", "photo.read", "photo.upload", "readiness.read", "readiness.sign", "crew.assign", "crew.rate", "permit.fee", "job.balance", "pricebook.price", "hidden.report" /* A30: plan row :283, 2026-12-10; the route and the database hold it to a job assigned to him */, "workorder.decide" /* A36a E2: docs/plan/rooftec-app-plan.md:288; the route holds it to the count rule */, "change.request" /* A36b: the route holds it to the count rule, as workorder.decide */],
  owner_admin: [],
  crew: [],
};

/**
 * Cells the table gives but the server holds back until the task named builds a view that leaves money out ("absent, never zero").
 * Each is listed by the matrix test, and A51 fails while any remains. Only what the Owner or an Admin stores or adds opens one.
 */
export const WITHHELD: ReadonlyArray<{ role: Role; action: Action; until: string; why: string }> = [
  { role: "general_contractor", action: "pricebook.manage", until: "A43b", why: "no role-wide Full on the Pricebook (permissions.md): the General contractor changes a supplier price by the narrow right pricebook.price; adding a product and the full Suppliers tab (plan 1.4c) are held back until A43b and stay an open item for Carson, so the table's \"do\" is not claimed as Full" },
  { role: "estimator", action: "property.manage", until: "A41", why: "the table gives Sales and the Project manager Maps \"do\", but the property writes (location, roof history and its sources) are not granted: they need the property edit screens with their source lines, and the Owner decides the scope. Maps shows Full from the cell only" },
  { role: "project_manager", action: "property.manage", until: "A41", why: "same as Sales: Maps \"do\" is not backed by the property writes yet" },
];

/** The role's default actions: the table's cells at their default level, the extras, minus what is withheld. */
function defaultsOf(role: Role): ReadonlySet<Action> {
  const out = new Set<Action>();
  if (role === "owner_admin") return new Set<Action>(ACTIONS);
  if (role === "crew") return new Set<Action>(["company.read", "evidence.append", "job.read", "photo.upload", "workorder.decide"]);
  for (const [area, { read, full }] of Object.entries(AREA_ACTIONS)) {
    const level = effectiveLevel(role, area);
    if (covers(level, "read")) for (const a of read) out.add(a);
    if (covers(level, "full")) for (const a of full) out.add(a);
  }
  for (const a of EXTRAS[role]) out.add(a);
  for (const w of WITHHELD) if (w.role === role) out.delete(w.action);
  // A15: the quote and agreement reads are open to the roles the table gives them; the server leaves the customer amounts out of the answer
  // unless the job's scope or the person's Customer amounts permission allows them (job-scope.ts, stripAmounts).
  return out;
}

const DEFAULTS: Record<Role, ReadonlySet<Action>> = {
  owner_admin: defaultsOf("owner_admin"),
  project_manager: defaultsOf("project_manager"),
  estimator: defaultsOf("estimator"),
  general_contractor: defaultsOf("general_contractor"),
  crew: defaultsOf("crew"),
};

/** The role's default actions, before any stored change or grant (the matrix test reads this). */
export const roleDefaults = (role: Role): ReadonlySet<Action> => DEFAULTS[role];

/**
 * What the three named grants add (D8), by the roles that can hold them (the database refuses a grant anywhere else):
 * "Sees internal costs" (Sales and the Project manager), "May confirm roof history" and "May sign readiness" (the authorized PM).
 * The Project manager never sees the permit fee, with the grant or without it (plan 1.4g, W46).
 */
const GRANTS: ReadonlyArray<{ grant: "internalCostGrant" | "historyConfirmGrant" | "readinessGrant"; roles: readonly Role[]; actions: readonly Action[] }> = [
  { grant: "internalCostGrant", roles: ["estimator", "project_manager"], actions: ["cost.read", "rates.read", "material.read", "purchase.read"] },
  { grant: "internalCostGrant", roles: ["estimator"], actions: ["permit.fee"] },
  { grant: "historyConfirmGrant", roles: ["estimator", "project_manager", "general_contractor"], actions: ["history.confirm"] },
  { grant: "readinessGrant", roles: ["estimator", "general_contractor"], actions: ["readiness.read", "readiness.sign", "sitereview.record"] },
];

const grantAllows = (actor: Actor, action: Action): boolean =>
  GRANTS.some((g) => g.roles.includes(actor.role) && actor[g.grant] === true && g.actions.includes(action));

const validAdded = (actor: Actor, area: string): "read" | "full" | undefined => {
  const level = actor.stored?.added?.[area];
  return level && storeAllows(actor.role, area, level, { internalCostGrant: actor.internalCostGrant }) ? level : undefined;
};
const validChange = (actor: Actor, area: string): Level | undefined => {
  const level = actor.stored?.roleChanges?.[area];
  return level && storeAllows(actor.role, area, level) ? level : undefined;
};

/**
 * May this actor do this? The fixed locks answer first, from the roles each lock names and nothing else. Crew has no stored change at
 * all (its work is the crew phone, FX02). For the other roles: a grant or an added permission, then the stored change to the role,
 * then the default.
 */
export function can(actor: Actor, action: Action): boolean {
  if (actor.role === "owner_admin") return true;
  const locked = lockedRoles(action);
  if (locked) return locked.includes(actor.role);
  if (actor.role === "crew") return DEFAULTS.crew.has(action);
  if (grantAllows(actor, action)) return true;
  const withheld = WITHHELD.some((w) => w.role === actor.role && w.action === action);
  let storedDeny = false;
  for (const r of ACTION_REFS.get(action) ?? []) {
    const added = validAdded(actor, r.area);
    if (added && covers(added, r.need)) return true;
    const changed = validChange(actor, r.area);
    if (changed !== undefined) {
      if (covers(changed, r.need)) return true;
      // A stored level that only repeats what the role holds there takes nothing away. The table's cell can say "do" for an action the store never lets
      // the role hold as a whole-role Full (the General contractor's Pricebook reads Read, his price writes are a narrow right): storing that highest
      // level (Read) is no denial. A level below it, or an action the cell never gave the role, still is.
      if (!(covers(defaultLevel(actor.role, r.area), r.need) && covers(changed, storeMax(actor.role, r.area)))) storedDeny = true;
    } else if (!withheld && covers(defaultLevel(actor.role, r.area), r.need)) return true;
  }
  return EXTRAS[actor.role].includes(action) && !storedDeny;
}

/**
 * Whether the person sees the commission basis (the job's profit that closing hands to the commission record, and the working of a line).
 * The commission area is a fixed lock: the Owner or an Admin read all, Sales read their own lines (without a profit figure), a Project
 * manager and a General contractor never (rows W36, W54). No grant, no cost.read and no stored change opens it. The basis (profit) is the
 * Owner's and an Admin's alone.
 */
export const canSeeCommission = (actor: Actor): boolean => actor.role === "owner_admin";

/** Every locked action and the roles it names, for the lock test and the Settings pane. */
export const LOCKED_ACTIONS: ReadonlyArray<{ action: Action; allowed: readonly Role[] }> = FIXED_LOCKS.flatMap((l) =>
  l.actions.map((a) => ({ action: a as Action, allowed: l.allowed })),
);

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  /** Further fields for the error's JSON body, beside error and message (for example a 409's current head). */
  readonly extra: Readonly<Record<string, unknown>>;
  constructor(status: number, code: string, message: string, extra: Readonly<Record<string, unknown>> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/**
 * Whether the person may do the job writes behind project.manage (log a call, book a visit): the Pipeline's Full cell, except the General
 * contractor, whom the server refuses every one of them but a stage move (job-scope.ts). One answer for the job's `may` (projects.ts mayOnJob)
 * and for GET /api/me/access, so the New menu's Log a contact never reads a role name.
 */
export function mayManageJobs(actor: Actor): boolean {
  return can(actor, "project.manage") && actor.role !== "general_contractor";
}

/**
 * Carson, 2026-12-10 (A29 question 1: "yes"): Sales log calls, book and change visits and record outcomes on a job that is their own
 * (sold_by or accountable, isOwnJob). The holders of project.manage keep every job; the General contractor stays refused. The job's flags
 * (projects.ts mayOnJob), the six routes behind them and the New menu's Log a contact (permissions.ts, own = true: "some job") all ask this.
 */
export function mayWorkContacts(actor: Actor, own: boolean): boolean {
  return mayManageJobs(actor) || (actor.role === "estimator" && own && can(actor, "project.read"));
}

/**
 * Carson, 2026-12-10 (A29/A30 question 4: "yes"): the Project manager lists the photos of every job and Sales those of a job that is their
 * own, to link them to inspection records. Reading the list only: no upload, no original (photo.read, the Owner's and the General
 * contractor's, still decides who opens a file). GET /projects/:id/photos and the overview's canListPhotos ask this.
 */
export function mayListPhotos(actor: Actor, own: boolean): boolean {
  if (can(actor, "photo.read")) return true;
  return can(actor, "project.read") && (actor.role === "project_manager" || (actor.role === "estimator" && own));
}

/** Throws 401 without a session's actor and 403 when the role lacks the action. */
export function authorize(actor: Actor | null, action: Action): Actor {
  if (!actor) throw new HttpError(401, "unauthenticated", "Sign in first.");
  if (!can(actor, action)) throw new HttpError(403, "forbidden", "Your role does not allow this.");
  return actor;
}

/**
 * A32: customer paper (a quote, an agreement, its notice and execution record, a change order, an invoice, a receipt, a credit memo) is not
 * opened by the General contractor unless the Owner or an Admin adds the permission (plan 1.4, question 34: "Jaran does not see, unless the
 * Owner or an Admin adds it"). Two groups, each lifted by its own stored grant, read through can(): the quote, agreement and change-order papers
 * by Customer amounts (Read), the invoice, receipt and credit memo by Payments (Read). Called by the list and by the paper routes.
 */
export type CustomerPaperGroup = "amounts" | "payment";
export const refusesCustomerPaper = (actor: Actor, group: CustomerPaperGroup): boolean =>
  actor.role === "general_contractor" && !can(actor, group === "payment" ? "payment.read" : "amounts.read");
export function refuseCustomerPaper(actor: Actor, group: CustomerPaperGroup): void {
  if (refusesCustomerPaper(actor, group)) throw new HttpError(403, "forbidden", "Customer papers are not opened by a General contractor unless the Owner or an Admin adds the permission.");
}
