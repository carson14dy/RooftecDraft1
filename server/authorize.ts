/**
 * API authorization: the first layer (permissions.md, invariant 1). Row-level security is the second.
 * Pure: the actor comes from the session's membership, read fresh on every request, so a role change
 * applies at the next authenticated action (FX02).
 */

export type Role = "owner_admin" | "estimator" | "crew";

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
}

export const ACTIONS = [
  "company.read",
  "company.configure",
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
  "estimate.approve", // approving, returning or voiding a quote version (Dec. 15): Owner/Admin
  "estimate.accept", // recording a customer's acceptance with its evidence (T12, before T13's signing): Owner/Admin
  "cost.read", // internal costs: labor amounts, supplier prices, materials, D, overhead, margin and the floor
  "pricebook.read", // the pricebook's products and price states; prices only with cost.read
  "pricebook.manage", // products and manual prices: Owner/Admin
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
  "workorder.decide", // Crew accepts or declines its own work order; Owner/Admin on its behalf
  "permit.read", // the permit record on a job (1.4g): Owner/Admin and the Estimator role (the Project manager and Sales); the fee still needs cost.read
  "permit.record", // writing the permit record (1.4g): Owner/Admin now; the General contractor joins with A14. "No permit needed" is Owner/Admin only, always
  "material.read", // material orders, pick lists and receipts (A11): Owner/Admin, or an Estimator with the internal-cost grant; prices still need cost.read
  "material.manage", // material orders, events, reorders, supplier costs and suppliers (A11): Owner/Admin
  "closeout.read", // the closeout page, certificate and warranty documents (A12a): Owner/Admin
  "closeout.manage", // closeout flags, the certificate, warranty and callbacks (A12a): Owner/Admin
] as const;

export type Action = (typeof ACTIONS)[number];

/**
 * The starting matrix. Owner/Admin and Crew arrive in Stage B. The Estimator (Stage C, P03) edits measurements
 * and prepares draft quotes and quote versions (T12), approves, types a final price or accepts nothing (Dec. 15),
 * and sees internal costs or confirms roof-history conflicts only through an explicit grant (Dec. 9, D8).
 */
const MATRIX: Record<Role, ReadonlySet<Action>> = {
  owner_admin: new Set<Action>(ACTIONS),
  estimator: new Set<Action>([
    "company.read",
    "source.read",
    "evidence.read",
    "evidence.append",
    "property.read",
    "measurement.read",
    "measurement.write",
    "estimate.read",
    "estimate.prepare",
    "pricebook.read",
    "agreement.read",
    "storm.read",
    "canvass.read",
    "canvass.record",
    "permit.read",
  ]),
  // Crew: assigned work, with photos (permissions.md). Which job and which photo is checked in the route.
  crew: new Set<Action>(["company.read", "evidence.append", "job.read", "photo.upload", "workorder.decide"]),
};

/** What an Estimator's grants add (D8). A grant on any other role adds nothing; the database refuses one anyway. */
const ESTIMATOR_GRANTS: ReadonlyArray<{ grant: "internalCostGrant" | "historyConfirmGrant" | "readinessGrant"; actions: readonly Action[] }> = [
  { grant: "internalCostGrant", actions: ["cost.read", "rates.read", "material.read"] },
  { grant: "historyConfirmGrant", actions: ["history.confirm"] },
  { grant: "readinessGrant", actions: ["readiness.read", "readiness.sign"] },
];

/** The role's matrix plus, for an Estimator only, what its grants add. */
export function can(actor: Actor, action: Action): boolean {
  if (MATRIX[actor.role].has(action)) return true;
  if (actor.role !== "estimator") return false;
  return ESTIMATOR_GRANTS.some((g) => actor[g.grant] === true && g.actions.includes(action));
}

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

/** Throws 401 without a session's actor and 403 when the role lacks the action. */
export function authorize(actor: Actor | null, action: Action): Actor {
  if (!actor) throw new HttpError(401, "unauthenticated", "Sign in first.");
  if (!can(actor, action)) throw new HttpError(403, "forbidden", "Your role does not allow this.");
  return actor;
}
