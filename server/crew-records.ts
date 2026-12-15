import { canonicalJson, dollars, form1099View, formatDollars, isIsoDay, known, paidToCrewMember, unknown } from "@rooftec/domain";
import type express from "express";
import type { Request } from "express";
import type pg from "pg";

import type { Auth } from "./auth";
import { type Action, type Actor, can, HttpError } from "./authorize";
import type { BlobStore } from "./blob";
import { type Handler, idParam, revision, staleOrMissing } from "./http";
import { keyReused, storeJobDocument, uploadFingerprint } from "./job-documents";
import { rawUpload } from "./raw-upload";
import { idempotency, printable } from "./quotes";
import { sha256Hex } from "./quote-pdf";

/**
 * Crew records (T15, migration 028): the roster, a member's documents as files in a chain per kind (the head is the
 * current one), and the 1099 view. All of it is Owner/Admin only (crew.manage). No taxpayer number is read or stored:
 * a W-9 is only a file. The 1099 threshold is unknown here: the CPA decides.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;


/** The crew document kinds, and the job_document kind each is filed under (028: exemption files as exemption_certificate). */
const CREW_KINDS = { insurance_certificate: "insurance_certificate", w9: "w9", subcontract: "subcontract", workers_comp: "workers_comp", exemption: "exemption_certificate" } as const;
type CrewKind = keyof typeof CREW_KINDS;
const EXPIRY_KINDS: readonly CrewKind[] = ["insurance_certificate", "workers_comp", "exemption"];

interface MemberRow {
  id: string;
  display_name: string;
  trades: string[];
  user_id: string | null;
  pay_to: string | null;
  payment_terms: string | null;
  rate_override_cents: string | null;
  form_1099: boolean | null;
  active: boolean;
  revision: number;
}
const MEMBER_COLS = "id, display_name, trades, user_id, pay_to, payment_terms, rate_override_cents::text as rate_override_cents, form_1099, active, revision";

const memberView = (m: MemberRow) => ({
  id: m.id,
  displayName: m.display_name,
  trades: m.trades,
  userId: m.user_id,
  payTo: m.pay_to,
  paymentTerms: m.payment_terms,
  rateOverrideCents: m.rate_override_cents,
  rateOverride: m.rate_override_cents === null ? null : formatDollars(BigInt(m.rate_override_cents)),
  form1099: m.form_1099,
  active: m.active,
  revision: m.revision,
});

/** What the General contractor reads of a crew record: the rate override, never pay-to, terms, the 1099 flag or the documents (Carson, 2026-11-17). */
const rateView = (m: MemberRow) => ({
  id: m.id,
  displayName: m.display_name,
  trades: m.trades,
  userId: m.user_id,
  rateOverrideCents: m.rate_override_cents,
  rateOverride: m.rate_override_cents === null ? null : formatDollars(BigInt(m.rate_override_cents)),
  active: m.active,
  revision: m.revision,
});

interface DocRow {
  id: string;
  crew_member_id: string;
  kind: CrewKind;
  job_document_id: string;
  expires_on: string | null;
  supersedes_id: string | null;
  sha256: string;
  media_type: string;
  created_at: Date;
}
const DOC_SELECT = `select d.id, d.crew_member_id, d.kind, d.job_document_id, to_char(d.expires_on, 'YYYY-MM-DD') as expires_on, d.supersedes_id,
                           j.sha256, j.media_type, d.created_at
                      from crew_document d join job_document j on j.company_id = d.company_id and j.id = d.job_document_id`;
const docView = (d: DocRow) => ({
  id: d.id,
  crewMemberId: d.crew_member_id,
  kind: d.kind,
  jobDocumentId: d.job_document_id,
  expiresOn: d.expires_on,
  supersedesId: d.supersedes_id,
  sha256: d.sha256,
  mediaType: d.media_type,
  createdAt: d.created_at.toISOString(),
});
const HEAD = "not exists (select 1 from crew_document n where n.company_id = d.company_id and n.supersedes_id = d.id)";

function obj(body: unknown): Record<string, unknown> {
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "invalid", "Send a JSON object.");
  return body as Record<string, unknown>;
}
const optText = (v: unknown, key: string, max: number): string | null => {
  if (v === null) return null;
  if (typeof v !== "string" || !v.trim() || v.trim().length > max) throw new HttpError(400, "invalid", `${key} is text of 1 to ${max} characters, or null.`);
  return printable(v.trim(), key);
};
const trades = (v: unknown): string[] => {
  if (!Array.isArray(v) || v.length > 20) throw new HttpError(400, "invalid", "trades is a list of at most 20 trades.");
  return v.map((t) => {
    if (typeof t !== "string" || !t.trim() || t.trim().length > 60) throw new HttpError(400, "invalid", "each trade is 1 to 60 characters.");
    return t.trim();
  });
};
const rateCents = (v: unknown): string | null => {
  if (v === null) return null;
  if (typeof v !== "string") throw new HttpError(400, "invalid", 'rateOverride is dollars as text, for example "42.50", or null.');
  let c: bigint;
  try {
    c = dollars(v);
  } catch {
    throw new HttpError(400, "invalid", "rateOverride is dollars with at most 2 decimals; it is never rounded.");
  }
  if (c <= 0n || c > 100_000_000n) throw new HttpError(400, "invalid", "rateOverride is above zero and not absurdly large.");
  return c.toString();
};
const flag = (v: unknown): boolean | null => {
  if (v !== null && typeof v !== "boolean") throw new HttpError(400, "invalid", "form1099 is true, false or null (not set).");
  return v;
};

export function registerCrewRecordRoutes(api: express.Router, route: Route, deps: { db: pg.Pool; auth: Auth; blobs: BlobStore }): void {
  const { db, auth, blobs } = deps;

  async function w9OnFile(c: pg.PoolClient, memberId: string): Promise<boolean> {
    const { rows } = await c.query(`${DOC_SELECT} where d.crew_member_id = $1 and d.kind = 'w9' and ${HEAD}`, [memberId]);
    return rows.length > 0;
  }

  api.get("/crew-members", route("crew.rate", async (_req, actor, c) => {
    const { rows: members } = await c.query<MemberRow>(`select ${MEMBER_COLS} from crew_member order by lower(display_name), id`);
    if (!can(actor, "crew.manage")) return { body: { crewMembers: members.map(rateView) } };
    const { rows: docs } = await c.query<DocRow>(`${DOC_SELECT} where ${HEAD} order by d.kind, d.created_at`);
    return {
      body: {
        crewMembers: members.map((m) => {
          const own = docs.filter((d) => d.crew_member_id === m.id);
          return { ...memberView(m), w9OnFile: own.some((d) => d.kind === "w9"), documents: own.map(docView) };
        }),
      },
    };
  }));

  api.post("/crew-members", route("crew.manage", async (req, _actor, c) => {
    const b = obj(req.body);
    const key = idempotency(b);
    const name = typeof b.displayName === "string" && b.displayName.trim() && b.displayName.trim().length <= 120 ? printable(b.displayName.trim(), "displayName") : null;
    if (name === null) throw new HttpError(400, "invalid", "displayName is text of 1 to 120 characters.");
    const input = {
      displayName: name,
      trades: b.trades === undefined ? [] : trades(b.trades),
      userId: b.userId === undefined || b.userId === null ? null : typeof b.userId === "string" && b.userId ? b.userId : (() => { throw new HttpError(400, "invalid", "userId is a Crew login's id."); })(),
      payTo: b.payTo === undefined ? null : optText(b.payTo, "payTo", 200),
      paymentTerms: b.paymentTerms === undefined ? null : optText(b.paymentTerms, "paymentTerms", 200),
      rateOverrideCents: b.rateOverride === undefined ? null : rateCents(b.rateOverride),
      form1099: b.form1099 === undefined ? null : flag(b.form1099),
    };
    const requestSha256 = sha256Hex(canonicalJson(input));
    // Concurrent requests with one idempotency key run one after the other, so the later ones find the first's row and replay it.
    await c.query("select pg_advisory_xact_lock(hashtextextended('record:' || $1::text, 0))", [key]);
    const { rows: replay } = await c.query<MemberRow & { request_sha256: string }>(`select ${MEMBER_COLS}, request_sha256 from crew_member where idempotency_key = $1`, [key]);
    if (replay[0]) {
      if (replay[0].request_sha256 !== requestSha256) throw keyReused();
      return { body: { crewMember: memberView(replay[0]) } };
    }
    const { rows } = await c.query<MemberRow>(
      `insert into crew_member (company_id, display_name, trades, user_id, pay_to, payment_terms, rate_override_cents, form_1099, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6::bigint, $7, $8, $9) returning ${MEMBER_COLS}`,
      [input.displayName, input.trades, input.userId, input.payTo, input.paymentTerms, input.rateOverrideCents, input.form1099, key, requestSha256],
    );
    return { status: 201, body: { crewMember: memberView(rows[0]!) } };
  }));

  api.patch("/crew-members/:id", route("crew.rate", async (req, actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const rateOnly = !can(actor, "crew.manage");
    if (rateOnly && Object.keys(b).some((k) => k !== "rateOverride" && k !== "revision")) {
      throw new HttpError(403, "forbidden", "Your role changes a crew's rate override only: pay-to, terms and the roster are the Owner's or an Admin's.");
    }
    const rev = revision(b);
    const sets: string[] = [];
    const params: unknown[] = [];
    const set = (column: string, value: unknown, cast = "") => {
      params.push(value);
      sets.push(`${column} = $${params.length}${cast}`);
    };
    if (b.displayName !== undefined) {
      const v = optText(b.displayName, "displayName", 120);
      if (v === null) throw new HttpError(400, "invalid", "displayName is text of 1 to 120 characters.");
      set("display_name", v);
    }
    if (b.trades !== undefined) set("trades", trades(b.trades));
    if (b.payTo !== undefined) set("pay_to", optText(b.payTo, "payTo", 200));
    if (b.paymentTerms !== undefined) set("payment_terms", optText(b.paymentTerms, "paymentTerms", 200));
    if (b.rateOverride !== undefined) set("rate_override_cents", rateCents(b.rateOverride), "::bigint");
    if (b.form1099 !== undefined) set("form_1099", flag(b.form1099));
    if (b.active !== undefined) {
      if (typeof b.active !== "boolean") throw new HttpError(400, "invalid", "active is true or false.");
      set("active", b.active);
    }
    if (sets.length === 0) throw new HttpError(400, "invalid", "Send at least one field to change.");
    params.push(id, rev);
    const { rows } = await c.query<MemberRow>(
      `update crew_member set ${sets.join(", ")} where id = $${params.length - 1} and revision = $${params.length} returning ${MEMBER_COLS}`,
      params,
    );
    if (!rows[0]) return staleOrMissing(c, "crew_member", id);
    return { body: { crewMember: rateOnly ? rateView(rows[0]) : memberView(rows[0]) } };
  }));

  // A member's document: a file in the blob store and a crew_document row that supersedes the current one of its kind.
  api.post(
    "/crew-members/:id/documents",
    rawUpload({ db, auth }, "crew.manage", async (req: Request, _actor: Actor, c, file) => {
      const memberId = idParam(req);
      const kind = String(req.headers["x-rooftec-kind"] ?? "") as CrewKind;
      if (!Object.keys(CREW_KINDS).includes(kind)) throw new HttpError(400, "invalid", `x-rooftec-kind must be one of ${Object.keys(CREW_KINDS).join(", ")}.`);
      const expiresRaw = req.headers["x-rooftec-expires-on"];
      let expiresOn: string | null = null;
      if (expiresRaw !== undefined) {
        if (typeof expiresRaw !== "string" || !isIsoDay(expiresRaw)) throw new HttpError(400, "invalid", "x-rooftec-expires-on is a day, YYYY-MM-DD.");
        if (!EXPIRY_KINDS.includes(kind)) throw new HttpError(400, "invalid", `A ${kind} has no expiry date.`);
        expiresOn = expiresRaw;
      }
      const supRaw = req.headers["x-rooftec-supersedes"];
      let supersedesId: string | null = null;
      if (supRaw !== undefined) {
        if (typeof supRaw !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(supRaw)) {
          throw new HttpError(400, "invalid", "x-rooftec-supersedes is the id of the member's current document of this kind.");
        }
        supersedesId = supRaw.toLowerCase();
      }
      const { rows: member } = await c.query("select 1 from crew_member where id = $1", [memberId]);
      if (!member[0]) throw new HttpError(404, "not_found", "Not found.");
      const requestSha256 = sha256Hex(canonicalJson({ crewMemberId: memberId, kind, sha256: sha256Hex(file.bytes), mediaType: file.mediaType, expiresOn, supersedesId }));
      await c.query("select pg_advisory_xact_lock(hashtextextended('record:' || $1::text, 0))", [file.key]);
      const { rows: replay } = await c.query<DocRow & { request_sha256: string }>(
        `${DOC_SELECT.replace("j.sha256,", "d.request_sha256, j.sha256,")} where d.idempotency_key = $1`,
        [file.key],
      );
      if (replay[0]) {
        if (replay[0].request_sha256 !== requestSha256) throw keyReused();
        return { body: { document: docView(replay[0]) } };
      }
      const stored = await storeJobDocument(c, blobs, {
        crewMemberId: memberId,
        kind: CREW_KINDS[kind],
        bytes: file.bytes,
        mediaType: file.mediaType,
        key: `${file.key}:file`,
        requestSha256: uploadFingerprint({ crewMemberId: memberId }, CREW_KINDS[kind], file.bytes, file.mediaType),
      });
      const { rows } = await c.query<{ id: string }>(
        `insert into crew_document (company_id, crew_member_id, kind, job_document_id, expires_on, supersedes_id, idempotency_key, request_sha256)
         values (app_company_id(), $1, $2, $3, $4, $5, $6, $7) returning id`,
        [memberId, kind, stored.document.id, expiresOn, supersedesId, file.key, requestSha256],
      );
      const { rows: made } = await c.query<DocRow>(`${DOC_SELECT} where d.id = $1`, [rows[0]!.id]);
      return { status: 201, body: { document: docView(made[0]!) } };
    }),
  );

  // The 1099 view: the flag and the W-9 as recorded, and what the member was paid from the paid cost entries that name them (A11),
  // every paid entry added (an entry that names the one it corrects replaces it), for one tax year (the year of the original entry's date). With no paid entry, or an unknown paid amount, the amount reads "unknown", never zero. No threshold is worked out.
  api.get("/crew-members/:id/1099", route("crew.manage", async (req, _actor, c) => {
    const id = idParam(req);
    const { rows: member } = await c.query<{ form_1099: boolean | null }>("select form_1099 from crew_member where id = $1", [id]);
    if (!member[0]) throw new HttpError(404, "not_found", "Not found.");
    // The tax year: the calendar year (Central time) of the original entry's date (there is no paid-date column: CPA); the route takes ?year=, the current year by default.
    const rawYear = req.query.year;
    if (rawYear !== undefined && !(typeof rawYear === "string" && /^20[0-9]{2}$/.test(rawYear))) {
      throw new HttpError(400, "invalid", "year is a four-digit calendar year.", { field: "year" });
    }
    const { rows: nowYear } = await c.query<{ y: number }>("select extract(year from now() at time zone (select time_zone from company where id = app_company_id()))::int as y");
    const year = rawYear === undefined ? nowYear[0]!.y : Number(rawYear);
    // Every paid entry that names the member, all years: a correction is resolved first (the same resolution the direct costs use), and
    // the year filter then reads the original entry's year, so a December payment corrected in January counts in December's year.
    const { rows: entries } = await c.query<{ id: string; line_key: string; amount_cents: string | null; unknown_reason: string | null; corrects_id: string | null; year: number }>(
      `select id, line_key, amount_cents::text, unknown_reason, corrects_id, extract(year from created_at at time zone (select time_zone from company where id = app_company_id()))::int as year
         from cost_entry where crew_member_id = $1 and state = 'paid' order by created_at, created_xact, id`,
      [id],
    );
    const paid = paidToCrewMember(
      entries.map((e) => ({
        id: e.id,
        lineKey: e.line_key,
        state: "paid" as const,
        amount: e.amount_cents === null ? unknown(e.unknown_reason ?? "amount not known") : known(BigInt(e.amount_cents)),
        correctsId: e.corrects_id,
        year: e.year,
      })),
      year,
    );
    // form1099View echoes the amount it is given; the reply below shows the Maybe, so a placeholder never reaches it.
    const v = form1099View({ paid: paid.known ? paid.value : 0n, form1099: member[0].form_1099, w9OnFile: await w9OnFile(c, id) });
    return {
      body: {
        year,
        paid: paid.known ? { known: true, cents: paid.value.toString(), dollars: formatDollars(paid.value) } : { known: false, reason: paid.reason },
        reportable: v.reportable,
        w9: v.w9,
        threshold: v.threshold,
      },
    };
  }));
}
