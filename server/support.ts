import { randomUUID } from "node:crypto";

import type express from "express";
import type pg from "pg";

import { type Action, HttpError } from "./authorize";
import type { Handler } from "./http";
import { idParam } from "./http";
import { notify, recipientsOf } from "./notifications";

/**
 * Help's "Message support" and the company's support contact (A20c).
 *
 *   POST /api/support                    { topic, text }: any signed-in member. Stores the message, writes an audit row with no text, and
 *                                        tells the Owner (and only the Owner) on the bell, in one transaction. 201 { id, sentAt }
 *   GET  /api/support, /api/support/:id  the Owner only (403 for everyone else, an Admin too): { id, topic, text, senderName, sentAt }
 *   GET  /api/company/support-contact    any member: { supportEmail, supportPhone } (null until set); Owner/Admin also get history
 *   PUT  /api/company/support-contact    Owner/Admin: { supportEmail?, supportPhone? }, each text or null to clear it; append-only
 *
 * The text is kept out of everything but support_message: no audit_row trigger on it (that would copy it into audit_event, which
 * GET /audit lists), no text in the notice, and the export gives it to the Owner's export only (server/export.ts).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

export const SUPPORT_TOPICS = ["question", "broken", "idea"] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];
export const SUPPORT_TEXT_MAX = 2000;

// Control characters go before anything is checked (NUL included; a tab and a line break stay in the text).
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;

/** The cleaned text of a support message, or the reason it is refused. */
export function cleanSupportText(raw: unknown): { ok: true; text: string } | { ok: false; reason: string } {
  if (typeof raw !== "string") return { ok: false, reason: "text is the message." };
  // A lone surrogate is not text PostgreSQL's UTF-8 can store (it would be a 500 at the insert); refuse it here.
  if (/\p{Surrogate}/u.test(raw)) return { ok: false, reason: "text is not valid text." };
  const text = raw.replace(/\r\n?/g, "\n").replace(CONTROL, "").trim();
  if (text.length === 0) return { ok: false, reason: "text is 1 to 2,000 characters." };
  if (text.length > SUPPORT_TEXT_MAX) return { ok: false, reason: "text is 1 to 2,000 characters." };
  return { ok: true, text };
}

export function parseSupportMessage(body: unknown): { topic: SupportTopic; text: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.topic !== "string" || !(SUPPORT_TOPICS as readonly string[]).includes(b.topic)) throw new HttpError(400, "invalid", "topic is question, broken or idea.");
  const t = cleanSupportText(b.text);
  if (!t.ok) throw new HttpError(400, "invalid", t.reason);
  return { topic: b.topic as SupportTopic, text: t.text };
}

const EMAIL = /^[^\s@<>(),;:"]{1,64}@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
const PHONE = /^\+?[0-9 ()\-.]{7,30}$/;

/** A support contact value cleaned, or null for "clear it"; a string that is not an email (or phone) is refused. */
export function parseSupportContact(field: "supportEmail" | "supportPhone", raw: unknown): string | null {
  if (raw === null) return null;
  const v = typeof raw === "string" ? raw.replace(CONTROL, "").trim() : "";
  if (field === "supportEmail" && v.length <= 200 && EMAIL.test(v)) return v;
  if (field === "supportPhone" && PHONE.test(v) && v.replace(/\D/g, "").length >= 7 && v.replace(/\D/g, "").length <= 15) return v;
  throw new HttpError(400, "invalid", field === "supportEmail" ? "supportEmail is an email address, or null to clear it." : "supportPhone is a phone number, or null to clear it.");
}

const CONTACT_FIELDS = { supportEmail: "support_email", supportPhone: "support_phone" } as const;

export async function storedSupportContact(c: pg.PoolClient): Promise<{ supportEmail: string | null; supportPhone: string | null }> {
  const { rows } = await c.query<{ field: string; value: string | null }>("select distinct on (field) field, value from company_support_value order by field, seq desc");
  const v = (f: string) => rows.find((r) => r.field === f)?.value ?? null;
  return { supportEmail: v("support_email"), supportPhone: v("support_phone") };
}

const ownerOnly = (isOwner: boolean | undefined): void => {
  if (!isOwner) throw new HttpError(403, "forbidden", "Only the Owner reads support messages.");
};

const READ = `select s.id, s.topic, s.text, coalesce(u.name, '') as "senderName", s.created_at as "sentAt"
                from support_message s
                join membership m on m.company_id = s.company_id and m.id = s.membership_id
                left join company_member_names() u on u.user_id = m.user_id`;

export function registerSupportRoutes(api: express.Router, route: Route): void {
  api.post("/support", route("company.read", async (req, a, c) => {
    const { topic, text } = parseSupportMessage(req.body);
    const id = randomUUID();
    // No RETURNING: the sender may not read the message back (only the Owner reads support_message).
    await c.query("insert into support_message (id, company_id, membership_id, topic, text) values ($1, app_company_id(), $2, $3, $4)", [id, a.membershipId, topic, text]);
    const sentAt = (await c.query<{ n: Date }>("select now() as n")).rows[0]!.n;
    // The audit row: who, when, the topic. Never the text.
    await c.query(
      "insert into audit_event (company_id, actor_user_id, action, table_name, record_id, after) values (app_company_id(), app_user_id(), 'insert', 'support_message', $1, $2::jsonb)",
      [id, JSON.stringify({ id, topic, membership_id: a.membershipId })],
    );
    // The Owner's bell, never the sender's own (recipientsOf and notify() hold the Owner-only rule again).
    await notify(c, {
      companyId: a.companyId,
      kind: "support_message",
      recipients: await recipientsOf(c, a.companyId, "support_message", { except: a.userId }),
      subject: { table: "support_message", id },
      payload: { topic, supportId: id },
    });
    return { status: 201, body: { id, sentAt: sentAt.toISOString() } };
  }));

  api.get("/support", route("company.read", async (_req, a, c) => {
    ownerOnly(a.isOwner);
    const { rows } = await c.query(`${READ} order by s.seq desc limit 200`);
    return { body: rows };
  }));
  api.get("/support/:id", route("company.read", async (req, a, c) => {
    ownerOnly(a.isOwner);
    const { rows } = await c.query(`${READ} where s.id = $1`, [idParam(req)]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    return { body: rows[0] };
  }));

  api.get("/company/support-contact", route("company.read", async (_req, a, c) => {
    const current = await storedSupportContact(c);
    // Every member reads the current contact (Help shows it); the history, with who changed it, is the Owner's and the Admin's.
    if (a.role !== "owner_admin") return { body: current };
    const history = await c.query("select seq, field, value as text, created_by, created_at from company_support_value order by seq");
    return { body: { ...current, history: history.rows } };
  }));
  api.put("/company/support-contact", route("company.configure", async (req, a, c) => {
    if (a.role !== "owner_admin") throw new HttpError(403, "forbidden", "Only the Owner or an Admin changes the support contact.");
    const body = (req.body ?? {}) as Record<string, unknown>;
    const keys = Object.keys(CONTACT_FIELDS) as (keyof typeof CONTACT_FIELDS)[];
    const sent = keys.filter((k) => body[k] !== undefined);
    if (sent.length === 0) throw new HttpError(400, "invalid", `Send at least one of ${keys.join(", ")}.`);
    const values = sent.map((k) => [k, parseSupportContact(k, body[k])] as const);
    for (const [k, v] of values) await c.query("insert into company_support_value (company_id, field, value) values (app_company_id(), $1, $2)", [CONTACT_FIELDS[k], v]);
    return { status: 201, body: await storedSupportContact(c) };
  }));
}
