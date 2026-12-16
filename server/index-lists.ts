import { balanceWord, type BalanceState, formatDollars, INSTALLMENT_KINDS, isOwnJob, mayReadJobAmounts, STEP_LABELS, formatJobNumber, toCsvRow } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { memberNames } from "./agreements";
import { type Actor, can, HttpError, refusesCustomerPaper } from "./authorize";
import { ISO_US } from "./clocks";
import { customerList } from "./customers";
import { heldBack, type ListedKind } from "./document-rows";
import { RESTORE_WINDOW_DAYS } from "./index-delete";
import { mayOpenProjectFile } from "./job-documents";
import { loadLedgerIfKnown } from "./payment-ledger";
import { changedLabel, loadLeadSources, SOURCE_JOIN_SQL, SOURCE_KEY_SQL } from "./lead-sources";
import { stepsOf } from "./steps";
import type { BinaryHandler } from "./buildings/routes";
import type { Route } from "./tools/common";

/**
 * The Index's lists and "this list as CSV" (A47, T2). Columns follow app/ui/legacy/Index.logic.ts. Each role reads what it may:
 *  - the Owner and Admins every tab; the Project manager every job; Sales their own jobs (sold or accountable), and no invoice, receipt or
 *    credit memo; the General contractor every tab but Deleted, no amount, and only documents without a customer amount;
 *  - the Deleted tab and the CSV are the Owner's and Admins' (index.manage, index.export);
 *  - a deleted job appears only on the Deleted tab; the Archive is retired and not deleted.
 * A row carries what the page needs to open it: `href` (the download or read route) and `canOpen` (whether this role passes that route's check). A
 * document the role cannot open and that is no stored job file is not listed (a certificate or warranty for anyone without closeout.read); the other
 * rows are listed flat, `canOpen` false and `href` null. Customers come from A45's own scoped list (customerList), merged-away contacts folded in.
 * Unknown stays unknown: a missing value is null (an empty CSV cell), never 0. Nothing here writes.
 */

export const TABS = ["jobs", "customers", "properties", "documents", "photos", "warranties", "archive", "deleted"] as const;
export type Tab = (typeof TABS)[number];

interface Column {
  key: string;
  label: string;
}
interface Listing {
  columns: Column[];
  rows: Record<string, string | number | boolean | null>[];
  /** True when at least one row's amount was left out for this role. */
  amountsWithheld?: boolean;
  /** Photos only: whether this role may open an original at all (A28's canOpenPhotos). */
  canOpenPhotos?: boolean;
}

const COLUMNS: Record<Tab, Column[]> = {
  jobs: [
    { key: "jobNumber", label: "P-number" },
    { key: "address", label: "Address" },
    { key: "customer", label: "Customer" },
    { key: "step", label: "Step" },
    { key: "accountable", label: "Accountable" },
    { key: "lastWorked", label: "Last worked" },
    { key: "source", label: "Source" },
    { key: "contract", label: "Contract" },
    { key: "balance", label: "Balance" },
  ],
  customers: [
    { key: "name", label: "Customer" },
    { key: "jobs", label: "Jobs" },
    { key: "jobCount", label: "Number of jobs" },
    { key: "id", label: "Customer id" },
  ],
  properties: [
    { key: "address", label: "Address" },
    { key: "location", label: "Location" },
    { key: "jobs", label: "Jobs" },
    { key: "jobCount", label: "Number of jobs" },
  ],
  documents: [
    { key: "kind", label: "Kind" },
    { key: "jobNumber", label: "P-number" },
    { key: "version", label: "Version" },
    { key: "date", label: "Date" },
    { key: "fingerprint", label: "Fingerprint" },
    { key: "id", label: "Document id" },
  ],
  photos: [
    { key: "jobNumber", label: "P-number" },
    { key: "address", label: "Address" },
    { key: "stage", label: "Stage" },
    { key: "state", label: "State" },
    { key: "capturedAt", label: "Captured" },
    { key: "id", label: "Photo id" },
  ],
  warranties: [
    { key: "jobNumber", label: "P-number" },
    { key: "address", label: "Address" },
    { key: "product", label: "Product" },
    { key: "color", label: "Color" },
    { key: "startsOn", label: "Starts" },
    { key: "laborYears", label: "Labor warranty years" },
    { key: "registrationNumber", label: "Registration number" },
    { key: "recordedAt", label: "Recorded" },
    { key: "id", label: "Record id" },
  ],
  archive: [
    { key: "jobNumber", label: "P-number" },
    { key: "address", label: "Address" },
    { key: "customer", label: "Customer" },
    { key: "reason", label: "Why retired" },
    { key: "retiredAt", label: "Retired" },
  ],
  deleted: [
    { key: "jobNumber", label: "Record" },
    { key: "what", label: "What it was" },
    { key: "deletedBy", label: "Deleted by" },
    { key: "deletedAt", label: "When" },
    { key: "restorableUntil", label: "Restorable until" },
  ],
};

/** The job a row of a tab belongs to is the actor's to read: Sales their own (sold or accountable), the others every job. Parameters: $1 user, $2 Sales, $3 membership. */
const SCOPE = "(not $2::boolean or p.sold_by = $1 or p.accountable_user_id = $1)";
/** `ex` leaves the sample jobs out (the CSV, unless includeSample=1); the list screen shows them. A literal, not a parameter, so no query's parameter list changes. */
const live = (ex: boolean): string => `p.deleted_at is null and ${SCOPE}${ex ? " and not p.sample" : ""}`;

const CUSTOMER = `(select ct.name from project_contact pc join contact ct on ct.id = pc.contact_id
                    where pc.project_id = p.id order by pc.is_primary desc, pc.created_at limit 1)`;
const ASSIGNED = `exists (select 1 from project_gc_assignment a where a.project_id = p.id and a.ended_at is null and a.membership_id = $3::uuid)`;

/** The General contractor reads a customer's name only on his own assigned jobs (D112.2). */
const customerFor = (actor: Actor, name: string | null, assigned: boolean): string | null => (actor.role === "general_contractor" && !assigned ? null : name);

async function balanceState(c: pg.PoolClient, projectId: string): Promise<BalanceState> {
  const { rows } = await c.query<{ id: string; version_id: string }>(
    `select a.id, a.version_id from agreement a where a.project_id = $1 and a.state = 'executed' order by a.executed_at desc nulls last, a.created_at desc limit 1`,
    [projectId],
  );
  if (!rows[0]) return "unknown";
  const facts = await loadLedgerIfKnown(c, rows[0]);
  if (!facts || !facts.schedule) return "unknown";
  const paid = INSTALLMENT_KINDS.map((k) => facts.summary.perInstallment[k].isPaid);
  if (paid.some((p) => p.known && !p.value)) return "outstanding";
  if (paid.every((p) => p.known && p.value)) return "paid";
  return "unknown";
}

const address = (line: string | null, unit: string | null): string | null => (line ? (unit ? `${line} ${unit}` : line) : null);

async function jobsTab(c: pg.PoolClient, actor: Actor, args: unknown[], ex: boolean): Promise<Listing> {
  const { rows } = await c.query<{
    id: string; job_number: number; address_line: string | null; unit: string | null; customer: string | null; assigned: boolean;
    accountable_user_id: string; sold_by: string | null; sample: boolean; last_worked: string; source: string; source_other: string | null; contract_cents: string | null;
  }>(
    `select p.id, p.job_number, pr.address_line, pr.unit, ${CUSTOMER} as customer, ${ASSIGNED} as assigned, p.accountable_user_id, p.sold_by, p.sample,
            ${ISO_US("p.updated_at")} as last_worked, ${SOURCE_KEY_SQL} as source, p.lead_source_other as source_other,
            (select ps.contract_cents::text from payment_schedule ps where ps.project_id = p.id order by ps.created_at desc, ps.schedule_number desc limit 1) as contract_cents
       from project p join property pr on pr.id = p.property_id ${SOURCE_JOIN_SQL}
      where p.status = 'open' and ${live(ex)} order by p.job_number desc`,
    args,
  );
  const steps = await stepsOf(c, rows.map((r) => r.id));
  const names = await memberNames(c, rows.map((r) => r.accountable_user_id));
  const removed = actor.stored?.roleChanges?.amounts === "none";
  const sources = await loadLeadSources(c);
  let withheld = false;
  const out: Listing["rows"] = [];
  for (const r of rows) {
    const own = isOwnJob(actor.role, actor.userId, { soldBy: r.sold_by, accountableUserId: r.accountable_user_id });
    // The General contractor sees no amount at all, whatever a stored permission adds (A47, Carson 2026-11-16).
    const mayAmounts = actor.role !== "general_contractor" && mayReadJobAmounts(actor.role, own, can(actor, "amounts.read"), removed);
    if (!mayAmounts) withheld = true;
    out.push({
      jobNumber: formatJobNumber(r.job_number),
      address: address(r.address_line, r.unit),
      customer: customerFor(actor, r.customer, r.assigned),
      step: STEP_LABELS[steps.get(r.id)!] ?? null,
      accountable: names.get(r.accountable_user_id) ?? null,
      lastWorked: r.last_worked,
      // An added or renamed source reads as the company's word for it; a built-in nobody renamed reads as it always did.
      source: r.source === "other" ? (r.source_other ?? changedLabel(sources, "other") ?? "other") : (changedLabel(sources, r.source) ?? r.source),
      contract: mayAmounts && r.contract_cents !== null ? formatDollars(BigInt(r.contract_cents)) : null,
      balance: balanceWord(actor.role, await balanceState(c, r.id)),
      projectId: r.id,
      sample: r.sample,
    });
  }
  return { columns: COLUMNS.jobs, rows: out, amountsWithheld: withheld };
}

async function propertiesTab(c: pg.PoolClient, args: unknown[], ex: boolean): Promise<Listing> {
  const { rows } = await c.query<{ address_line: string | null; unit: string | null; location_source: string; jobs: number[] }>(
    `select pr.address_line, pr.unit, pr.location_source::text, array_agg(p.job_number order by p.job_number) as jobs
       from property pr join project p on p.property_id = pr.id where ${live(ex)}
      group by pr.id order by min(pr.address_line), min(p.job_number)`,
    args,
  );
  return {
    columns: COLUMNS.properties,
    rows: rows.map((r) => ({
      address: address(r.address_line, r.unit),
      location: r.address_line ? "Street address" : r.location_source === "manual_pin" ? "Pin on the map" : "Area only",
      jobs: r.jobs.map(formatJobNumber).join("; "),
      jobCount: r.jobs.length,
    })),
  };
}

/**
 * Each stored document, with the kinds that carry a customer amount marked, the route that opens it (href) and the group that route's check belongs to.
 * Sales do not read invoices, receipts or credit memos. A closeout document is the head of its kind (a superseded one is not listed).
 */
const DOCUMENTS = `
  select d.id, case when v.amends_id is null then 'Quote' else 'Change order' end as kind, true as amount, false as payment, v.project_id, 'v' || v.number as version, d.created_at, d.sha256,
         '/api/quote-versions/' || v.id || '/document.pdf' as href, 'estimate' as grp, null::text as created_by, null::text as jkind, null::text as listed_kind
    from estimate_document d join estimate_version v on v.id = d.version_id where v.state in ('approved', 'issued', 'accepted')
  union all
  select d.id, case d.kind when 'contract' then 'Agreement' when 'notice' then 'Notice of cancellation' else 'Agreement execution record' end,
         d.kind <> 'notice', false, a.project_id, null, d.created_at, d.sha256,
         '/api/agreements/' || a.id || '/documents/' || case d.kind when 'contract' then 'contract.pdf' when 'notice' then 'notice.pdf' else 'execution_record.pdf' end, 'agreement', null, null,
         case d.kind when 'notice' then 'cancellation_notice' end
    from agreement_document d join agreement a on a.id = d.agreement_id
  union all
  select d.id, case d.kind when 'invoice' then 'Invoice' when 'receipt' then 'Receipt' else 'Credit memo' end, true, true, d.project_id, null, d.created_at, d.sha256,
         '/api/payment-documents/' || d.id || '/pdf', 'payment', null, null, null
    from payment_document d
  union all
  select d.id, case d.kind when 'completion_certificate' then 'Completion certificate' else 'Warranty' end, false, false, d.project_id, null, d.created_at, d.sha256,
         '/api/closeout-documents/' || d.id || '/document.pdf', 'closeout', null, null,
         case d.kind when 'completion_certificate' then 'certificate' else 'warranty' end
    from closeout_document d where not exists (select 1 from closeout_document n where n.company_id = d.company_id and n.supersedes_id = d.id)
  union all
  select d.id, case when d.kind = 'inspection_document' then 'Inspection report' when d.kind = 'receipt' then 'Receipt' else initcap(replace(d.kind, '_', ' ')) end,
         d.kind = 'receipt', d.kind = 'receipt', d.project_id, null, d.created_at, d.sha256, '/api/job-documents/' || d.id, 'job', d.created_by, d.kind, null
    from job_document d where d.project_id is not null and d.crew_member_id is null`;

async function documentsTab(c: pg.PoolClient, actor: Actor, args: unknown[], ex: boolean): Promise<Listing> {
  const gc = actor.role === "general_contractor";
  const { rows } = await c.query<{
    id: string; kind: string; project_id: string; job_number: number; version: string | null; created_at: string; sha256: string; href: string; grp: string; created_by: string | null; jkind: string | null; listed_kind: ListedKind | null;
  }>(
    `select d.id, d.kind, d.project_id, p.job_number, d.version, ${ISO_US("d.created_at")} as created_at, d.sha256, d.href, d.grp, d.created_by, d.jkind, d.listed_kind
       from (${DOCUMENTS}) as d(id, kind, amount, payment, project_id, version, created_at, sha256, href, grp, created_by, jkind, listed_kind)
       join project p on p.id = d.project_id
      where ${live(ex)} and (not $3::boolean or not d.amount) and (not $4::boolean or not d.payment)
      order by d.created_at desc, d.id`,
    [...args, gc, actor.role === "estimator"],
  );
  const out: Listing["rows"] = [];
  for (const r of rows) {
    let canOpen: boolean;
    switch (r.grp) {
      case "estimate": canOpen = can(actor, "estimate.read") && !refusesCustomerPaper(actor, "amounts"); break;
      case "agreement": canOpen = can(actor, "agreement.read") && !refusesCustomerPaper(actor, "amounts"); break;
      case "payment": canOpen = can(actor, "payment.read") && !refusesCustomerPaper(actor, "payment"); break;
      case "closeout": canOpen = can(actor, "closeout.read"); break;
      default: canOpen = actor.role !== "crew" && (await mayOpenProjectFile(c, actor, r.project_id, r.jkind!, r.created_by!));
    }
    // The certificate, the warranty and the notice of cancellation follow A32's heldBack (coordinator, 2026-12-12): held back from Sales, the Project manager
    // and Crew, listed to the Owner, Admins and the General contractor (closeout.read) when the role can open it. A closeout document the role cannot open is not listed.
    // Keyed on the source document's kind (listed_kind), never on the row's label.
    if (r.listed_kind && heldBack(actor.role, r.listed_kind)) continue;
    if (r.grp === "closeout" && !canOpen) continue;
    out.push({
      kind: r.kind,
      jobNumber: formatJobNumber(r.job_number),
      version: r.version,
      date: r.created_at,
      // The General contractor reads the document's name and date, not its fingerprint (design: no fingerprint column for him).
      fingerprint: gc ? null : `${r.sha256.slice(0, 4)}…${r.sha256.slice(-4)}`,
      id: r.id,
      href: canOpen ? r.href : null,
      canOpen,
    });
  }
  return { columns: COLUMNS.documents, rows: out };
}

async function customersTab(c: pg.PoolClient, actor: Actor, ex: boolean): Promise<Listing> {
  let customers = await customerList(c, actor);
  if (ex) {
    const samples = new Set((await c.query<{ id: string }>("select id from contact where sample")).rows.map((r) => r.id));
    customers = customers.filter((x) => !samples.has(x.id));
  }
  if (actor.role === "general_contractor") {
    // D112.2: the General contractor reads a customer only through a job assigned to him, and sees only those jobs on the row.
    const { rows } = await c.query<{ project_id: string }>("select project_id from project_gc_assignment where ended_at is null and membership_id = $1::uuid", [actor.membershipId ?? null]);
    const mine = new Set(rows.map((r) => r.project_id));
    customers = customers.map((x) => ({ ...x, jobs: x.jobs.filter((j) => mine.has(j.projectId)) })).filter((x) => x.jobs.length > 0);
  }
  return {
    columns: COLUMNS.customers,
    rows: customers.map((x) => ({
      name: x.name,
      jobs: x.jobs.map((j) => j.jobNumber).join("; "),
      jobCount: x.jobs.length,
      id: x.id,
      href: `/api/customers/${x.id}`,
      canOpen: true,
    })),
  };
}

/** The head warranty record of each job. The record opens on the closeout page (closeout.read, which the access table gives the Project manager, Sales and the General contractor too); a role without it sees the row flat, without the registration number. */
async function warrantiesTab(c: pg.PoolClient, actor: Actor, args: unknown[], ex: boolean): Promise<Listing> {
  const mayOpen = can(actor, "closeout.read");
  const { rows } = await c.query<{
    id: string; project_id: string; job_number: number; address_line: string | null; unit: string | null; product: string | null; color: string | null; starts_on: string | null;
    labor_years: number | null; registration: string | null; recorded_at: string;
  }>(
    `select x.id, x.project_id, p.job_number, pr.address_line, pr.unit, x.product, x.color, to_char(x.starts_on, 'YYYY-MM-DD') as starts_on, x.labor_years,
            x.manufacturer_registration_number as registration, ${ISO_US("x.created_at")} as recorded_at
       from warranty_record x join project p on p.id = x.project_id join property pr on pr.id = p.property_id
      where ${live(ex)} and not exists (select 1 from warranty_record n where n.company_id = x.company_id and n.supersedes_id = x.id)
      order by p.job_number desc, x.id`,
    args,
  );
  return {
    columns: COLUMNS.warranties,
    rows: rows.map((r) => ({
      jobNumber: formatJobNumber(r.job_number),
      address: address(r.address_line, r.unit),
      product: r.product,
      color: r.color,
      startsOn: r.starts_on,
      laborYears: r.labor_years,
      registrationNumber: mayOpen ? r.registration : null,
      recordedAt: r.recorded_at,
      id: r.id,
      href: mayOpen ? `/api/projects/${r.project_id}/closeout` : null,
      canOpen: mayOpen,
    })),
  };
}

/** The original opens for photo.read (the Owner, Admins and the General contractor) once it is uploaded; the Project manager and Sales see a flat tile. */
async function photosTab(c: pg.PoolClient, actor: Actor, args: unknown[], ex: boolean): Promise<Listing> {
  const mayRead = can(actor, "photo.read");
  const { rows } = await c.query<{ id: string; job_number: number; address_line: string | null; unit: string | null; stage: string; state: string; captured_at: string }>(
    `select ph.id, p.job_number, pr.address_line, pr.unit, ph.stage::text, ph.state::text, ${ISO_US("ph.captured_at")} as captured_at
       from photo ph join project p on p.id = ph.project_id join property pr on pr.id = p.property_id
      where ${live(ex)} order by p.job_number desc, ph.captured_at, ph.id`,
    args,
  );
  return {
    columns: COLUMNS.photos,
    rows: rows.map((r) => ({
      jobNumber: formatJobNumber(r.job_number),
      address: address(r.address_line, r.unit),
      stage: r.stage,
      state: r.state === "synced" ? "Uploaded" : "Not backed up yet",
      capturedAt: r.captured_at,
      id: r.id,
      href: mayRead && r.state === "synced" ? `/api/photos/${r.id}/original` : null,
      canOpen: mayRead && r.state === "synced",
    })),
    canOpenPhotos: mayRead,
  };
}

async function archiveTab(c: pg.PoolClient, actor: Actor, args: unknown[], ex: boolean): Promise<Listing> {
  const { rows } = await c.query<{ id: string; job_number: number; address_line: string | null; unit: string | null; customer: string | null; assigned: boolean; reason: string; retired_at: string }>(
    `select p.id, p.job_number, pr.address_line, pr.unit, ${CUSTOMER} as customer, ${ASSIGNED} as assigned, p.retirement_reason::text as reason, ${ISO_US("p.retired_at")} as retired_at
       from project p join property pr on pr.id = p.property_id where p.status = 'retired' and ${live(ex)} order by p.retired_at desc, p.job_number desc`,
    args,
  );
  return {
    columns: COLUMNS.archive,
    rows: rows.map((r) => ({ jobNumber: formatJobNumber(r.job_number), address: address(r.address_line, r.unit), customer: customerFor(actor, r.customer, r.assigned), reason: r.reason, retiredAt: r.retired_at, projectId: r.id })),
  };
}

/** Deleted jobs inside the restore window (IDX-1), or with `older` the ones past it, which stay restorable by the Owner or an Admin (W12, W26). */
async function deletedTab(c: pg.PoolClient, older: boolean, ex: boolean): Promise<Listing> {
  const { rows } = await c.query<{ id: string; job_number: number; address_line: string | null; unit: string | null; customer: string | null; deleted_by: string; deleted_at: string; until: string }>(
    `select p.id, p.job_number, pr.address_line, pr.unit, ${CUSTOMER} as customer, p.deleted_by, ${ISO_US("p.deleted_at")} as deleted_at,
            ${ISO_US("p.deleted_at + make_interval(days => $1::int)")} as until
       from project p join property pr on pr.id = p.property_id
      where p.deleted_at is not null${ex ? " and not p.sample" : ""} and ((p.deleted_at + make_interval(days => $1::int) > now()) <> $2::boolean)
      order by p.deleted_at desc, p.job_number desc`,
    [RESTORE_WINDOW_DAYS, older],
  );
  const names = await memberNames(c, rows.map((r) => r.deleted_by));
  return {
    columns: COLUMNS.deleted,
    rows: rows.map((r) => ({
      jobNumber: formatJobNumber(r.job_number),
      what: [address(r.address_line, r.unit) ?? "Property without an address", r.customer].filter(Boolean).join(" · "),
      deletedBy: names.get(r.deleted_by) ?? null,
      deletedAt: r.deleted_at,
      restorableUntil: r.until,
      projectId: r.id,
    })),
  };
}

async function list(c: pg.PoolClient, actor: Actor, tab: Tab, older: boolean, ex: boolean): Promise<Listing> {
  if (tab === "deleted") {
    if (!can(actor, "index.manage")) throw new HttpError(403, "forbidden", "The Deleted tab is for the Owner and Admins.");
    return deletedTab(c, older, ex);
  }
  // Every query uses its parameters exactly: $1 the user, $2 whether Sales; the two that read a customer's name also take $3, the membership.
  const two = [actor.userId, actor.role === "estimator"];
  const three = [...two, actor.membershipId ?? null];
  switch (tab) {
    case "jobs": return jobsTab(c, actor, three, ex);
    case "customers": return customersTab(c, actor, ex);
    case "properties": return propertiesTab(c, two, ex);
    case "documents": return documentsTab(c, actor, two, ex);
    case "photos": return photosTab(c, actor, two, ex);
    case "warranties": return warrantiesTab(c, actor, two, ex);
    case "archive": return archiveTab(c, actor, three, ex);
  }
}

function tabOf(raw: unknown): Tab {
  const tab = TABS.find((t) => t === raw);
  if (!tab) throw new HttpError(404, "not_found", "Not found.");
  return tab;
}
const olderOf = (req: express.Request): boolean => req.query.older === "true";

export function registerIndexListRoutes(api: express.Router, route: Route, binaryRoute: (action: "index.export", handler: BinaryHandler) => express.RequestHandler): void {
  // "This list as CSV": Owner/Admin only. Registered before the JSON route so ".csv" is not read as part of the tab.
  api.get("/index/:tab.csv", binaryRoute("index.export", async (req, a, c) => {
    const tab = tabOf(req.params.tab);
    const listing = await list(c, a as Actor, tab, olderOf(req), req.query.includeSample !== "1");
    const lines = [toCsvRow(listing.columns.map((k) => k.label)), ...listing.rows.map((r) => toCsvRow(listing.columns.map((k) => r[k.key] ?? null)))];
    return {
      body: Buffer.from(lines.join("\r\n") + "\r\n", "utf8"),
      contentType: "text/csv; charset=utf-8",
      headers: { "Content-Disposition": `attachment; filename="index-${tab}.csv"`, "Cache-Control": "no-store" },
    };
  }));

  api.get("/index/:tab", route("index.read", async (req, a, c) => {
    const tab = tabOf(req.params.tab);
    const listing = await list(c, a, tab, olderOf(req), false);
    return { body: { tab, columns: listing.columns, rows: listing.rows, count: listing.rows.length, ...(listing.amountsWithheld ? { amountsWithheld: true } : {}), ...(listing.canOpenPhotos !== undefined ? { canOpenPhotos: listing.canOpenPhotos } : {}) } };
  }));
}
