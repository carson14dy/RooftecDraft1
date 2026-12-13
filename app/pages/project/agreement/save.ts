// What the Agreement page's sheets send (A33c2): Prepare the agreement (and its preview), a signed return, a notice acknowledgment, a signed copy a Sales member attaches, e-records consent, the oral notice,
// Countersign and execute, the void and the company identity, each by the routes the old screen used (server/agreements.ts, server/api.ts) with the same bodies. `planSheet` is pure (a sheet's typed values become
// one plan, or the problems in words); `runSheet` sends it with an injected `fetch`, so the tests run it without a network. A day or a time is typed as the design draws it ("Dec 9, 1:55 pm") or as ISO text,
// and a time is read in the agreement's zone (CLK-1), never the browser's. One idempotency key per intent: the page keeps it until the typed values change or the write is done. Nothing is invented: a signer is
// a contact already on the job, and a value the person did not give stays unset.
import { PHOTO_MAX_BYTES, type SignerRelationship } from "@rooftec/domain";

import { newKey } from "../../../lib/api";
import type { AgreementPage, CompanyBody } from "./data";
import { parseDay, zonedToIso } from "../payments/save";
import { ANSWERS, METHOD, PAPER, REL, ROUTES, SOURCE, SOURCES, type Sheet } from "./ui";
import { t, tp } from "./words";

export { newKey };
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** A file the person chose: what the upload needs of it. */
export interface FileLike {
  name: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface Env {
  ui: { sheet: Sheet | "attach"; f: Record<string, string>; signer: string; sigId: string };
  page: AgreementPage;
  /** The company record (GET /api/company), read for the Owner or an Admin; null when it was not read. */
  company: CompanyBody | null;
  file: FileLike | null;
  today: string;
  /** One idempotency key for this intent. */
  key: string;
}

export type Plan =
  | {
      ok: true;
      kind: Sheet | "attach" | "preview";
      /** The request to send; null for an attach, which only stores the file. */
      request: { method: "POST" | "PATCH"; path: string; body: Record<string, unknown> } | null;
      /** A file to store first (the returns route); its id goes into the request body as `returnedFileId`. */
      upload?: { agreementId: string; purpose: "signature" | "acknowledgment"; file: FileLike; optional: boolean };
      /** The signer (their project contact id) the sheet was about, when it was about one. */
      signer?: string;
    }
  | { ok: false; err: Record<string, string>; msg: string };

const bad = (err: Record<string, string>, msg = ""): Plan => {
  const keys = Object.keys(err).filter((k) => err[k]);
  return { ok: false, err, msg: msg || (keys.length === 1 ? err[keys[0]!]! : t("Fix the marked fields. Nothing was saved.")) };
};

const ACCEPTED = ["application/pdf", "image/jpeg", "image/png"];
const norm = (s: string | undefined) => String(s ?? "").trim();
const lowerEq = (a: string, b: string) => a.normalize("NFC").trim().toLowerCase() === b.normalize("NFC").trim().toLowerCase();

/**
 * A typed day and time ("Dec 9, 1:55 pm", "12/9 13:55", "2026-12-09 13:55" or "2026-12-09T13:55") as an instant, in the agreement's zone. A day with no time, or text that is not a day and time, is null.
 */
export function parseWhen(text: string, today: string, zone: string): string | null {
  const s = norm(text);
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?\s*$/i.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = m[4]?.toLowerCase();
  if (min > 59 || h > 23 || (ap && (h < 1 || h > 12))) return null;
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  const day = parseDay(s.slice(0, m.index).replace(/[,\sT]+$/, ""), today);
  if (!day) return null;
  try {
    return zonedToIso(`${day}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:${m[3] ?? "00"}`, zone);
  } catch (e) {
    throw e instanceof Error ? e : new Error(t("Enter the day and time."));
  }
}

/** A typed time as an instant, or the problem in words; a day that has not come yet (by the company's own today) is refused. */
function when(f: Record<string, string>, k: string, e: Env, err: Record<string, string>): string | null {
  let iso: string | null = null;
  try {
    iso = parseWhen(f[k] ?? "", e.today, e.page.agreement?.timeZone ?? e.page.company.timeZone);
  } catch (x) {
    err[k] = x instanceof Error ? x.message : t("Enter the day and time.");
    return null;
  }
  if (!iso) err[k] = t("Enter the day and time, like Dec 9, 1:55 pm.");
  else if (new Intl.DateTimeFormat("en-CA", { timeZone: e.page.agreement?.timeZone ?? e.page.company.timeZone }).format(new Date(iso)) > e.today) err[k] = t("That time is in the future.");
  return iso;
}

const relOf = (label: string): SignerRelationship | null => (Object.entries(REL).find(([, v]) => v === label)?.[0] as SignerRelationship | undefined) ?? null;
const answerOf = (label: string): "yes" | "no" | "unknown" => (label === ANSWERS[0] ? "yes" : label === ANSWERS[1] ? "no" : "unknown");
const keyOfLabel = (table: Record<string, string>, label: string): string | null => Object.entries(table).find(([, v]) => v === label)?.[0] ?? null;

function checkFile(file: FileLike | null, err: Record<string, string>, required: boolean): void {
  if (!file) {
    if (required) err.file = t("Choose the file of the signed paper.");
    return;
  }
  if (!ACCEPTED.includes(file.type)) err.file = t("Choose a PDF, JPEG or PNG of the signed paper.");
  else if (file.size > PHOTO_MAX_BYTES) err.file = t("The file is larger than 50 MB. Choose a smaller one.");
}

/** The one request a sheet's Save makes, or its problems. `preview` plans the same body as Prepare, with no key. */
export function planSheet(e: Env, as: "save" | "preview" = "save"): Plan {
  const f = e.ui.f;
  const page = e.page;
  const a = page.agreement;
  const sheet = e.ui.sheet;
  const err: Record<string, string> = {};
  const noAgreement = (): Plan => bad({}, t("There is no agreement to record on. Nothing was saved."));
  switch (sheet) {
    case "p50": {
      const v = page.eligibleVersions.at(-1);
      if (!v) return bad({}, t("Approve a version on the Quote tab first."));
      const first = page.contacts[0];
      if (!first) return bad({}, t("No owner or signer contact on this job."));
      const rel0 = relOf(norm(f.rel0));
      if (!rel0) err.rel0 = t("Choose how this signer relates to the property.");
      const signers: Array<{ projectContactId: string; relationship: SignerRelationship }> = rel0 ? [{ projectContactId: first.projectContactId, relationship: rel0 }] : [];
      const other = norm(f.name1);
      if (other) {
        // Another signer is a contact already on the job (the old form's checkbox list): matched by name, never made up here.
        const matches = page.contacts.slice(1).filter((c) => lowerEq(c.name, other));
        const rel1 = relOf(norm(f.rel1));
        if (matches.length === 0) err.name1 = tp("No contact named {1} is on this job. Add them on the Lead tab first.", other);
        else if (matches.length > 1) err.name1 = tp("More than one contact is named {1}. Nothing was saved.", other);
        else if (!rel1) err.rel1 = t("Choose how the other signer relates to the property.");
        else signers.push({ projectContactId: matches[0]!.projectContactId, relationship: rel1 });
      }
      const paper = keyOfLabel(PAPER, norm(f.paper));
      if (!paper) err.paper = t("Choose the paper of record.");
      let ownerCheck: { source: string; on: string } | null = null;
      const how = norm(f.ownHow);
      if (how && how !== SOURCES[0]) {
        const source = keyOfLabel(SOURCE, how);
        const on = parseDay(norm(f.ownDay), e.today);
        if (!source) err.ownHow = t("Choose how ownership was checked.");
        else if (!on) err.ownDay = t("Enter the day of the ownership check, or choose Not recorded.");
        else if (on > e.today) err.ownDay = t("The ownership check cannot be on a day that has not come.");
        else ownerCheck = { source, on };
      }
      if (Object.keys(err).length) return bad(err);
      // Unknown is the default and is sent as what it is; nothing is worked out from the funding.
      const body: Record<string, unknown> = { signers, paperOfRecord: paper, ownerCheck, stormAnswer: answerOf(norm(f.storm)), insuranceAnswer: answerOf(norm(f.ins)) };
      return as === "preview"
        ? { ok: true, kind: "preview", request: { method: "POST", path: `/api/quote-versions/${v.id}/agreements/preview`, body } }
        : { ok: true, kind: "p50", request: { method: "POST", path: `/api/quote-versions/${v.id}/agreements`, body: { idempotencyKey: e.key, ...body } } };
    }
    case "p51": {
      if (!a) return noAgreement();
      const s = a.signers.find((x) => x.projectContactId === e.ui.signer);
      if (!s) return bad({}, t("That signer is not on this agreement. Nothing was saved."));
      const method = keyOfLabel(METHOD, norm(f.came));
      if (!method) err.came = t("Choose how it came back.");
      checkFile(e.file, err, true);
      const at = when(f, "when", e, err);
      if (Object.keys(err).length) return bad(err);
      return {
        ok: true, kind: "p51", signer: s.projectContactId,
        upload: { agreementId: a.id, purpose: "signature", file: e.file!, optional: false },
        request: {
          method: "POST", path: `/api/agreements/${a.id}/signatures`,
          body: { idempotencyKey: e.key, projectContactId: s.projectContactId, method, signedAtStated: at, noticeAcknowledgedAt: f.ack === "true" ? at : null, contractSha256: a.hashes.contract, noticeSha256: a.hashes.notice },
        },
      };
    }
    case "p52": {
      if (!a) return noAgreement();
      const g = a.signatures.find((x) => x.id === e.ui.sigId && x.projectContactId === e.ui.signer);
      if (!g) return bad({}, t("That signature is not on this agreement. Nothing was saved."));
      checkFile(e.file, err, false);
      const at = when(f, "when", e, err);
      if (Object.keys(err).length) return bad(err);
      return {
        ok: true, kind: "p52", signer: g.projectContactId,
        ...(e.file ? { upload: { agreementId: a.id, purpose: "acknowledgment" as const, file: e.file, optional: false } } : {}),
        request: { method: "POST", path: `/api/agreements/${a.id}/signatures/${g.id}/acknowledgment`, body: { acknowledgedAt: at, returnedFileId: null } },
      };
    }
    case "attach": {
      if (!a) return noAgreement();
      checkFile(e.file, err, true);
      if (Object.keys(err).length) return bad(err);
      return { ok: true, kind: "attach", signer: e.ui.signer, request: null, upload: { agreementId: a.id, purpose: "signature", file: e.file!, optional: false } };
    }
    case "p53": {
      if (!a) return noAgreement();
      const s = a.signers.find((x) => x.name === norm(f.who));
      const c = s ? page.contacts.find((x) => x.projectContactId === s.projectContactId) : undefined;
      if (!s || !c) err.who = t("Choose who gave the consent.");
      const channel = norm(f.ch) === t("Email") ? "email" : norm(f.ch) === t("Text") ? "sms" : null;
      if (!channel) err.ch = t("Choose the channel.");
      const method = norm(f.how) === t("In writing") ? "in_writing" : norm(f.how) === t("By voice") ? "verbal" : null;
      if (!method) err.how = t("Choose how it was given.");
      const at = when(f, "when", e, err);
      if (Object.keys(err).length) return bad(err);
      return { ok: true, kind: "p53", signer: s!.projectContactId, request: { method: "POST", path: `/api/contacts/${c!.contactId}/erecords-consent`, body: { idempotencyKey: e.key, projectId: page.project.id, channel, consentedAt: at, method } } };
    }
    case "p54": {
      if (!a) return noAgreement();
      const by = page.members.find((m) => m.name === norm(f.by));
      if (!by) err.by = t("Choose who gave the oral notice.");
      const at = when(f, "when", e, err);
      if (Object.keys(err).length) return bad(err);
      return { ok: true, kind: "p54", request: { method: "POST", path: `/api/agreements/${a.id}/oral-notice`, body: { givenAt: at, givenBy: by!.userId, revision: a.revision } } };
    }
    case "p55": {
      if (!a) return noAgreement();
      const copies: Array<{ projectContactId: string; channel: string; contactPointId?: string }> = [];
      let electronic = false;
      for (const s of a.signers) {
        const route = norm(f["route:" + s.projectContactId]);
        const i = ROUTES.indexOf(route);
        if (i < 0) {
          err["route:" + s.projectContactId] = tp("Choose how {1}’s executed copy goes.", s.name);
          continue;
        }
        if (i === 0) {
          copies.push({ projectContactId: s.projectContactId, channel: "in_person" });
          continue;
        }
        electronic = true;
        const kind = i === 1 ? "phone" : "email";
        const points = (page.contacts.find((c) => c.projectContactId === s.projectContactId)?.points ?? []).filter((p) => p.kind === kind);
        const point = points.find((p) => p.consent) ?? points[0];
        if (!point) err["route:" + s.projectContactId] = kind === "phone" ? tp("{1} has no phone number on file for the executed copy.", s.name) : tp("{1} has no email address on file for the executed copy.", s.name);
        else copies.push({ projectContactId: s.projectContactId, channel: i === 1 ? "sms_carson_phone" : "email_carson_mailbox", contactPointId: point.id });
      }
      let last: string | null = null;
      if (electronic) {
        last = parseDay(norm(f.last), e.today);
        if (!last) err.last = t("Enter the last day the copy’s link works, like Dec 20.");
        else if (last < e.today) err.last = t("The link’s last day cannot be in the past.");
      }
      if (Object.keys(err).length) return bad(err);
      return { ok: true, kind: "p55", request: { method: "POST", path: `/api/agreements/${a.id}/execute`, body: { idempotencyKey: e.key, revision: a.revision, executedCopyTo: copies, ...(last ? { linkExpiresOn: last } : {}) } } };
    }
    case "void": {
      if (!a) return noAgreement();
      const reason = norm(f.text);
      if (!reason) return bad({ text: t("Enter a reason.") });
      if (reason.length > 500) return bad({ text: t("A reason is 500 characters or fewer.") });
      return { ok: true, kind: "void", request: { method: "POST", path: `/api/agreements/${a.id}/void`, body: { reason, revision: a.revision } } };
    }
    case "co": {
      const c = e.company;
      if (!c) return bad({}, t("The company record could not be read, so Save is held. Nothing was saved."));
      const body: Record<string, unknown> = { name: c.name, revision: c.revision };
      const fields: Array<[string, string, string | null]> = [["dname", "name", c.name], ["legal", "legalName", c.legal_name], ["laddr", "legalAddress", c.legal_address], ["lic1", "cityLicenseNo", c.city_license_no], ["lic2", "exciseLicenseNo", c.excise_license_no]];
      for (const [k, key, was] of fields) {
        const v = norm(f[k]);
        if (v === (was ?? "")) continue;
        if (key === "name") {
          if (!v) err.dname = t("The display name cannot be empty.");
          else body.name = v;
        } else if (v === "") body[key] = null;
        else if (v.length > 200) err[k] = t("Use 200 characters or fewer.");
        else body[key] = v;
      }
      // The company's phone and email have no field on this record: a change to either is refused in words rather than dropped.
      const phoneWas = page.company.companyPhone === "not set" ? "" : page.company.companyPhone;
      if (norm(f.phone) !== phoneWas) err.phone = t("The company phone is not changed here. Set it in Settings.");
      if (norm(f.email) !== "") err.email = t("The company email has no place on the record yet, so it is not saved. Clear it to save the rest.");
      if (Object.keys(err).length) return bad(err);
      if (Object.keys(body).length === 2 && body.name === c.name) return bad({}, t("Nothing changed."));
      return { ok: true, kind: "co", request: { method: "PATCH", path: "/api/company", body } };
    }
    default:
      return bad({}, t("Nothing to save."));
  }
}

export interface Outcome {
  done: boolean;
  notice: string;
  err?: Record<string, string>;
  msg?: string;
  /** Read the page again (the server's answer says what the page showed is old). */
  reload?: boolean;
}

async function call(f: Fetch, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  try {
    const res = await f(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // A body that is not JSON (a proxy's error page) is not shown raw: the write may or may not have reached the server.
      data = { unreadable: true, message: t("The server did not give a readable answer, so it may or may not have been saved. Try again: it will not be recorded twice.") };
    }
    return { status: res.status, body: data };
  } catch {
    return { status: 0, body: null };
  }
}

const FIELD: Record<string, string> = { signedAtStated: "when", noticeAcknowledgedAt: "when", acknowledgedAt: "when", consentedAt: "when", givenAt: "when", givenBy: "by", reason: "text", linkExpiresOn: "last", legalName: "legal", legalAddress: "laddr", cityLicenseNo: "lic1", exciseLicenseNo: "lic2" };

/** What the server refused with, in the server's own sentence (a practice or Spanish refusal reads as the server wrote it). A dropped connection does not know whether the write arrived, and says so. */
function refusal(r: { status: number; body: any }): Outcome {
  if (r.status === 0) return { done: false, notice: "", msg: t("The connection dropped, so it may or may not have been saved. Try again: it will not be recorded twice.") };
  const message = String(r.body?.message ?? t("The server refused it."));
  const field = r.body?.field ? FIELD[String(r.body.field)] : undefined;
  return { done: false, notice: "", msg: message, ...(field ? { err: { [field]: message } } : {}), reload: r.status === 409 };
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Stores one returned file (the returns route) and answers its id; the same bytes answer the same id, so a retry stores nothing twice. */
async function upload(f: Fetch, u: NonNullable<Extract<Plan, { ok: true }>["upload"]>): Promise<{ id: string } | Outcome> {
  const bytes = await u.file.arrayBuffer();
  let res: Response;
  try {
    res = await f(`/api/agreements/${u.agreementId}/returns?purpose=${u.purpose}`, {
      method: "POST", credentials: "same-origin", headers: { "content-type": u.file.type, "x-rooftec-sha256": await sha256Hex(bytes), accept: "application/json" }, body: bytes,
    });
  } catch {
    return refusal({ status: 0, body: null });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) return refusal({ status: res.status, body: data });
  const id = data?.file?.id;
  return typeof id === "string" ? { id } : { done: false, notice: "", msg: t("The server did not give a readable answer, so it may or may not have been saved. Try again: it will not be recorded twice.") };
}

const DONE: Record<string, () => string> = {
  p50: () => t("Agreement prepared and approved"), p51: () => t("Signed return recorded"), p52: () => t("Notice acknowledgment recorded"), attach: () => t("Signed copy attached. The Owner records it."),
  p53: () => t("E-records consent recorded"), p54: () => t("Oral notice recorded"), p55: () => t("Agreement executed. The cancellation windows have started."), void: () => t("Agreement voided"), co: () => t("Company identity saved"),
};

/** Send a sheet's request (storing its file first) and say what happened. */
export async function runSheet(f: Fetch, plan: Extract<Plan, { ok: true }>): Promise<Outcome> {
  let fileId: string | null = null;
  if (plan.upload) {
    const up = await upload(f, plan.upload);
    if (!("id" in up)) return up;
    fileId = up.id;
  }
  if (!plan.request) return { done: true, notice: DONE[plan.kind]!(), reload: true };
  const body = plan.upload ? { ...plan.request.body, returnedFileId: fileId } : plan.request.body;
  const r = await call(f, plan.request.method, plan.request.path, body);
  if (r.status < 200 || r.status >= 300) return refusal(r);
  // A 2xx whose body cannot be read says nothing about what was applied: never "saved". The key stays, so a retry is not recorded twice.
  if (r.body?.unreadable) return { done: false, notice: "", msg: String(r.body.message) };
  return { done: true, notice: DONE[plan.kind]!(), reload: true };
}

/** The preview: what would print, with no write. Its answer is said as a count of lines, with the signer warnings and anything the notice still needs. */
export async function runPreview(f: Fetch, plan: Extract<Plan, { ok: true }>): Promise<Outcome> {
  if (!plan.request) return { done: false, notice: "", msg: t("Nothing to preview.") };
  const r = await call(f, plan.request.method, plan.request.path, plan.request.body);
  if (r.status < 200 || r.status >= 300) return refusal(r);
  const b = r.body ?? {};
  const lines = (x: any) => (Array.isArray(x?.lines) ? x.lines.length : 0);
  const missing = Array.isArray(b.missing) && b.missing.length > 0 ? " " + tp("Not set, so the notice cannot be prepared yet: {1}.", b.missing.join(", ")) : "";
  return { done: false, notice: "", msg: tp("Preview: the contract prints {1} lines and the notice of cancellation {2} lines. Nothing was saved.", lines(b.contract), lines(b.notice)) + missing };
}
