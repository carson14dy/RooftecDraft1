import { createHash, randomUUID } from "node:crypto";

import { CONSTANTS_VERSION } from "@rooftec/domain";
import { strToU8, zipSync } from "fflate";
import type pg from "pg";

import { textPdf, type PdfLine } from "./pdf";

/**
 * The company's record export (T9, backup-restore.md, FX13). One zip that opens without Rooftec:
 *   * csv/<table>.csv: every company record, ids kept, times in UTC, consent flags as stored;
 *   * records-summary.pdf: a readable summary of the open Projects;
 *   * manifest.json: ids, relationships, versions, units, counts, sizes and SHA-256 hashes, and what was left out;
 *   * SHA256SUMS: the same hashes in the format `sha256sum -c` checks;
 *   * README.txt: how to open and check it with ordinary tools.
 * It runs inside withTenant, so row-level security keeps it to the actor's company (invariant 1).
 * A hash proves the bytes, not a signature.
 */

interface TableSpec {
  table: string;
  sql: string;
}

// Geography columns are exported as latitude and longitude.
const TABLES: TableSpec[] = [
  { table: "company", sql: "select id, name, time_zone, revision, created_at, updated_at, retain_until from company" },
  { table: "membership", sql: "select id, company_id, user_id, role, readiness_grant, revoked_at, revision, created_at, updated_at from membership order by created_at" },
  { table: "stage_definition", sql: "select id, company_id, key, label, position, revision from stage_definition order by position" },
  {
    table: "property",
    sql: `select id, company_id, address_line, unit, city, state, postal_code, normalized_address, normalized_unit,
            st_y(location::geometry) as latitude, st_x(location::geometry) as longitude, location_source, location_label,
            city_source_id, city_source_at, revision, created_at, updated_at, retain_until
          from property order by created_at, id`,
  },
  { table: "structure", sql: "select id, company_id, property_id, name, kind, revision, created_at from structure order by created_at, id" },
  {
    table: "roof_section",
    sql: `select id, company_id, structure_id, name, pitch, pitch_low, pitch_high, pitch_source, eave_overhang_in, excluded_from_scope,
            exclusion_reason, revision, created_at from roof_section order by created_at, id`,
  },
  {
    table: "roof_history_entry",
    sql: `select id, company_id, property_id, year, work, detail, selected_source_id, selected_by, selected_at, selection_reason, revision, created_at
          from roof_history_entry order by year, created_at, id`,
  },
  { table: "roof_history_source", sql: "select id, company_id, entry_id, kind, given_by, claim, evidence, created_at from roof_history_source order by created_at, id" },
  { table: "contact", sql: "select id, company_id, name, revision, created_at, updated_at, retain_until from contact order by created_at, id" },
  { table: "contact_point", sql: "select id, company_id, contact_id, kind, value, normalized, consent_call, consent_text, consent_email, revision, created_at from contact_point order by created_at, id" },
  {
    table: "project",
    sql: `select id, company_id, property_id, work_type, repeat_of, idempotency_key, lead_source, lead_source_other, status, lead_class,
            lead_class_reason, accountable_user_id, next_action, to_char(next_action_due, 'YYYY-MM-DD') as next_action_due,
            inquiry_received_at, first_contact_at, retirement_reason, retired_at, revision, created_at, updated_at, retain_until
          from project order by created_at, id`,
  },
  { table: "project_contact", sql: "select id, company_id, project_id, contact_id, role, is_primary, created_at from project_contact order by created_at, id" },
  { table: "project_stage_status", sql: "select id, company_id, project_id, stage_key, state, revision, updated_at from project_stage_status order by project_id, stage_key" },
  { table: "call_activity", sql: "select id, company_id, project_id, at, by_user_id, outcome, note from call_activity order by at, id" },
  {
    table: "crew_assignment",
    sql: "select id, company_id, project_id, user_id, assigned_by, assigned_at, ended_at, ended_by from crew_assignment order by assigned_at, id",
  },
  {
    table: "photo",
    sql: `select id, company_id, project_id, stage, section_id, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state,
            blob_key, evidence_id, uploaded_by, synced_at, durable_at, created_at from photo order by captured_at, id`,
  },
  { table: "appointment", sql: "select id, company_id, project_id, starts_at, ends_at, state, rescheduled_from, cancel_reason, revision, created_at from appointment order by created_at, id" },
  { table: "encounter_outcome", sql: "select id, company_id, project_id, appointment_id, kind, note, at, by_user_id from encounter_outcome order by at, id" },
  { table: "source_definition", sql: "select id, company_id, namespace, name, publisher, product_version, urls, reviewed_on, rights, attribution, capability_mode, enabled, revision from source_definition order by namespace" },
  { table: "source_record", sql: "select id, company_id, source_definition_id, raw_key, payload_hash, retrieved_at, capability_mode from source_record order by retrieved_at, id" },
  { table: "evidence", sql: "select id, company_id, kind, capability_mode, captured_at, captured_by, subject_table, subject_id, detail from evidence order by captured_at, id" },
  { table: "audit_event", sql: "select id, company_id, at, actor_user_id, action, table_name, record_id, before, after from audit_event order by id" },
];

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s =
    value instanceof Date ? value.toISOString() : typeof value === "object" ? JSON.stringify(value) : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(fields: string[], rows: Record<string, unknown>[]): string {
  return [fields.join(","), ...rows.map((r) => fields.map((f) => cell(r[f])).join(","))].join("\r\n") + "\r\n";
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export interface ExportResult {
  exportId: string;
  fileName: string;
  zip: Uint8Array;
  manifest: Record<string, unknown>;
}

/**
 * Builds the export inside a tenant transaction. The schema version and member names come from outside it:
 * the runtime role has no rights on schema_migrations or the auth tables, by design.
 */
export async function buildExport(
  c: pg.PoolClient,
  meta: { userId: string; schemaVersion: string; names: (ids: string[]) => Promise<Map<string, string>> },
): Promise<ExportResult> {
  const exportId = randomUUID();
  const createdAt = new Date();
  const files: Record<string, Uint8Array> = {};
  const fileEntries: Array<{ path: string; table?: string; rows?: number; bytes: number; sha256: string }> = [];
  const data: Record<string, Record<string, unknown>[]> = {};

  for (const spec of TABLES) {
    const res = await c.query(spec.sql);
    data[spec.table] = res.rows;
    const bytes = strToU8(toCsv(res.fields.map((f) => f.name), res.rows));
    const path = `csv/${spec.table}.csv`;
    files[path] = bytes;
    fileEntries.push({ path, table: spec.table, rows: res.rows.length, bytes: bytes.length, sha256: sha256(bytes) });
  }

  const company = data.company![0] as { id: string; name: string };
  const { rows: fks } = await c.query<{ child: string; cols: string[]; parent: string }>(`
    select ch.relname as child, pa.relname as parent,
           array(select a.attname::text from unnest(con.conkey) k join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k) as cols
    from pg_constraint con join pg_class ch on ch.oid = con.conrelid join pg_class pa on pa.oid = con.confrelid
    join pg_namespace n on n.oid = ch.relnamespace
    where con.contype = 'f' and n.nspname = 'public' order by 1, 2`);
  const exported = new Set(TABLES.map((t) => t.table));
  const relationships = fks
    .filter((f) => exported.has(f.child) && exported.has(f.parent))
    .map((f) => ({ from: `${f.child}(${f.cols.join(", ")})`, to: f.parent }));

  // The readable summary.
  const userIds = [...new Set((data.membership ?? []).map((m) => String(m.user_id)))];
  const names = await meta.names(userIds);
  const who = (id: unknown) => names.get(String(id)) ?? String(id ?? "");
  const projects = (data.project ?? []).filter((p) => p.status === "open");
  const byId = <T extends Record<string, unknown>>(rows: T[] | undefined) => new Map((rows ?? []).map((r) => [String(r.id), r]));
  const properties = byId(data.property);
  const contacts = byId(data.contact);
  const lines: PdfLine[] = [
    { text: `${company.name}: records export`, size: 18, bold: true },
    { text: `Exported ${createdAt.toISOString()} (UTC) by ${who(meta.userId)}. Export ${exportId}.`, gap: 4 },
    { text: `Counts: ${fileEntries.map((f) => `${f.table} ${f.rows}`).join(", ")}.`, gap: 4 },
    { text: "Every record is in the CSV files beside this summary; manifest.json lists their hashes.", gap: 4 },
    { text: `Open Projects (${projects.length})`, size: 14, bold: true, gap: 14 },
  ];
  for (const p of projects) {
    const prop = properties.get(String(p.property_id)) ?? {};
    const address = [prop.address_line, prop.unit, prop.city].filter(Boolean).join(", ") || `Pin at ${prop.latitude}, ${prop.longitude}`;
    const people = (data.project_contact ?? []).filter((pc) => pc.project_id === p.id).map((pc) => `${contacts.get(String(pc.contact_id))?.name ?? "?"} (${pc.role})`);
    const stages = (data.project_stage_status ?? []).filter((s) => s.project_id === p.id && s.state !== "not_started").map((s) => `${s.stage_key}: ${s.state}`);
    const calls = (data.call_activity ?? []).filter((x) => x.project_id === p.id).length;
    const appts = (data.appointment ?? []).filter((x) => x.project_id === p.id && x.state !== "cancelled");
    lines.push(
      { text: address, bold: true, gap: 10 },
      { text: `Work: ${p.work_type}. Lead source: ${p.lead_source}${p.lead_source_other ? ` (${p.lead_source_other})` : ""}. Lead class: ${p.lead_class}.` },
      { text: `People: ${people.join("; ") || "none on file"}.` },
      { text: `Next action: ${p.next_action}, due ${p.next_action_due}, accountable ${who(p.accountable_user_id)}.` },
      { text: `Stages: ${stages.join(", ") || "none started"}. Calls logged: ${calls}. Upcoming appointments: ${appts.map((a) => (a.starts_at as Date).toISOString()).join(", ") || "none"}.` },
    );
  }
  const pdf = textPdf(`${company.name} records export`, lines);
  files["records-summary.pdf"] = pdf;
  fileEntries.push({ path: "records-summary.pdf", bytes: pdf.length, sha256: sha256(pdf) });

  const syncedPhotos = (data.photo ?? []).filter((p) => p.state === "synced");
  const manifest = {
    format: "rooftec-records-export/1",
    exportId,
    createdAt: createdAt.toISOString(),
    createdBy: meta.userId,
    company: { id: company.id, name: company.name },
    versions: { schema: meta.schemaVersion, constants: CONSTANTS_VERSION },
    units: {
      time: "ISO 8601 in UTC; shown to people in the company time zone",
      location: "WGS 84 latitude and longitude, decimal degrees",
      money: "integer cents (no money tables yet)",
      ids: "UUIDs and Better Auth user ids, kept as stored",
    },
    files: fileEntries,
    relationships,
    leftOut: [
      {
        what: `photo originals: ${syncedPhotos.length} files, ${syncedPhotos.reduce((n, p) => n + Number(p.size_bytes), 0)} bytes`,
        why: "csv/photo.csv lists every photo with its SHA-256; the original files join the export with T9's backup part, which streams large archives",
      },
      { what: "passwords, sessions and sign-in tokens", why: "Authentication secrets never leave the server" },
      { what: "other companies' records", why: "Exports are company-scoped (invariant 1)" },
    ],
    note: "A SHA-256 hash proves the bytes, not a signature.",
  };
  const manifestBytes = strToU8(JSON.stringify(manifest, null, 2) + "\n");
  files["manifest.json"] = manifestBytes;
  files["SHA256SUMS"] = strToU8(fileEntries.map((f) => `${f.sha256}  ${f.path}`).join("\n") + "\n");
  files["README.txt"] = strToU8(
    [
      `${company.name}: Rooftec records export ${exportId}, made ${createdAt.toISOString()} (UTC).`,
      "",
      "Open it without Rooftec:",
      "  - records-summary.pdf opens in any PDF reader.",
      "  - csv/*.csv open in any spreadsheet. One file per kind of record; ids link the files (see manifest.json, relationships).",
      "Check it:",
      "  - On Linux or macOS, in this folder: sha256sum -c SHA256SUMS  (or: shasum -a 256 -c SHA256SUMS)",
      "  - manifest.json lists every file's size, row count and SHA-256 hash, and what was left out and why.",
      "A hash proves the bytes, not a signature.",
      "",
    ].join("\n"),
  );

  const day = createdAt.toISOString().slice(0, 10);
  const slug = company.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "company";
  return { exportId, fileName: `rooftec-export-${slug}-${day}.zip`, zip: zipSync(files, { level: 6, mtime: createdAt }), manifest };
}
