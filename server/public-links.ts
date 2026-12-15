import { createHash } from "node:crypto";

import {
  type AgreementStoredState,
  type DeliveryFile,
  type LinkPurpose,
  type VersionState,
  canonicalJson,
  contractFromCanonical,
  formatLongDay,
  linkAccess,
  linkClosed,
  localTimeText,
  unprintableCharacters,
} from "@rooftec/domain";
import express, { type NextFunction, type Request, type Response } from "express";
import type pg from "pg";

import { HttpError } from "./authorize";
import { ISO_US, localTimes } from "./clocks";
import { type LinkTenant, withLinkTenant } from "./db";
import type { RequestPool } from "./db-logins";

/**
 * The customer's public link (T13; FX15-f): /l#t=<token> in the browser, the token sent only in the X-Rooftec-Link
 * header, never in a path (proxies log paths). The server hashes it and resolve_signed_link() names the company, the
 * link and its state; only a live link gets a signed link context (withLinkTenant), and every read is then under
 * row-level security. Unknown answers 404, expired or revoked 410, a closed version, a voided agreement, another
 * version of the project accepted (F-A), or a signing link whose agreement is executed or cancelled (review F13) 410;
 * a file the link was not issued with 403, a review link's file or signature before this link's own consent 403. What a link reads is left to these routes for the pilot (F-D):
 * tests/unit/public-link-sql.test.ts holds their SQL to the tables they read today.
 *
 * A38a: a link may also carry one stored paper of an agreement (a change order, a certificate, a warranty, an invoice, a receipt or a credit memo).
 * Such a link is a documents link: it never consents or signs, serves that paper's own file and nothing live, and answers 410 not_current once
 * the paper was superseded or voided (link_paper_current(), migration 112).
 *
 * The signing page is simulated until counsel approves it: consent and a typed name are recorded as simulated evidence
 * and never move the agreement or the version (CG4, invariant 10). GETs run read-only. Responses are no-store,
 * no-referrer and noindex; a body is at most 4 kB.
 */

const sha256Hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

const FILE_TITLES: Record<DeliveryFile["kind"], string> = {
  customer_quote: "Quote",
  contract: "Roof replacement agreement",
  notice: "Notice of cancellation (two copies)",
  execution_record: "Execution record",
  // A38a: a link may carry a money paper, a change order, a certificate or a warranty (each its own stored paper, nothing live).
  invoice: "Invoice",
  receipt: "Payment receipt",
  credit_memo: "Credit memo",
  change_order: "Change order",
  completion_certificate: "Certificate of completion",
  warranty: "Warranty",
};

/** A38a: the file kinds that are one stored paper of an agreement, not the quote or the agreement's own papers. A link carrying the notice alone (a cancellation_notice delivery) is one: it stays while the agreement is not voided. */
const PAPER_KINDS: ReadonlySet<string> = new Set(["change_order", "completion_certificate", "warranty", "invoice", "receipt", "credit_memo", "notice"]);
const isPaperLink = (l: LinkRead) => l.files.length === 1 && PAPER_KINDS.has(l.files[0]!.kind);

interface LinkRead {
  id: string;
  project_id: string;
  version_id: string;
  agreement_id: string | null;
  project_contact_id: string;
  purpose: LinkPurpose;
  files: DeliveryFile[];
  expires_at: string;
  expires_day: string;
  version_state: VersionState;
  superseded: boolean;
  valid_until: string | null;
  today: string;
  agreement_state: AgreementStoredState | null;
  contract_sha256: string | null;
  notice_sha256: string | null;
  option_id: string;
  time_zone: string;
  /** The job's zone (project_time_zone: its area's, else the company's): the zone a price's last day and a link's expiry day are read in (A60e). */
  job_zone: string;
  consented: boolean;
  other_accepted: boolean;
}

async function readLink(c: pg.PoolClient, link: LinkTenant): Promise<LinkRead> {
  const { rows } = await c.query<LinkRead>(
    `select l.id, l.project_id, l.version_id, l.agreement_id, l.project_contact_id, l.purpose, l.files, ${ISO_US("l.expires_at")} as expires_at,
            to_char(((l.expires_at at time zone project_time_zone(l.company_id, l.project_id)) - interval '1 day')::date, 'YYYY-MM-DD') as expires_day,
            v.state as version_state, v.option_id,
            exists (select 1 from estimate_version s where s.company_id = v.company_id and s.supersedes_id = v.id) as superseded,
            to_char(v.valid_until, 'YYYY-MM-DD') as valid_until, to_char((now() at time zone project_time_zone(l.company_id, l.project_id))::date, 'YYYY-MM-DD') as today,
            a.state as agreement_state, a.contract_sha256, a.notice_sha256, co.time_zone, project_time_zone(l.company_id, l.project_id) as job_zone,
            exists (select 1 from evidence e where e.kind = 'e_records_consent' and e.subject_table = 'project_contact'
                      and e.subject_id = l.project_contact_id::text and (e.detail ->> 'link_id') = l.id::text) as consented,
            project_has_accepted_version(l.company_id, l.project_id, l.version_id) as other_accepted
       from signed_link l
       join estimate_version v on v.company_id = l.company_id and v.id = l.version_id
       join company co on co.id = l.company_id
       left join agreement a on a.company_id = l.company_id and a.id = l.agreement_id
      where l.id = $1`,
    [link.linkId],
  );
  if (!rows[0]) throw new HttpError(404, "link_unavailable", "This link is not available.");
  return rows[0];
}

/**
 * A38a: a paper link is not current once its paper was superseded or voided (link_paper_current(), migration 112: the change version voided
 * or replaced, the certificate or warranty replaced, the invoice corrected by a credit memo, the receipt's payment reversed, any paper of a
 * voided agreement). It answers 410 not_current. These links do not close because another version of the project was accepted: the paper
 * is the stored one, and an accepted change is the usual end of a change order's own life.
 */
async function refuseNotCurrent(c: pg.PoolClient, l: LinkRead): Promise<void> {
  const { rows } = await c.query<{ ok: boolean }>("select link_paper_current($1) as ok", [l.id]);
  if (rows[0]?.ok !== true) throw new HttpError(410, "not_current", "This link is no longer current. Ask your contractor for your current documents.");
}

/** The zone's name as the page says it, by the abbreviation the job's zone has at the link's expiry (US zones only, CLK-2). */
const ZONE_NAMES: Record<Awaited<ReturnType<typeof localTimes>>[number]["zone"], string> = {
  EST: "Eastern standard time",
  EDT: "Eastern daylight time",
  CST: "Central standard time",
  CDT: "Central daylight time",
  MST: "Mountain standard time",
  MDT: "Mountain daylight time",
  PST: "Pacific standard time",
  PDT: "Pacific daylight time",
  AKST: "Alaska standard time",
  AKDT: "Alaska daylight time",
  HST: "Hawaii-Aleutian standard time",
};

const closedOf = (l: LinkRead) =>
  linkClosed({
    purpose: l.purpose,
    versionState: l.version_state,
    superseded: l.superseded,
    validUntil: l.valid_until,
    today: l.today,
    agreementState: l.agreement_state,
    otherAccepted: l.other_accepted,
  });

function refuse(access: ReturnType<typeof linkAccess>): void {
  if (access.ok) return;
  const messages: Record<string, string> = {
    link_unavailable: "This link is not available.",
    link_expired: "This link has expired. Ask your contractor for a new one.",
    link_revoked: "This link was withdrawn by your contractor.",
    link_closed: "This link is no longer current. Ask your contractor for your current documents.",
    wrong_purpose: "This link does not do that.",
    wrong_audience: "That file is not part of this link.",
    consent_required: "Agree to receive the documents electronically first.",
  };
  throw new HttpError(access.status, access.code, messages[access.code]!);
}

/** The router mounted at /api/public/link, before the API's own JSON parser, so its 4 kB limit is the one that applies. */
export function registerPublicLinkRoutes(db: RequestPool): express.Router {
  const router = express.Router();
  router.use((_req, res, next) => {
    res.setHeader("cache-control", "no-store");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("x-robots-tag", "noindex");
    next();
  });
  router.use(express.json({ limit: "4kb" }));

  const tokenHash = (req: Request): string => {
    const token = req.headers["x-rooftec-link"];
    // Not a token's shape: no lookup at all (withLinkTenant answers unknown for a hash that is not 64 hex).
    return typeof token === "string" && /^[A-Za-z0-9_-]{20,100}$/.test(token) ? sha256Hex(token) : "";
  };

  const run =
    <T>(readOnly: boolean, fn: (c: pg.PoolClient, link: LinkTenant, req: Request) => Promise<T>, send: (res: Response, value: T) => void) =>
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const out = await withLinkTenant(db, tokenHash(req), { readOnly }, (c, link) => fn(c, link, req));
        if (out.status !== "live") refuse(linkAccess({ state: out.status, purpose: "documents", action: "read", closed: false }));
        else send(res, out.value);
      } catch (error) {
        next(error);
      }
    };

  // What the page shows: the contractor's identity block, the property, the files with their full SHA-256, the purpose.
  // For a link to an agreement, the identity block is the one its contract and notice print (where a cancellation is
  // sent), never the company row as it is now (review F26); a quote link shows the company's current block. A link's
  // simulated signature, once recorded, is shown instead of the form (review F23).
  router.get(
    "/",
    run(
      true,
      async (c, link) => {
        const l = await readLink(c, link);
        const paper = isPaperLink(l);
        if (paper) await refuseNotCurrent(c, l);
        refuse(linkAccess({ state: "live", purpose: l.purpose, action: "read", closed: paper ? false : closedOf(l) }));
        const { rows: co } = await c.query<{ name: string; legal_name: string | null; legal_address: string | null; city_license_no: string | null; excise_license_no: string | null }>(
          "select name, legal_name, legal_address, city_license_no, excise_license_no from company",
        );
        const { rows: contract } = await c.query<{ document_json: string }>("select document_json from agreement_document where agreement_id = $1 and kind = 'contract'", [l.agreement_id]);
        const printed = contract[0] ? contractFromCanonical(contract[0].document_json).contractor : null;
        const { rows: signed } = await c.query<{ typed_name: string; at: string }>(
          `select typed_name, ${ISO_US("signed_at_stated")} as at from agreement_signature where link_id = $1 and method = 'signing_page'`,
          [l.id],
        );
        const { rows: prop } = await c.query<{ address_line: string | null; unit: string | null; city: string | null }>(
          "select pr.address_line, pr.unit, pr.city from project p join property pr on pr.company_id = p.company_id and pr.id = p.property_id where p.id = $1",
          [l.project_id],
        );
        const p = prop[0];
        const expires = (await localTimes(c, l.job_zone, [l.expires_at]))[0]!;
        const shown = (v: string | null | undefined) => v ?? "not set";
        const signedAt = signed[0] ? (await localTimes(c, l.time_zone, [signed[0].at]))[0]! : null;
        // A38 T1: an invoice link also says what its own invoice asked for now and whom it is payable to: the stored row of the file this link
        // carries (never the job's latest invoice or the ledger). An unset figure stays null (unknown is not zero).
        const invoiceFile = paper && l.files[0]!.kind === "invoice" ? l.files[0]! : null;
        let invoice: { dueNowCents: string | null; payee: string } | undefined;
        if (invoiceFile) {
          const { rows: due } = await c.query<{ due: string | null }>(
            "select due_now_cents::text as due from payment_document where agreement_id = $1 and kind::text = 'invoice' and sha256 = $2",
            [l.agreement_id, invoiceFile.sha256],
          );
          invoice = { dueNowCents: due[0]?.due ?? null, payee: co[0]?.name ?? "" };
        }
        return {
          purpose: l.purpose,
          simulated: l.purpose === "review_and_sign",
          ...(invoice ? { invoice } : {}),
          contractor: printed
            ? { legalName: printed.legalName, address: printed.address, cityLicenseNo: printed.cityLicense, exciseLicenseNo: printed.exciseLicense }
            : {
                legalName: shown(co[0]?.legal_name),
                address: shown(co[0]?.legal_address),
                cityLicenseNo: shown(co[0]?.city_license_no),
                exciseLicenseNo: shown(co[0]?.excise_license_no),
              },
          signed: signed[0] && signedAt ? { typedName: signed[0].typed_name, at: localTimeText(signedAt), simulated: true } : null,
          property: p ? [p.address_line, p.unit, p.city].filter((x): x is string => typeof x === "string" && x.trim() !== "").join(", ") || "address not recorded" : "address not recorded",
          files: l.files.map((f) => ({ kind: f.kind, title: FILE_TITLES[f.kind], sha256: f.sha256 })),
          expires: { day: l.expires_day, text: `Works until the end of ${formatLongDay(l.expires_day)} (${ZONE_NAMES[expires.zone]})` },
          consented: l.consented,
          wording: "pending counsel",
        };
      },
      (res, body) => res.status(200).json(body),
    ),
  );

  // A file the link was issued with, as stored.
  router.get(
    "/files/:sha256",
    run(
      true,
      async (c, link, req) => {
        const want = String(req.params.sha256);
        if (!/^[0-9a-f]{64}$/.test(want)) throw new HttpError(404, "not_found", "Not found.");
        const l = await readLink(c, link);
        const file = l.files.find((f) => f.sha256 === want) ?? null;
        const paper = isPaperLink(l);
        if (paper) await refuseNotCurrent(c, l);
        refuse(linkAccess({ state: "live", purpose: l.purpose, action: "file", closed: paper ? false : closedOf(l), fileBound: file !== null, consented: l.consented }));
        const kind = file!.kind;
        const { rows } =
          kind === "customer_quote"
            ? await c.query<{ pdf: Buffer }>("select pdf from estimate_document where version_id = $1 and sha256 = $2", [l.version_id, want])
            : kind === "change_order"
              ? await c.query<{ pdf: Buffer }>("select pdf from estimate_document where version_id = $1 and kind = 'change_order' and sha256 = $2", [l.version_id, want])
              : kind === "completion_certificate" || kind === "warranty"
                ? await c.query<{ pdf: Buffer }>("select pdf from closeout_document where agreement_id = $1 and kind = $2 and sha256 = $3", [l.agreement_id, kind, want])
                : kind === "invoice" || kind === "receipt" || kind === "credit_memo"
                  ? await c.query<{ pdf: Buffer }>("select pdf from payment_document where agreement_id = $1 and kind::text = $2 and sha256 = $3", [l.agreement_id, kind, want])
                  : await c.query<{ pdf: Buffer }>("select pdf from agreement_document where agreement_id = $1 and kind = $2 and sha256 = $3", [l.agreement_id, kind, want]);
        if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
        return { bytes: rows[0].pdf, sha256: want, kind: file!.kind };
      },
      (res, out) => {
        res.status(200);
        res.setHeader("content-type", "application/pdf");
        res.setHeader("content-length", String(out.bytes.length));
        res.setHeader("content-disposition", `inline; filename="${out.kind}.pdf"`);
        res.setHeader("x-rooftec-document-sha256", out.sha256);
        res.setHeader("x-content-type-options", "nosniff");
        res.end(out.bytes);
      },
    ),
  );

  // The review link's consent to electronic records (simulated; wording pending counsel). Once per link.
  router.post(
    "/consent",
    run(
      false,
      async (c, link) => {
        const first = await readLink(c, link);
        if (isPaperLink(first)) await refuseNotCurrent(c, first);
        refuse(linkAccess({ state: "live", purpose: first.purpose, action: "consent", closed: isPaperLink(first) ? false : closedOf(first) }));
        // Concurrent taps take the quote-chain locks first (as /sign does) and read again: one consent per link (review
        // F36); evidence_one_link_consent holds it in the database too.
        await c.query("select lock_quote_chain($1, $2)", [first.project_id, first.option_id]);
        const l = await readLink(c, link);
        if (l.consented) return { status: 200, consented: true };
        await c.query(
          `insert into evidence (company_id, kind, capability_mode, subject_table, subject_id, detail)
           values (app_company_id(), 'e_records_consent', 'simulated', 'project_contact', $1, $2)`,
          [l.project_contact_id, JSON.stringify({ channel: "link", wording: "pending counsel" })],
        );
        return { status: 201, consented: true };
      },
      (res, out) => res.status(out.status).json({ consented: out.consented, simulated: true, wording: "pending counsel" }),
    ),
  );

  // The simulated signature: the signer is the link's audience (no id is read from the body). It never moves the
  // agreement or the version; a replay with the same key returns the first row.
  router.post(
    "/sign",
    run(
      false,
      async (c, link, req) => {
        const b = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
        const l = await readLink(c, link);
        if (isPaperLink(l)) await refuseNotCurrent(c, l);
        refuse(linkAccess({ state: "live", purpose: l.purpose, action: "sign", closed: isPaperLink(l) ? false : closedOf(l), consented: l.consented }));
        const typed = typeof b.typedName === "string" ? b.typedName.normalize("NFC").trim() : "";
        if (typed.length < 1 || typed.length > 120) throw new HttpError(400, "invalid", "Type your name, 1 to 120 characters.");
        const bad = unprintableCharacters(typed);
        if (bad.length > 0) throw new HttpError(400, "invalid", `Your name holds ${bad.join(", ")}, which the documents cannot print.`);
        const shown = b.shownDocumentSha256;
        if (typeof shown !== "string" || !/^[0-9a-f]{64}$/.test(shown)) throw new HttpError(400, "invalid", "shownDocumentSha256 is the fingerprint of the agreement you read.");
        const clientKey = b.idempotencyKey;
        if (typeof clientKey !== "string" || clientKey.length < 8 || clientKey.length > 200) throw new HttpError(400, "invalid", "idempotencyKey must be 8 to 200 characters.");
        if (shown !== l.contract_sha256) throw new HttpError(409, "document_mismatch", "That is not the agreement this link carries.");
        const key = `link:${link.linkId}:${clientKey}`;
        const requestSha256 = sha256Hex(canonicalJson({ typedName: typed, shownDocumentSha256: shown }));
        // The quote-chain locks first, as every signature's guard takes them: replays and races see each other.
        await c.query("select lock_quote_chain($1, $2)", [l.project_id, l.option_id]);
        const { rows: replay } = await c.query<{ id: string; request_sha256: string }>("select id, request_sha256 from agreement_signature where idempotency_key = $1", [key]);
        if (replay[0]) {
          if (replay[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", "This key was already used for a different signature.");
          return { status: 200, id: replay[0].id };
        }
        // One simulated signature per link: a revisit, or a loop of fresh keys, gets the first row back (review F23).
        const { rows: earlier } = await c.query<{ id: string }>("select id from agreement_signature where link_id = $1 and method = 'signing_page'", [link.linkId]);
        if (earlier[0]) return { status: 200, id: earlier[0].id };
        // A33b3: nothing new signs a Spanish paper, or any paper once the job's sales language is Spanish, until a lawyer approves the Spanish wording
        // (the same hold and reason as server/agreements.ts refuseSpanishAgreement, read inline: this file imports nothing from it). It runs after the
        // replay and the one-per-link lookups, so a signature recorded before the switch still answers its stored result, and before the only write.
        // The page and its files stay readable; a link issued before the switch signs again if the job goes back to English. A paper stored before the
        // wording record (a null record) is English.
        const { rows: held } = await c.query<{ spanish: boolean }>(
          `select (select p.sales_language::text = 'es' from project p where p.id = $1)
               or exists (select 1 from agreement_document d, jsonb_array_elements(case when jsonb_typeof(d.wording_record) = 'array' then d.wording_record else '[]'::jsonb end) w
                           where d.agreement_id = $2 and w ->> 'language' = 'es') as spanish`,
          [l.project_id, l.agreement_id],
        );
        if (held[0]?.spanish === true) {
          throw new HttpError(409, "spanish_wording_not_lawyer_approved", "A lawyer has not approved the Spanish wording yet.", { wordKey: "app.agreement-gate-spanish-wording-not-lawyer-approved" });
        }
        const { rows } = await c.query<{ id: string }>(
          `insert into agreement_signature (company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, method, capability_mode,
             signed_at_stated, typed_name, link_id, idempotency_key, request_sha256, created_xact)
           values (app_company_id(), $1, $2, $3, $4, $5, 'signing_page', 'simulated', now(), $6, $7, $8, $9, 0) returning id`,
          [l.agreement_id, l.version_id, l.project_contact_id, l.contract_sha256, l.notice_sha256, typed, link.linkId, key, requestSha256],
        );
        return { status: 201, id: rows[0]!.id };
      },
      (res, out) =>
        res.status(out.status).json({
          recorded: "simulated",
          signatureId: out.id,
          counts: false,
          message: "Recorded as a simulated signature. It does not sign the agreement.",
        }),
    ),
  );

  return router;
}
