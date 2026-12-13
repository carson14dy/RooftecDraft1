import { formatJobNumber } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { DEFAULT_LANGUAGE, type Language } from "../app/lib/people";
import { MissingWordError, type Words } from "../app/lib/words";
import { type Action, type Actor, can, HttpError, type Role } from "./authorize";
import { type BackupOutcome, backupNotice, DISK_WARN_PCT, diskFigures, diskOverLimit, finishBackupRun, recentBackups } from "./backups";
import { withTenant } from "./db";
import { type Handler, idParam } from "./http";
import { readChanges, words } from "./words";

/**
 * Notices and the bell (A20a). One registry of notice kinds, one table (`notification`, migration 061) to write to, and the
 * routes the bell reads:
 *
 *   GET  /api/notifications           the caller's own notices, newest first, with the computed ones (id null), and the unread counts
 *   POST /api/notifications/:id/read  mark one of the caller's own notices read (another member's, or another company's: 404)
 *   POST /api/notifications/read-all  mark all of the caller's own notices read
 *   GET  /api/notifications/choices   the kinds the caller may receive, each on or off
 *   PUT  /api/notifications/choices   { kind, on }
 *
 * Who receives a kind is the real access check (authorize.ts can(), with a member's stored changes, grants and added permissions),
 * never a list of roles: a kind names the actions a recipient must hold. The same check runs when a notice is written and again
 * when it is read, so a notice never outlives the right to see it.
 *
 * No notice holds money: its stored payload is a job number, a version number (or an installment's name), and its text is built from those. No amount,
 * rate, payment or commission, for any role; no owner name or contact from a public source. A later task adds a kind by adding
 * one entry to NOTICE_KINDS and calling notify() in the transaction of its event.
 *
 * Notices that depend on the clock are worked out when the bell is read (the backup notice); there is no background job.
 *
 * A notice's words are not stored. Its text and its place are built when the bell is read, from the stored payload and the word
 * files (A39a, server/words.ts), in the reader's own language (the language of their membership), so an Español member's
 * bell reads in Español. A company's changed words apply. A job number and a version number go in as they are.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/** What a notice's payload may hold: display facts only. */
export interface NoticePayload {
  projectId?: string;
  /** The job's P-number as printed ("P-12"). */
  jobNumber?: string;
  versionNumber?: number;
  [key: string]: unknown;
}

export interface NoticeKind {
  key: string;
  /** The words of the choice list. */
  label: string;
  /** The actions a recipient must hold (all of them). Checked at write time and at read time. */
  receive: readonly Action[];
  /** The Owner only (the member marked is_owner), not every Owner/Admin: checked with `receive`, at write time and at read time. */
  ownerOnly?: boolean;
  /** Whether the notice asks the person to act while its subject is still open. */
  needsYou: boolean;
  /** The notice's sentence in the reader's language. A value the payload lacks reads as the word for unknown, never as 0. */
  text(p: NoticePayload, w: Words, language: Language): string;
  href(p: NoticePayload): string | null;
}

/** A word, or the English line until the word file holds it. */
const wordOr = (w: Words, key: string, l: Language, fallback: string, args?: readonly unknown[]): string => {
  try {
    return args ? w.wordFor(key, l, args) : w.wordFor(key, l);
  } catch (e) {
    if (e instanceof MissingWordError) return fallback;
    throw e;
  }
};
const returned = (p: NoticePayload) => p.decision === "returned";
const quoteHref = (p: NoticePayload) => (p.projectId ? `/projects/${p.projectId}/quote` : null);

/** The kinds that exist today. Keys follow the notice names the shell's settings pane lists (app/shell/notice-choices.ts). */
export const NOTICE_KINDS: readonly NoticeKind[] = [
  {
    key: "quote_waiting_approval", // "Quote versions waiting for approval"
    label: "Quote versions waiting for approval",
    receive: ["estimate.approve"],
    needsYou: true,
    text: (p, w, l) => w.wordFor("app.notice-quote-waiting-approval", l, [p.versionNumber, p.jobNumber]),
    href: quoteHref,
  },
  {
    key: "change_order_waiting", // "Change orders waiting on the Owner"
    label: "Change orders waiting on the Owner",
    receive: ["estimate.approve", "changeorder.approve"],
    needsYou: true,
    text: (p, w, l) => w.wordFor("app.notice-change-order-waiting-approval", l, [p.jobNumber]),
    href: quoteHref,
  },
  {
    key: "quote_decision", // "The Owner's approvals and returns on your quotes"
    label: "The Owner’s approvals and returns on your quotes",
    receive: ["estimate.read"],
    needsYou: false,
    text: (p, w, l) => (returned(p) ? w.wordFor("app.notice-quote-returned", l, [p.versionNumber, p.jobNumber]) : w.wordFor("app.notice-quote-approved", l, [p.versionNumber, p.jobNumber])),
    href: quoteHref,
  },
  {
    key: "change_order_decision",
    label: "Approvals and returns on your change orders",
    receive: ["estimate.read"],
    needsYou: false,
    text: (p, w, l) => (returned(p) ? w.wordFor("app.notice-change-order-returned", l, [p.jobNumber]) : w.wordFor("app.notice-change-order-approved", l, [p.jobNumber])),
    href: quoteHref,
  },
  {
    // A20c: a member's message to support. The Owner only; the payload holds the topic key and never the message.
    key: "support_message",
    label: "Messages to support",
    receive: ["company.read"],
    ownerOnly: true,
    needsYou: false,
    text: (p, w, l) => {
      try {
        return w.wordFor("app.notice-support-message", l);
      } catch (e) {
        if (e instanceof MissingWordError) return "A member sent a message to support."; // until the word file holds the line
        throw e;
      }
    },
    // No link: the app has no screen that reads a message yet (the Owner reads them with GET /api/support), and /support/:id is an
    // API path, not a page. A link goes here when a reading screen exists (A20c reading, 2026-12-09).
    href: () => null,
  },
  {
    // A35: a delivery, a short, a wrong item, a substitution decision, a return or a supplier cancellation, recorded by someone else. The
    // payload holds the job number, the event kind, the line label and the units; never an amount.
    key: "material_delivery",
    label: "Deliveries and delivery check-ins",
    receive: ["material.manage"],
    needsYou: false,
    text: (p, w, l) => {
      try {
        return w.wordFor("app.notice-material-delivery", l, [p.jobNumber]);
      } catch (e) {
        if (e instanceof MissingWordError) return `A materials delivery update was recorded for ${typeof p.jobNumber === "string" ? p.jobNumber : "an unknown job"}.`; // until the word file holds the line
        throw e;
      }
    },
    href: (p) => (p.projectId ? `/projects/${p.projectId}/materials` : null),
  },
  {
    // A36a E2: a work order version was published on a job: to the General contractor assigned to it. The payload holds the job number and
    // the version number; never an amount (a work order holds no money).
    key: "work_order_published",
    label: "Work orders published on your jobs",
    receive: ["workorder.decide"],
    needsYou: true,
    text: (p, w, l) => wordOr(w, "app.notice-work-order-published", l, `A new work order was published for ${typeof p.jobNumber === "string" ? p.jobNumber : "an unknown job"}.`, [p.jobNumber]),
    href: () => null, // no crew-side screen is linked yet
  },
  {
    // A36a E2: the readiness sign-off was given on a job, by someone else: to the Owner and Admins (agreement.manage). Job number only.
    key: "readiness_signed",
    label: "Readiness signed on a job",
    receive: ["agreement.manage"],
    needsYou: false,
    text: (p, w, l) => wordOr(w, "app.notice-readiness-signed", l, `Readiness was signed for ${typeof p.jobNumber === "string" ? p.jobNumber : "an unknown job"}.`, [p.jobNumber]),
    href: () => null,
  },
  {
    // A36a E3: the General contractor proposed a work day on a job: to the Owner and Admins (agreement.manage), never the proposer. The payload holds
    // the job number and the proposed day; never an amount.
    key: "workday_proposed",
    label: "Work days proposed on a job",
    receive: ["agreement.manage"],
    needsYou: true,
    text: (p, w, l) => wordOr(w, "app.notice-workday-proposed", l, `A work day was proposed for ${typeof p.jobNumber === "string" ? p.jobNumber : "an unknown job"}.`, [p.jobNumber]),
    href: () => null,
  },
  {
    // A36b PR 2: a change request was submitted on a job (by the General contractor): to the Owner and Admins, never the submitter. Job number only; no amount.
    key: "change_request_submitted",
    label: "Change requests submitted on a job",
    receive: ["agreement.manage"],
    needsYou: true,
    text: (p, w, l) => wordOr(w, "app.notice-change-request-submitted", l, `A change was requested for ${typeof p.jobNumber === "string" ? p.jobNumber : "an unknown job"}.`, [p.jobNumber]),
    href: () => null,
  },
  {
    // A36b PR 2: the Owner or an Admin returned a change request: to the person who submitted it. Job number only; the reason is read on the request.
    key: "change_request_returned",
    label: "Change requests returned to you",
    receive: ["change.request"],
    needsYou: true,
    text: (p, w, l) => wordOr(w, "app.notice-change-request-returned", l, `Your change request for ${typeof p.jobNumber === "string" ? p.jobNumber : "an unknown job"} was returned.`, [p.jobNumber]),
    href: () => null,
  },
  {
    // A36b PR 2: the Owner or an Admin priced a change request into a change order: to the person who submitted it. Job number only; never an amount.
    key: "change_request_priced",
    label: "Change requests priced",
    receive: ["change.request"],
    needsYou: false,
    text: (p, w, l) => wordOr(w, "app.notice-change-request-priced", l, `Your change request for ${typeof p.jobNumber === "string" ? p.jobNumber : "an unknown job"} was priced.`, [p.jobNumber]),
    href: () => null,
  },
  {
    // A34a: a payment was recorded on a job, by someone else. Owner/Admin only (payment.manage). The payload holds the job number and the
    // installment's name; never an amount, for any role: the Owner reads the amount on the Payments tab (Carson, 2026-12-10).
    key: "payment_recorded",
    label: "Payments recorded on a job",
    receive: ["payment.manage"],
    needsYou: false,
    text: (p, w, l) => w.wordFor("app.notice-payment-recorded", l, [p.jobNumber, typeof p.installment === "string" ? w.wordFor(`app.notice-installment-${p.installment}`, l) : undefined]),
    href: (p) => (p.projectId ? `/projects/${p.projectId}/payments` : null),
  },
  {
    // A34a: an invoice was issued for an installment, by someone else. The same people and the same payload rule as payment_recorded.
    key: "invoice_issued",
    label: "Invoices issued on a job",
    receive: ["payment.manage"],
    needsYou: false,
    text: (p, w, l) => w.wordFor("app.notice-invoice-issued", l, [p.jobNumber, typeof p.installment === "string" ? w.wordFor(`app.notice-installment-${p.installment}`, l) : undefined]),
    href: (p) => (p.projectId ? `/projects/${p.projectId}/payments` : null),
  },
  {
    // A22: a new booking request, for the people who may decide it. The payload holds the request's id and its type, never a name or contact.
    key: "booking_request",
    label: "New booking requests",
    receive: ["booking.decide", "calendar.read"],
    needsYou: false,
    text: (_p, w, l) => wordOr(w, "app.notice-booking-request", l, "A new booking request is waiting."),
    href: () => null, // the Calendar screen is not built yet (A22 screen); a link goes here when it is
  },
  {
    // A22: a booking request was accepted or declined by someone else who holds the right.
    key: "booking_decided",
    label: "Booking requests accepted or declined",
    receive: ["booking.decide", "calendar.read"],
    needsYou: false,
    text: (p, w, l) =>
      p.decision === "declined"
        ? wordOr(w, "app.notice-booking-declined", l, "A booking request was declined.")
        : wordOr(w, "app.notice-booking-accepted", l, "A booking request was accepted."),
    href: () => null,
  },
  {
    // A41: a storm day with hail near the company's watched addresses. The Owner and Admins only (city.refresh is their fixed lock). The
    // payload holds the storm day, the count and the alert distance in km: no address, name or contact.
    key: "storm_day",
    label: "Storm days near watched addresses",
    receive: ["city.refresh"],
    needsYou: false,
    // A value the payload lacks reads as the word for unknown (wordFor), never as 0.
    text: (p, w, l) => {
      const day = typeof p.day === "string" ? p.day : undefined;
      const km = typeof p.km === "number" ? p.km : undefined;
      return p.count === 1 ? w.wordFor("app.notice-storm-day-one", l, [day, km]) : w.wordFor("app.notice-storm-day", l, [day, typeof p.count === "number" ? p.count : undefined, km]);
    },
    // The live Maps page (A41b) opens that storm day: /maps#storms=<day> (map-toolbar spec T24). A payload with no day links nowhere.
    href: (p) => (typeof p.day === "string" ? `/maps#storms=${p.day}` : null),
  },
  {
    // Computed at read time from backupNotice(); never stored, never marked read.
    key: "backup",
    label: "Backups that failed or are late",
    receive: ["backup.read"],
    needsYou: true,
    text: () => "", // worded from backupNotice() in backupText, which reads the level and the values
    href: () => null,
  },
  {
    // A50a: the backups disk is over DISK_WARN_PCT used. Stored, one for each crossing (noticeDiskSpace); Owner/Admin through backup.read.
    key: "disk_space",
    label: "The backup disk is getting full",
    receive: ["backup.read"],
    needsYou: false,
    // A percentage the payload lacks reads as the word for unknown (wordFor), never as 0.
    text: (p, w, l) => w.wordFor("app.notice-disk-space", l, [typeof p.usedPct === "number" ? p.usedPct : undefined]),
    href: () => null,
  },
];

export const kindOf = (key: string): NoticeKind | undefined => NOTICE_KINDS.find((k) => k.key === key);
export const mayReceive = (actor: Actor, kind: NoticeKind): boolean => (!kind.ownerOnly || actor.isOwner === true) && kind.receive.every((a) => can(actor, a));

/** Every active member of the caller's company as an Actor (the same fields resolveActor reads), for the access check. */
async function companyActors(c: pg.PoolClient, companyId: string): Promise<Actor[]> {
  const { rows } = await c.query<{
    id: string; user_id: string; role: Role; is_owner: boolean; readiness_grant: boolean; internal_cost_grant: boolean; history_confirm_grant: boolean;
    role_changes: Record<string, "none" | "read" | "full">; added: Record<string, "read" | "full">;
  }>(
    `select m.id, m.user_id, m.role, m.is_owner, m.readiness_grant, m.internal_cost_grant, m.history_confirm_grant,
            (select coalesce(jsonb_object_agg(r.area, r.level), '{}'::jsonb)
               from (select distinct on (area) area, level from role_permission where role = m.role order by area, seq desc) r) as role_changes,
            (select coalesce(jsonb_object_agg(p.area, p.level) filter (where p.level <> 'removed'), '{}'::jsonb)
               from (select distinct on (area) area, level from member_permission where membership_id = m.id order by area, seq desc) p) as added
       from membership m
      where m.revoked_at is null and m.company_id = app_company_id()`,
  );
  return rows.map((m) => ({
    userId: m.user_id,
    companyId,
    membershipId: m.id,
    role: m.role,
    readinessGrant: m.readiness_grant,
    internalCostGrant: m.internal_cost_grant,
    historyConfirmGrant: m.history_confirm_grant,
    isOwner: m.is_owner,
    stored: { roleChanges: m.role_changes, added: m.added },
  }));
}

/**
 * The members who may receive a kind, by the access check. `except` leaves out one user (the person who caused the event) and
 * `only` keeps one user (the preparer a decision is for).
 */
export async function recipientsOf(c: pg.PoolClient, companyId: string, kindKey: string, opts: { except?: string; only?: string } = {}): Promise<string[]> {
  const kind = kindOf(kindKey);
  if (!kind) throw new Error(`Unknown notice kind ${kindKey}`);
  return (await companyActors(c, companyId))
    .filter((a) => a.userId !== opts.except && (opts.only === undefined || a.userId === opts.only) && mayReceive(a, kind))
    .map((a) => a.membershipId);
}

/**
 * Writes one notice per recipient, in the caller's transaction (the event and its notices commit together or not at all).
 * A recipient who may not receive the kind is skipped here as well, so a caller cannot hand a notice to the wrong person.
 */
export async function notify(
  c: pg.PoolClient,
  n: { companyId: string; kind: string; recipients: readonly string[]; subject?: { table: string; id: string }; payload: NoticePayload },
): Promise<number> {
  const kind = kindOf(n.kind);
  if (!kind || n.kind === "backup") throw new Error(`Cannot write a stored notice of kind ${n.kind}`);
  if (n.recipients.length === 0) return 0;
  const allowed = new Set((await companyActors(c, n.companyId)).filter((a) => mayReceive(a, kind)).map((a) => a.membershipId));
  const to = [...new Set(n.recipients)].filter((m) => allowed.has(m));
  if (to.length === 0) return 0;
  await c.query(
    `insert into notification (company_id, membership_id, kind, subject_table, subject_id, payload)
     select app_company_id(), m, $2, $3, $4, $5::jsonb from unnest($1::uuid[]) as m`,
    [to, n.kind, n.subject?.table ?? null, n.subject?.id ?? null, JSON.stringify(n.payload)],
  );
  return to.length;
}

/**
 * The notices of a quote or change-order version's life, written in the transaction that saves the event (server/quotes.ts).
 *   prepared: a draft by someone who cannot approve it goes to every member who can (never the preparer; the Owner preparing a draft
 *             tells no one). There is no "sent for approval" state: a draft is what waits.
 *   approved, returned: the preparer is told (never when the preparer is the one deciding).
 * A change-order version (amends set) is approved only with changeorder.approve, so only those members hold its notices.
 */
export async function noticeVersionEvent(
  c: pg.PoolClient,
  actor: Actor,
  e: { event: "prepared" | "approved" | "returned"; versionId: string; projectId: string; versionNumber: number; isChange: boolean; preparedBy: string },
): Promise<void> {
  const waiting = kindOf(e.isChange ? "change_order_waiting" : "quote_waiting_approval")!;
  const decided = kindOf(e.isChange ? "change_order_decision" : "quote_decision")!;
  if (e.event === "prepared" && mayReceive(actor, waiting)) return;
  const kind = e.event === "prepared" ? waiting : decided;
  const recipients = await recipientsOf(c, actor.companyId, kind.key, e.event === "prepared" ? { except: actor.userId } : { only: e.preparedBy, except: actor.userId });
  if (recipients.length === 0) return;
  const { rows } = await c.query<{ job_number: number }>("select job_number from project where id = $1", [e.projectId]);
  await notify(c, {
    companyId: actor.companyId,
    kind: kind.key,
    recipients,
    subject: { table: "estimate_version", id: e.versionId },
    payload: { projectId: e.projectId, jobNumber: rows[0] ? formatJobNumber(rows[0].job_number) : undefined, versionNumber: e.versionNumber, ...(e.event === "prepared" ? {} : { decision: e.event }) },
  });
}

/**
 * A payment notice (A34a), written in the transaction of its event: to every Owner or Admin except the person who did it. The payload is the
 * project, the job number and the installment's name; never an amount, whoever reads it.
 */
export async function noticePayment(
  c: pg.PoolClient,
  e: { kind: "payment_recorded" | "invoice_issued"; projectId: string; installment: string | null; byUserId: string; subject: { table: string; id: string } },
): Promise<void> {
  const companyId = (await c.query<{ id: string }>("select app_company_id() as id")).rows[0]!.id;
  const recipients = await recipientsOf(c, companyId, e.kind, { except: e.byUserId });
  if (recipients.length === 0) return;
  const { rows } = await c.query<{ job_number: number }>("select job_number from project where id = $1", [e.projectId]);
  await notify(c, {
    companyId,
    kind: e.kind,
    recipients,
    subject: e.subject,
    payload: { projectId: e.projectId, jobNumber: rows[0] ? formatJobNumber(rows[0].job_number) : undefined, ...(e.installment ? { installment: e.installment } : {}) },
  });
}

/**
 * The disk-space notice (A50a). Called with the owner's pool after a backup run is recorded. It raises when this run left the disk over
 * DISK_WARN_PCT used and the run before it with known figures did not (or there is none): once for each crossing, not again while the
 * disk stays over, and again after it drops to the line or below and crosses back. A run whose figures are unknown raises nothing and
 * is not the "before" of the next. The notice goes to every company's Owner/Admin (backup.read), as the backup runs cover the server.
 */
export async function noticeDiskSpace(pool: pg.Pool, runId: string): Promise<number> {
  const figures = (r?: { free: string | null; total: string | null }) => (r ? diskFigures(r.free, r.total) : null);
  const thisRun = await pool.query<{ free: string | null; total: string | null }>(
    "select free_disk_bytes as free, disk_total_bytes as total from backup_run where id = $1 and finished_at is not null",
    [runId],
  );
  const previous = await pool.query<{ free: string | null; total: string | null }>(
    `select free_disk_bytes as free, disk_total_bytes as total from backup_run
      where finished_at is not null and id <> $1 and free_disk_bytes is not null and disk_total_bytes is not null
        and started_at < (select started_at from backup_run where id = $1)
      order by started_at desc limit 1`,
    [runId],
  );
  const now = figures(thisRun.rows[0]);
  if (!now || !diskOverLimit(now)) return 0;
  if (diskOverLimit(figures(previous.rows[0]))) return 0;
  let written = 0;
  const companies = await pool.query<{ id: string; user_id: string | null }>(
    `select c.id, (select m.user_id from membership m where m.company_id = c.id and m.revoked_at is null order by m.is_owner desc limit 1) as user_id from company c`,
  );
  for (const co of companies.rows) {
    if (!co.user_id) continue;
    // One company's failure never stops the others' notices.
    try {
      written += await withTenant(pool, { companyId: co.id, userId: co.user_id }, async (c) =>
        notify(c, { companyId: co.id, kind: "disk_space", recipients: await recipientsOf(c, co.id, "disk_space"), payload: { usedPct: now.usedPct, limitPct: DISK_WARN_PCT } }),
      );
    } catch (error) {
      console.error(`backup: could not raise the disk-space notice for company ${co.id}:`, error instanceof Error ? error.message : error);
    }
  }
  return written;
}

/**
 * What `backup-finish` does (server/app.ts) and what the tests call: records the run, then raises the disk-space notice. It lives here,
 * not in backups.ts, because this file imports backups.ts: the one-way import keeps the notice off any dynamic load. The notice
 * never fails the record (the run is already stored); a failure is logged.
 */
export async function recordBackupFinish(pool: pg.Pool, id: string, o: BackupOutcome): Promise<void> {
  await finishBackupRun(pool, id, o);
  try {
    await noticeDiskSpace(pool, id);
  } catch (error) {
    console.error("backup: could not raise the disk-space notice:", error instanceof Error ? error.message : error);
  }
}

export interface NoticeItem {
  id: string | null;
  kind: string;
  text: string;
  where: string;
  createdAt: string;
  href: string | null;
  overdue: boolean;
  needsYou: boolean;
  readAt: string | null;
}

const LIMIT = 100;

/** The backup notice's sentence in a language: its code picks the word, its values fill the markers (server/backups.ts). */
function backupText(n: ReturnType<typeof backupNotice>, w: Words, l: Language): string {
  const keep = () => w.wordFor("app.notice-backup-photos-stay-on-phones", l);
  switch (n.code) {
    case "none": return `${w.wordFor("app.notice-backup-none", l)} ${keep()}`;
    case "failed": return `${w.wordFor("app.notice-backup-failed", l, n.values)} ${keep()}`;
    case "failed_reason": return `${w.wordFor("app.notice-backup-failed-reason", l, n.values)} ${keep()}`;
    case "stale": return w.wordFor("app.notice-backup-stale", l, n.values);
    case "stale_last": return w.wordFor("app.notice-backup-stale-last", l, n.values);
    case "local_only": return `${w.wordFor("app.notice-backup-local-only", l)} ${keep()}`;
    case "ok": return w.wordFor("app.notice-backup-ok", l, n.values);
  }
}

async function choicesOf(c: pg.PoolClient, actor: Actor): Promise<Map<string, boolean>> {
  const { rows } = await c.query<{ kind: string; enabled: boolean }>("select kind, enabled from notification_choice where membership_id = $1", [actor.membershipId]);
  return new Map(rows.map((r) => [r.kind, r.enabled]));
}

/** The stored kinds this caller sees now: kinds the access check lets them receive and they have not turned off. */
const visibleKinds = (choices: Map<string, boolean>, actor: Actor): string[] =>
  NOTICE_KINDS.filter((k) => k.key !== "backup" && choices.get(k.key) !== false && mayReceive(actor, k)).map((k) => k.key);

async function listFor(c: pg.PoolClient, actor: Actor) {
  const choices = await choicesOf(c, actor);
  const on = (k: string) => choices.get(k) !== false;
  // The kind filter is in the query, before the limit: a hidden kind never uses up one of the newest 100.
  const visible = visibleKinds(choices, actor);
  const { rows } = await c.query<{ id: string; kind: string; event_at: Date; read_at: Date | null; payload: NoticePayload; subject_id: string | null; open: boolean | null }>(
    `select n.id, n.kind, n.event_at, n.read_at, n.payload, n.subject_id,
            (n.subject_table = 'estimate_version' and exists (select 1 from estimate_version v where v.id = n.subject_id and v.state = 'draft')) as open
       from notification n where n.membership_id = $1 and n.kind = any($2::text[]) order by n.event_at desc, n.id limit $3`,
    [actor.membershipId, visible, LIMIT],
  );
  // The reader's own language, and the company's changed words.
  const lang = await c.query<{ language: Language }>("select language from membership where id = $1", [actor.membershipId]);
  const language = lang.rows[0]?.language ?? DEFAULT_LANGUAGE;
  const w = words(await readChanges(c));
  const items: NoticeItem[] = [];
  for (const r of rows) {
    const kind = kindOf(r.kind);
    if (!kind || kind.key === "backup" || !on(kind.key) || !mayReceive(actor, kind)) continue;
    items.push({
      id: r.id,
      kind: kind.key,
      text: kind.text(r.payload, w, language),
      where: r.payload.jobNumber ?? "",
      createdAt: r.event_at.toISOString(),
      href: kind.href(r.payload),
      overdue: false,
      needsYou: kind.needsYou && r.open === true,
      readAt: r.read_at?.toISOString() ?? null,
    });
  }
  // The backup notice: worked out now, only for a member the backup route authorizes, only while it warns or alerts.
  const backup = kindOf("backup")!;
  if (on("backup") && mayReceive(actor, backup)) {
    const n = backupNotice(await recentBackups(c), new Date());
    if (n.level !== "ok") {
      items.unshift({ id: null, kind: "backup", text: backupText(n, w, language), where: w.wordFor("app.backups", language), createdAt: new Date().toISOString(), href: null, overdue: n.level === "alert", needsYou: true, readAt: null });
    }
  }
  const unread = items.filter((i) => i.readAt === null);
  return { items, unread: unread.length, unreadOverdue: unread.filter((i) => i.overdue).length };
}

export function registerNotificationRoutes(api: express.Router, route: Route): void {
  // Every signed-in member has a bell; what it holds is filtered to the caller's own membership and to what the role may read.
  api.get("/notifications", route("company.read", async (_req, a, c) => ({ body: await listFor(c, a) })));

  api.get("/notifications/choices", route("company.read", async (_req, a, c) => {
    const choices = await choicesOf(c, a);
    return { body: { choices: NOTICE_KINDS.filter((k) => mayReceive(a, k)).map((k) => ({ kind: k.key, on: choices.get(k.key) !== false })) } };
  }));

  api.put("/notifications/choices", route("company.read", async (req, a, c) => {
    const body = (req.body ?? {}) as { kind?: unknown; on?: unknown };
    const kind = typeof body.kind === "string" ? kindOf(body.kind) : undefined;
    if (!kind || !mayReceive(a, kind)) throw new HttpError(400, "invalid", "kind is one of the notice kinds you may receive.");
    if (typeof body.on !== "boolean") throw new HttpError(400, "invalid", "on is true or false.");
    await c.query(
      `insert into notification_choice (company_id, membership_id, kind, enabled) values (app_company_id(), $1, $2, $3)
       on conflict (company_id, membership_id, kind) do update set enabled = excluded.enabled`,
      [a.membershipId, kind.key, body.on],
    );
    return { body: { ok: true } };
  }));

  api.post("/notifications/read-all", route("company.read", async (_req, a, c) => {
    // Only the notices the bell shows: a kind the member turned off, or may no longer receive, is not marked behind their back.
    await c.query("update notification set read_at = now() where membership_id = $1 and read_at is null and kind = any($2::text[])", [a.membershipId, visibleKinds(await choicesOf(c, a), a)]);
    return { body: { ok: true } };
  }));

  api.post("/notifications/:id/read", route("company.read", async (req, a, c) => {
    const id = idParam(req);
    const found = await c.query("select 1 from notification where id = $1 and membership_id = $2", [id, a.membershipId]);
    if (!found.rows[0]) throw new HttpError(404, "not_found", "Not found.");
    await c.query("update notification set read_at = now() where id = $1 and membership_id = $2 and read_at is null", [id, a.membershipId]);
    return { body: { ok: true } };
  }));
}
