import { ACCESS_TABLE } from "./access.generated";

export { ACCESS_TABLE };

// Who may do what, as data (plan 1.4, A14). Pure: no I/O. server/authorize.ts turns these cells into actions and reads the
// stored changes; the database mirrors the same lists in permission_cell_ok() (migration 038), and tests/unit/access.test.ts
// compares the two over every role, area and level.
//
// The order that answers "may this person do this" is fixed (plan 1.4a): the fixed locks first, written below; then the
// permissions added for the person; then the stored changes to the role; then the role's default from the design's access table.

export const MEMBER_ROLES = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** The names the people see. The stored value `estimator` is Sales; `owner_admin` is the Owner or an Admin (is_owner marks the Owner). */
export const ROLE_NAMES: Record<MemberRole, string> = {
  owner_admin: "Owner/Admin",
  project_manager: "Project manager",
  estimator: "Sales",
  general_contractor: "General contractor",
  crew: "Crew",
};

/** The word on a person's profile: "Owner" for the marked Owner/Admin, "Admin" for any other. */
export function roleLabel(role: MemberRole, isOwner: boolean): string {
  return role === "owner_admin" ? (isOwner ? "Owner" : "Admin") : ROLE_NAMES[role];
}

/** The design's cell words: do, read, own (own jobs; the Project manager's own is every job), word (a word, never an amount), none. */
export type CellWord = "do" | "read" | "own" | "word" | "none";
/** What a stored change or an added permission says: none, read or full. */
export type Level = "none" | "read" | "full";

export interface AccessArea {
  area: string;
  label: string;
  owner: CellWord;
  sales: CellWord;
  gc: CellWord;
  pm: CellWord;
}

/**
 * Areas the design table does not list, from Carson's rounds 6 to 27 (2026-11-17 and 2026-11-18), each with its dated line in
 * docs/spec/permissions.md. Cells follow those lines; a cell with an owner of "do" and every other role "none" is a fixed lock below.
 */
export const EXTRA_AREAS: readonly AccessArea[] = [
  { area: "paymentSchedule", label: "Payment schedule amounts on a quote, agreement or contract", owner: "do", sales: "own", gc: "none", pm: "read" },
  { area: "takePayment", label: "Taking money: a pay link, a card, recording a payment", owner: "do", sales: "none", gc: "none", pm: "none" },
  { area: "cityPermitFacts", label: "The City's permit facts", owner: "do", sales: "read", gc: "read", pm: "read" },
  { area: "cityOwnerNames", label: "Owner names on record", owner: "do", sales: "read", gc: "none", pm: "read" },
  { area: "cityMailingContractor", label: "An owner's mailing address and a permit's contractor name", owner: "do", sales: "none", gc: "none", pm: "none" },
  { area: "cityRefresh", label: "Refresh, upload and tag change of the City's records", owner: "do", sales: "none", gc: "none", pm: "none" },
  { area: "permitRecord", label: "The permit record on a job: write and lookup", owner: "do", sales: "read", gc: "do", pm: "read" },
  { area: "words", label: "Words: change a word, approve a paperwork version", owner: "do", sales: "none", gc: "none", pm: "none" },
];

export const ACCESS_AREAS: readonly AccessArea[] = [...ACCESS_TABLE, ...EXTRA_AREAS];
export const AREA_IDS: readonly string[] = ACCESS_AREAS.map((a) => a.area);

/** The role's cell on an area. Crew has no column in the design: its work is the crew phone, which no stored change reaches. */
export function areaCell(role: MemberRole, area: string): CellWord {
  const a = ACCESS_AREAS.find((x) => x.area === area);
  if (!a || role === "crew") return "none";
  return { owner_admin: a.owner, project_manager: a.pm, estimator: a.sales, general_contractor: a.gc }[role];
}

/**
 * The level a cell gives before any stored change: do is full, read is read. Own is the person's own jobs for Sales and every job for
 * the Project manager (plan 1.4b); for Sales it gives no level here: Sales read every open job through the role's extras (project.read in
 * server/authorize.ts), and the money on a job they did not sell is left out by the server (isOwnJob, mayReadJobAmounts; A15).
 */
export function cellLevel(role: MemberRole, cell: CellWord): Level {
  if (cell === "do") return "full";
  if (cell === "read") return "read";
  if (cell === "own") return role === "project_manager" || role === "owner_admin" ? "full" : "none";
  return "none";
}

export const LEVEL_RANK: Record<Level, number> = { none: 0, read: 1, full: 2 };
export const covers = (have: Level, need: Level): boolean => LEVEL_RANK[have] >= LEVEL_RANK[need];

/**
 * What may be stored for an area (plan 1.4a): which roles a change or an added permission may name, and the highest level. An area
 * missing from this list is behind a fixed lock: nothing stored changes it for anyone. Payments, customer amounts and margin open to
 * Read at most, because recording a payment and approving a price are locked; the City's owner names never reach the General
 * contractor or Crew; the commission area keeps its cells (rows W36, W54).
 *
 * The store never claims a right the database refuses (A14 review round 1, fix 3). "fullRoles" names the roles the area may open to
 * Full: the database guards behind the area's full actions name those roles and no others (migrations 009, 014, 024, 026, 029, 030,
 * 032 as 037 rewrote them), so a stored Full for another role stops at Read. The guards do not read the store; where the plan wants a
 * per-person grant to widen a write, "grantFull" names the roles and the grant ("Sees internal costs": the pricebook's supplier
 * prices, plan 1.4c rule 3: you change only a price your role can see).
 */
const SALES_PM_GC = ["project_manager", "estimator", "general_contractor"] as const;
const SALES_PM = ["project_manager", "estimator"] as const;
export interface StoreRule {
  roles: readonly MemberRole[];
  /** The highest level the area takes at all. */
  max: "read" | "full";
  /** The roles that may hold Full; every other listed role stops at Read. Absent: every listed role (when max is full). */
  fullRoles?: readonly MemberRole[];
  /** Roles that may hold Full for one person only, with "Sees internal costs" (never as a role-wide change). */
  grantFull?: readonly MemberRole[];
}
export const STORE_RULES: Readonly<Record<string, StoreRule>> = {
  dashboard: { roles: SALES_PM_GC, max: "full" },
  pipeline: { roles: SALES_PM_GC, max: "full" },
  leads: { roles: SALES_PM_GC, max: "full" },
  maps: { roles: SALES_PM_GC, max: "full" },
  canvass: { roles: SALES_PM_GC, max: "full", fullRoles: SALES_PM },
  measure: { roles: SALES_PM_GC, max: "full" },
  quote: { roles: SALES_PM_GC, max: "full", fullRoles: SALES_PM },
  cost: { roles: SALES_PM_GC, max: "full", fullRoles: ["general_contractor"] },
  margin: { roles: SALES_PM_GC, max: "read" },
  amounts: { roles: SALES_PM_GC, max: "read" },
  agreement: { roles: SALES_PM_GC, max: "read" },
  payments: { roles: SALES_PM_GC, max: "read" },
  materials: { roles: SALES_PM_GC, max: "full", fullRoles: ["general_contractor"] },
  production: { roles: SALES_PM_GC, max: "full", fullRoles: ["general_contractor"] },
  closeout: { roles: SALES_PM_GC, max: "full", fullRoles: ["general_contractor"] },
  // Supplier prices: Sales and the Project manager write one only with "Sees internal costs" (one person, never a role-wide Full); the
  // General contractor changes a supplier price by the narrow right "pricebook.price" (A43), never a role-wide Full: his Pricebook reads Read, with "can do part of this".
  pricebook: { roles: SALES_PM_GC, max: "full", fullRoles: [], grantFull: SALES_PM },
  tools: { roles: SALES_PM_GC, max: "full" },
  teamhub: { roles: SALES_PM_GC, max: "full" },
  index: { roles: SALES_PM_GC, max: "full" },
  reports: { roles: SALES_PM_GC, max: "read" },
  customers: { roles: SALES_PM_GC, max: "full" },
  website: { roles: SALES_PM_GC, max: "full" },
  companies: { roles: SALES_PM_GC, max: "full" },
  paymentSchedule: { roles: SALES_PM_GC, max: "read" },
  cityPermitFacts: { roles: SALES_PM_GC, max: "read" },
  cityOwnerNames: { roles: ["project_manager", "estimator"], max: "read" },
  permitRecord: { roles: SALES_PM_GC, max: "full", fullRoles: ["general_contractor"] },
};

/** The highest level a stored change may give this role on this area ("none" when the area never takes the role). */
export function storeMax(role: MemberRole, area: string): Level {
  const rule = STORE_RULES[area];
  if (!rule || !rule.roles.includes(role)) return "none";
  if (rule.max === "read") return "read";
  return (rule.fullRoles ?? rule.roles).includes(role) ? "full" : "read";
}

/**
 * Whether a stored change or an added permission may say this level for this role on this area. Level none is a stored change only.
 * "internalCostGrant" is the person's grant, known only for one person (an added permission), never for a whole role.
 */
export function storeAllows(role: MemberRole, area: string, level: Level, opts: { internalCostGrant?: boolean } = {}): boolean {
  if (level === "none") return STORE_RULES[area]?.roles.includes(role) === true;
  if (LEVEL_RANK[level] <= LEVEL_RANK[storeMax(role, area)]) return true;
  const rule = STORE_RULES[area];
  return level === "full" && rule?.grantFull?.includes(role) === true && opts.internalCostGrant === true;
}

/**
 * The fixed locks (plan 1.4a). "allowed" are the only roles that may ever hold it: no stored change, added permission or grant
 * gives it to another role, and none takes it from them. Actions are server actions (authorize.ts checks every name exists);
 * areas are access-table areas. A lock with no route yet is built by the task named in "builtBy".
 */
export interface FixedLock {
  id: string;
  line: string;
  actions: readonly string[];
  areas: readonly string[];
  allowed: readonly MemberRole[];
  builtBy?: string;
}
const OWNER: readonly MemberRole[] = ["owner_admin"];
export const FIXED_LOCKS: readonly FixedLock[] = [
  { id: "quote-approve", line: "Approve or return a quote version: the Owner, an Admin or a Project manager", actions: ["estimate.approve"], areas: ["approve"], allowed: ["owner_admin", "project_manager"] },
  { id: "void-and-change-orders", line: "Void a quote version; approve, return, void or apply a change-order version: the Owner or an Admin", actions: ["estimate.void", "changeorder.approve"], areas: [], allowed: OWNER },
  { id: "final-price", line: "Type a final price on one quote (PRC-11, question 33): the Owner or an Admin", actions: ["estimate.price_final"], areas: [], allowed: OWNER },
  { id: "agreement-execution", line: "Execute or void an agreement; record a cancellation; override the order hold: the Owner or an Admin", actions: ["agreement.manage"], areas: [], allowed: OWNER },
  { id: "customer-money", line: "Record a customer payment, invoice, credit memo or refund; send a pay link; take a card: the Owner or an Admin only", actions: ["payment.manage", "payment.take"], areas: ["takePayment"], allowed: OWNER, builtBy: "A34, A38b" },
  { id: "close-a-job", line: "Close a job: the Owner or an Admin", actions: ["job.close"], areas: [], allowed: OWNER },
  { id: "assign-a-job", line: "Assign a person to a job: the Owner, an Admin or a Project manager", actions: ["job.assign"], areas: [], allowed: ["owner_admin", "project_manager"], builtBy: "A15" },
  { id: "people-and-permissions", line: "Change a role, add or remove a permission, invite, remove access, manage devices: the Owner or an Admin", actions: ["member.manage", "permission.manage"], areas: ["people", "viewAs"], allowed: OWNER },
  { id: "settings", line: "Change a setting or the revenue-totals switch: the Owner or an Admin", actions: ["company.configure"], areas: ["settings"], allowed: OWNER },
  { id: "export-everything", line: "Delete for good; export everything: the Owner or an Admin", actions: ["export.create"], areas: [], allowed: OWNER },
  { id: "commission", line: "Sales commission: the Owner or an Admin read all and Sales read their own; a Project manager and a General contractor never (rows W36, W54)", actions: ["commission.read"], areas: ["commission"], allowed: ["owner_admin", "estimator"] },
  { id: "commission-manage", line: "Approve a commission line, mark it paid out, set the two rates, change a job's lead type: the Owner or an Admin (rows W35, W51)", actions: ["commission.manage"], areas: [], allowed: OWNER },
  { id: "city-private", line: "An owner's mailing address and a permit's contractor name, and refreshing the City's records: the Owner or an Admin", actions: ["city.private", "city.refresh"], areas: ["cityMailingContractor", "cityRefresh"], allowed: OWNER },
  { id: "city-owner-names", line: "Owner names on record: never the General contractor or Crew", actions: [], areas: ["cityOwnerNames"], allowed: ["owner_admin", "project_manager", "estimator"] },
  { id: "service-areas", line: "Create, edit, set the default and delete a service area: the Owner or an Admin", actions: ["area.manage"], areas: [], allowed: OWNER, builtBy: "A60a" },
  { id: "words", line: "Change a word or approve a paperwork version: the Owner or an Admin", actions: [], areas: ["words"], allowed: OWNER, builtBy: "A39a" },
];

/** The roles that may ever hold a locked action, or undefined when the action is not locked. */
export function lockedRoles(action: string): readonly MemberRole[] | undefined {
  return FIXED_LOCKS.find((l) => l.actions.includes(action))?.allowed;
}

/**
 * What the role's default reads for an area when nothing is stored: the design's cell, then the level it gives. An area behind a
 * lock answers from the lock's roles alone.
 */
export function defaultLevel(role: MemberRole, area: string): Level {
  if (role === "owner_admin") return "full";
  return cellLevel(role, areaCell(role, area));
}

export interface StoredAccess {
  /** What Owner/Admin stored for the person's role, by area. */
  roleChanges?: Readonly<Record<string, Level>>;
  /** What Owner/Admin added for the person, by area (read or full). */
  added?: Readonly<Record<string, "read" | "full">>;
  /** The person's "Sees internal costs" grant: an added Full on a grant-only area (the pricebook) counts only while it is held. */
  internalCostGrant?: boolean;
}

/**
 * The level one area gives a person: an added permission, then a stored change to the role, then the default. A stored row the rules
 * refuse (a fixed lock, a role the area does not take, a level past the area's limit) is ignored here, so no row can open a lock
 * even if one reached the table by another road (the database refuses it on write too).
 */
export function effectiveLevel(role: MemberRole, area: string, stored: StoredAccess = {}): Level {
  if (role === "owner_admin") return "full";
  if (role === "crew") return "none";
  const added = stored.added?.[area];
  if (added && storeAllows(role, area, added, { internalCostGrant: stored.internalCostGrant })) return added;
  const changed = stored.roleChanges?.[area];
  if (changed && storeAllows(role, area, changed)) return changed;
  return defaultLevel(role, area);
}

// ---------- A15: own jobs, assigned jobs and money by role (plan 1.4, 1.4a) ----------

/** The one line a General contractor reads when a job is not his (plan 1.4a). The database says the same (migration 042). */
export const JOB_NOT_ASSIGNED = "This job is not assigned to you.";

/**
 * The job-scope rule for a General contractor's Materials, Production and Closeout writes (Carson, 2026-11-17, question E14): with one
 * General contractor in the company the work covers every job; with two or more, each covers only the jobs assigned to him. The count
 * is of members who hold the General contractor role now (a removed member is not counted). Photos and the readiness sign-off follow the
 * assignment whatever the count (`gcMayWriteAssigned`).
 */
export function gcMayWriteJob(input: { generalContractors: number; assignedToActor: boolean }): boolean {
  return input.generalContractors < 2 || input.assignedToActor;
}

/** Photos and the readiness sign-off: only on a job assigned to him, with one General contractor or many. */
export function gcMayWriteAssigned(input: { assignedToActor: boolean }): boolean {
  return input.assignedToActor;
}

/** Who may assign a job's General contractor: the Owner, an Admin or a Project manager, and nobody else (a fixed lock). */
export const mayAssignJob = (role: MemberRole): boolean => role === "owner_admin" || role === "project_manager";

/** Own job for Sales: a job they sold or are accountable for. The Owner, an Admin and the Project manager reach every job. */
export function isOwnJob(role: MemberRole, userId: string, job: { soldBy: string | null; accountableUserId: string | null }): boolean {
  if (role === "owner_admin" || role === "project_manager") return true;
  if (role !== "estimator") return false;
  return job.soldBy === userId || job.accountableUserId === userId;
}

/**
 * The customer amounts (estimate, quote, contract and change-order amounts, customer rates) on one job: the Owner and an Admin always;
 * the Project manager on every job; Sales on their own jobs; the General contractor only when the Owner or an Admin added "Customer
 * amounts" for him (a stored permission); Crew never. The Project manager reads them by default and loses them with a stored "none".
 */
export function mayReadJobAmounts(role: MemberRole, own: boolean, amountsPermitted: boolean, amountsRemoved = false): boolean {
  if (role === "owner_admin") return true;
  if (role === "crew") return false;
  // `amountsPermitted` is what can() says for amounts.read (the role's default with any stored change or added permission applied); a stored
  // "none" for Customer amounts (`amountsRemoved`) takes the amounts from Sales on their own jobs too (permissions.md, 1.4).
  if (role === "estimator") return (own && !amountsRemoved) || amountsPermitted;
  return amountsPermitted; // the General contractor (only with the permission) and the Project manager (by default, until it is removed)
}

/** The deposit and installment amounts (the payment schedule): whoever the schedule area permits, and Sales only on their own jobs (default: the Owner, an Admin, the Project manager on every job, Sales on their own jobs). */
export function mayReadScheduleAmounts(role: MemberRole, own: boolean, permitted = true): boolean {
  if (role === "crew") return false;
  // `permitted` is what can() says for the schedule area: the role's default, with any stored change or added permission applied.
  return permitted && (role !== "estimator" || own);
}

/** The ledger, received payments, receipts, invoices, credit memos and the outstanding amount: the Owner and an Admin only. */
export const mayReadPaymentMoney = (role: MemberRole): boolean => role === "owner_admin";

/** A job's money state as a word, never an amount. Sales and the Project manager read "Outstanding"; the General contractor reads "Not paid". */
export type BalanceState = "paid" | "outstanding" | "unknown";
export function balanceWord(role: MemberRole, state: BalanceState): "Paid" | "Outstanding" | "Not paid" | "Unknown" {
  if (state === "paid") return "Paid";
  if (state === "unknown") return "Unknown";
  return role === "general_contractor" ? "Not paid" : "Outstanding";
}
