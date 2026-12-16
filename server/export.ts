import { createHash, randomUUID } from "node:crypto";
import type { Readable, Writable } from "node:stream";

import { CONSTANTS_VERSION, LEAD_SOURCES } from "@rooftec/domain";
import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import type pg from "pg";

import { labelOf, loadLeadSources } from "./lead-sources";
import { textPdf, type PdfLine } from "./pdf";

/**
 * The company's record export (T9, backup-restore.md, FX13). One zip that opens without Rooftec:
 *   * csv/<table>.csv: every company record, ids kept, times in UTC, consent flags as stored;
 *   * records-summary.pdf: a readable summary of the open Projects;
 *   * photos/<project>/<stage>/<photo id>.<ext>: the photo originals, hashed again as they are written;
 *   * change-orders/ (T15): the returned signed change orders, each hashed in the manifest; a change order's own document
 *     sits in quotes/;
 *   * signed-copies/ (A31b): the signed copies of sent quote versions, each hashed in the manifest;
 *   * job-documents/ (A10): the job documents from the blob store (receipts, delivery and return photos, forms, crew
 *     documents, permit files), each hashed in the manifest;
 *   * manifest.json: ids, relationships, versions, units, counts, sizes and SHA-256 hashes, and what was left out;
 *   * SHA256SUMS: the same hashes in the format `sha256sum -c` checks;
 *   * README.txt: how to open and check it with ordinary tools.
 * The records are read inside withTenant, so row-level security keeps it to the actor's company (invariant 1);
 * the zip is then streamed, so photos never sit in memory. A zip without ZIP64 stops at 4 GiB, so photos come
 * in parts below that, with the records in every part. A hash proves the bytes, not a signature.
 */

interface TableSpec {
  table: string;
  sql: string;
}

// Geography columns are exported as latitude and longitude.
const TABLES: TableSpec[] = [
  // The company's lead-source list and the projects that carry an added source (owner-finish-lead-sources, migration 191). Only changes are stored.
  { table: "company_lead_source", sql: "select id, company_id, key, label, built_in, retired_at, retired_by, created_at, created_by, revision, updated_at from company_lead_source order by created_at, key" },
  { table: "project_lead_source", sql: "select id, company_id, project_id, source_key, created_at from project_lead_source order by created_at, id" },
  {
    table: "company",
    sql: "select id, name, time_zone, legal_name, legal_address, city_license_no, excise_license_no, revision, created_at, updated_at, retain_until, lien_days, lien_days_accepted_at, lien_days_accepted_by, labor_warranty_years from company",
  },
  {
    table: "membership",
    sql: `select id, company_id, user_id, role, readiness_grant, internal_cost_grant, history_confirm_grant, revoked_at, revision, created_at, updated_at, language, team_id, is_owner
          from membership order by created_at`,
  },
  // Service areas (A60a, migration 180): the company's own list, with each box as GeoJSON. data_region is a global list and has no company_id, so it has
  // no file of its own; each area row carries the name, box and time zone of the region it names (A60e), so a region made for a new area (not seeded
  // anywhere else) is described in the export by hand-readable values. Nothing reads the export back in: a restore is pg_restore of the whole database.
  {
    table: "area",
    sql: `select a.id, a.company_id, a.name, a.state, a.country, a.time_zone, a.centre_lon, a.centre_lat, a.zoom, st_asgeojson(a.bbox, 6) as bbox, a.is_default, a.rule_set_key, a.data_region_key,
                 r.name as data_region_name, st_asgeojson(r.bbox, 6) as data_region_bbox, r.time_zone as data_region_time_zone, a.revision, a.created_at, a.updated_at
            from area a left join data_region r on r.key = a.data_region_key order by a.created_at, a.id`,
  },
  // The permission store (A14): a role's stored changes and the permissions added for one person, with their whole history.
  { table: "role_permission", sql: "select seq, id, company_id, role, area, level, created_by, created_at from role_permission order by seq" },
  { table: "member_permission", sql: "select seq, id, company_id, membership_id, area, level, created_by, created_at from member_permission order by seq" },
  // Show revenue totals, per role, with its whole history (A16a, migration 045).
  { table: "revenue_visibility", sql: "select seq, id, company_id, role, shown, created_by, created_at from revenue_visibility order by seq" },
  // Job numbers and the step log (A17).
  { table: "job_counter", sql: "select id, company_id, last_number, updated_at from job_counter order by company_id" },
  { table: "project_step_entered", sql: "select seq, id, company_id, project_id, step, entered_at from project_step_entered order by seq" },
  // Typed settings and custom rates (A18, migrations 043 and 044): append-only; the latest row for a constant is the value in use.
  { table: "setting_value", sql: "select seq, id, company_id, constant_id, value, source, created_by, created_at from setting_value order by seq" },
  { table: "company_legal_value", sql: "select seq, id, company_id, field, value, generated, created_by, created_at from company_legal_value order by seq" },
  { table: "custom_rate", sql: "select seq, id, company_id, constant_id, value_before, value_after, source, price_import_id, created_by, created_at from custom_rate_visible order by seq" },
  // The price import record and the standing prices (A43, migrations 053 and 054): append-only.
  { table: "price_import", sql: "select seq, id, company_id, file_name, sha256, rows_read, rows_saved, rows_refused, rows_skipped, imported_by, imported_at from price_import order by seq" },
  { table: "standing_price", sql: "select seq, id, company_id, label, amount_cents, note, created_by, created_at from standing_price_visible order by seq" },
  // Opportunity leads and business hours (A19).
  { table: "inquiry", sql: "select id, company_id, property_id, address_line, city, source_kind, received_at, notes, filed_project_id, dismissed_at, dismissed_by, dismissed_reason, revision, created_at, updated_at from inquiry order by received_at, id" },
  { table: "business_hours", sql: "select id, company_id, week, revision, updated_at from business_hours order by company_id" },
  { table: "notification", sql: "select id, company_id, membership_id, kind, subject_table, subject_id, event_at, read_at, payload, revision, created_at, updated_at from notification order by event_at, id" },
  // A20c: the message text goes only in the Owner's export (the Owner alone reads it); an Admin's export holds the row with the text empty.
  { table: "company_support_value", sql: "select seq, id, company_id, field, value, created_by, created_at from company_support_value order by seq" },
  { table: "support_message", sql: "select s.seq, s.id, s.company_id, s.membership_id, s.topic, case when exists (select 1 from membership o where o.company_id = s.company_id and o.user_id = app_user_id() and o.is_owner and o.revoked_at is null) then s.text else null end as text, s.created_at from support_message s order by s.seq" },
  { table: "notification_choice", sql: "select id, company_id, membership_id, kind, enabled, revision, created_at, updated_at from notification_choice order by created_at, id" },
  // A member's own notes, tasks and lists on the Tools page (A21, migration 071); the lists come before the tasks that name them.
  { table: "tool_list", sql: "select id, company_id, membership_id, name, is_default, idempotency_key, request_sha256, revision, created_at, updated_at from tool_list order by created_at, id" },
  { table: "tool_task", sql: "select id, company_id, membership_id, list_id, project_id, title, due, done_at, idempotency_key, request_sha256, revision, created_at, updated_at from tool_task order by created_at, id" },
  // The Calendar's own events, booking requests, availability and booking contact (A22, migration 090); no amount in any of them.
  { table: "calendar_event", sql: "select id, company_id, membership_id, project_id, kind, title, starts_on, ends_on, starts_time, ends_time, state, cancel_reason, crew_member_id, notes, idempotency_key, request_sha256, revision, created_at, updated_at from calendar_event order by created_at, id" },
  { table: "booking_request", sql: "select id, company_id, event_type, requested_start, requested_end, address_line, notes, state, decline_reason, earlier_start, earlier_end, reschedule_reason, project_id, decided_by_membership_id, decided_at, idempotency_key, request_sha256, revision, created_at, updated_at from booking_request order by created_at, id" },
  { table: "booking_availability", sql: "select id, company_id, weekly, notice_hours, daily_cap, allow_inspection, allow_estimate_review, revision, updated_at from booking_availability order by company_id" },
  { table: "company_booking_value", sql: "select seq, id, company_id, field, value, created_by, created_at from company_booking_value order by seq" },
  // The Website tab's daily visit figures (A23, migration 091): nothing writes it on the live app; no amount, no person.
  { table: "website_visit_day", sql: "select id, company_id, day, visitors, visits, views, bounce_rate, avg_duration_seconds, source_note, created_at from website_visit_day order by company_id, day" },
  { table: "index_action", sql: "select id, company_id, idempotency_key, request_sha256, action, project_id, by_user_id, created_at from index_action order by created_at, id" },
  { table: "tool_note", sql: "select id, company_id, membership_id, project_id, title, body, pinned, idempotency_key, request_sha256, revision, created_at, updated_at from tool_note order by created_at, id" },
  { table: "team", sql: "select id, company_id, name, revision, created_at, updated_at from team order by created_at, id" },
  // The company's changed words (A39a, migration 039): append-only; the latest row for a key and language is the word shown.
  { table: "word_change", sql: "select id, company_id, key, language, text, note, restores_id, idempotency_key, request_sha256, created_by, created_at from word_change order by created_at, id" },
  { table: "stage_definition", sql: "select id, company_id, key, label, position, revision from stage_definition order by position" },
  {
    table: "property",
    sql: `select id, company_id, address_line, unit, city, state, postal_code, normalized_address, normalized_unit,
            st_y(location::geometry) as latitude, st_x(location::geometry) as longitude, location_source, location_label,
            city_source_id, city_source_at, building_id, area_id, revision, created_at, updated_at, retain_until, sample
          from property order by created_at, id`,
  },
  // Watched past-customer addresses, their append-only events and the storm-day notices sent (A41, migration 150); no name, contact or amount.
  { table: "watched_address", sql: "select id, company_id, property_id, created_at, area_id from watched_address order by created_at, id" },
  { table: "watched_address_event", sql: "select seq, id, company_id, watched_address_id, kind, by_user, at, reason from watched_address_event order by seq" },
  { table: "storm_day_notice_sent", sql: "select id, company_id, storm_day, watched_count, sent_at, area_id from storm_day_notice_sent order by storm_day, id" },
  { table: "structure", sql: "select id, company_id, property_id, name, kind, idempotency_key, revision, created_at, updated_at from structure order by created_at, id" },
  {
    table: "roof_section",
    sql: `select id, company_id, structure_id, name, pitch, pitch_low, pitch_high, pitch_high_inclusive, pitch_label, pitch_source, pitch_at, pitch_reason,
            stories, layers, system, eave_overhang_in, excluded_from_scope, exclusion_reason, idempotency_key, revision, created_at, updated_at
          from roof_section order by created_at, id`,
  },
  // Measurements (T11): append-only; areas in sq ft, edges in whole inches, counts whole; a correction names the row it supersedes.
  {
    table: "measurement",
    sql: `select id, company_id, property_id, structure_id, section_id, project_id, kind, value, method, label, source, uncertainty, includes_waste,
            footprint_edge, retracted, supersedes_id, reason, idempotency_key, measured_at, recorded_by, recorded_at
          from measurement order by recorded_at, id`,
  },
  {
    table: "section_draft_value",
    sql: "select id, company_id, section_id, kind, value, label, source, source_record_id, produced_at, created_at from section_draft_value order by created_at, id",
  },
  {
    table: "roof_history_entry",
    sql: `select id, company_id, property_id, year, work, detail, selected_source_id, selected_by, selected_at, selection_reason, revision, created_at
          from roof_history_entry order by year, created_at, id`,
  },
  { table: "roof_history_source", sql: "select id, company_id, entry_id, kind, given_by, claim, evidence, created_at from roof_history_source order by created_at, id" },
  { table: "contact", sql: "select id, company_id, name, revision, created_at, updated_at, retain_until, merged_into, merged_by, merged_at, stop_call_at, stop_call_by, stop_text_at, stop_text_by, stop_email_at, stop_email_by, sample from contact order by created_at, id" },
  { table: "contact_point", sql: "select id, company_id, contact_id, kind, value, normalized, consent_call, consent_text, consent_email, consent_recorded_by, consent_recorded_at, revision, created_at from contact_point order by created_at, id" },
  {
    table: "project",
    sql: `select id, company_id, property_id, work_type, repeat_of, idempotency_key, lead_source, lead_source_other, status, lead_class,
            lead_class_reason, accountable_user_id, next_action, to_char(next_action_due, 'YYYY-MM-DD') as next_action_due, job_number,
            inquiry_received_at, first_contact_at, retirement_reason, retired_at, revision, created_at, updated_at, retain_until, callback_of_project_id, callback_of_version_id, sold_by, sales_language,
            deleted_at, deleted_by, delete_note, area_id, rule_set_key, sample,
            lead_source as lead_source_key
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
    table: "project_gc_assignment",
    sql: "select id, company_id, project_id, membership_id, assigned_by, assigned_at, ended_at, ended_by from project_gc_assignment order by assigned_at, id",
  },
  {
    table: "commission_rate",
    sql: "select id, company_id, company_lead_pct, found_by_pct, to_char(start_day, 'YYYY-MM-DD') as start_day, set_by, set_at from commission_rate order by start_day, id",
  },
  { table: "project_sales_language_change", sql: "select seq, id, company_id, project_id, previous_language, new_language, note, changed_by, changed_at from project_sales_language_change order by seq" },
  { table: "project_lead_type", sql: "select seq, id, company_id, project_id, previous_lead_type, lead_type, reason, changed_by, changed_at from project_lead_type order by seq" },
  {
    table: "commission_line",
    sql: `select seq, id, company_id, project_id, person_id, kind, payment_event_id, reverses_line_id, lead_type, rate_pct, payment_cents, contract_cents, profit_cents,
            profit_source, amount_cents, unknown_reason, to_char(cleared_on, 'YYYY-MM-DD') as cleared_on, state, created_by, created_at, approved_by, approved_at,
            paid_out_by, paid_out_at from commission_line order by seq`,
  },
  {
    table: "photo",
    sql: `select id, company_id, project_id, stage, section_id, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state,
            blob_key, evidence_id, uploaded_by, synced_at, durable_at, created_at, area_id from photo order by captured_at, id`,
  },
  { table: "appointment", sql: "select id, company_id, project_id, starts_at, ends_at, state, rescheduled_from, cancel_reason, arrived_at, arrived_by, confirm_note, revision, created_at from appointment order by created_at, id" },
  { table: "encounter_outcome", sql: "select id, company_id, project_id, appointment_id, kind, note, at, by_user_id from encounter_outcome order by at, id" },
  // The pricebook (T11): products and their append-only price events, prices in integer cents. The stored seq
  // counts every company's events, so the export numbers this company's events in order instead (review F14).
  {
    table: "product",
    sql: `select id, company_id, recipe_line, sku, name, package_unit, coverage, coverage_source, active, idempotency_key, revision, created_at, updated_at, sample
          from product order by created_at, id`,
  },
  {
    table: "price_event",
    sql: `select row_number() over (order by seq) as seq, id, company_id, product_id, kind, price_cents, source, observed_at, store_label, store_ref,
            reason, outcome, idempotency_key, price_import_id, entered_by, entered_at, sample from price_event order by seq`,
  },
  // Quote versions (T12): options, versions with every frozen and lifecycle column, their pins and the customer
  // documents. Money in integer cents, percentages numeric(7,4). The PDF bytes go in quotes/ beside the CSV, each
  // with its SHA-256; csv/estimate_document.csv holds every other column.
  { table: "estimate_option", sql: "select id, company_id, project_id, position, name, idempotency_key, created_by, created_at from estimate_option order by created_at, id" },
  {
    table: "estimate_version",
    sql: `select id, company_id, project_id, property_id, option_id, number, supersedes_id, amends_id, idempotency_key, request_sha256, pricing_mode,
            price_basis, base_cents, extras_cents, total_cents, total_unknown_reason, overhead_pct, overhead_override_reason, overhead_max_pct,
            margin_pct, floor_check, constants_version, recipe_id, recipe_version, priced_at, hold_days, snapshot_json, snapshot_sha256,
            customer_json, view_estimate, view_internal, warnings, prepared_by, created_at, created_xact, state, state_reason, approved_by,
            approved_at, approved_snapshot_sha256, document_sha256, to_char(valid_until, 'YYYY-MM-DD') as valid_until, accepted_by, accepted_at,
            accepted_evidence_id, acceptance_key, closed_by, closed_at, withdrawn, issued_by, issued_at, issued_delivery_id, revision, updated_at
          from estimate_version order by created_at, id`,
  },
  { table: "estimate_version_measurement", sql: "select id, company_id, version_id, measurement_id, created_at from estimate_version_measurement order by created_at, id" },
  { table: "estimate_version_price_event", sql: "select id, company_id, version_id, price_event_id, created_at from estimate_version_price_event order by created_at, id" },
  {
    table: "estimate_document",
    sql: `select id, company_id, version_id, kind, media_type, renderer, document_json, document_json_sha256, byte_size, sha256, created_by,
            created_at, created_xact from estimate_document order by created_at, id`,
  },
  // Agreements (T13): every column but the stored bytes, which go in agreements/ beside the CSV, each with its SHA-256,
  // and the link tokens' hashes, which never leave the server (manifest.json, leftOut).
  {
    table: "agreement",
    sql: `select id, company_id, project_id, option_id, version_id, version_number, quote_document_sha256, rules_pack_version, rules_pack_sha256,
            rules_pack_counsel, time_zone, paper_of_record, owner_check_source, to_char(owner_checked_on, 'YYYY-MM-DD') as owner_checked_on,
            contract_sha256, notice_sha256, idempotency_key, request_sha256, state, approved_by, approved_at, created_xact, oral_notice_at,
            oral_notice_by, oral_notice_recorded_by, oral_notice_recorded_at, executed_at, executed_by, executed_xact, execution_key,
            acceptance_evidence_id, hold_released_at, hold_release_kind, hold_override_reason, hold_released_by, work_commenced_at,
            cancellation_sent_at, cancellation_received_at, cancellation_method, cancellation_postmark_unreadable, cancellation_note, cancellation_file_id,
            to_char(refund_due_by, 'YYYY-MM-DD') as refund_due_by, cancelled_by, cancelled_at, cancelled_xact, void_reason, voided_by, voided_at,
            revision, created_at, updated_at, storm_answer, insurance_answer, rule_set
          from agreement order by created_at, id`,
  },
  {
    table: "agreement_signer",
    sql: "select id, company_id, agreement_id, project_contact_id, display_name, relationship, position, created_at from agreement_signer order by created_at, id",
  },
  {
    table: "agreement_document",
    sql: `select id, company_id, agreement_id, kind, schema, media_type, renderer, document_json, document_json_sha256, byte_size, sha256, created_by,
            created_at, created_xact, wording_record from agreement_document order by created_at, id`,
  },
  {
    table: "agreement_return_file",
    sql: "select id, company_id, agreement_id, purpose, media_type, byte_size, sha256, uploaded_by, created_at from agreement_return_file order by created_at, id",
  },
  {
    table: "agreement_signature",
    sql: `select id, company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, method, capability_mode, returned_file_id,
            signed_at_stated, notice_acknowledged_at, ack_returned_file_id, typed_name, link_id, recorded_by, recorded_at, idempotency_key,
            request_sha256, created_xact from agreement_signature order by recorded_at, id`,
  },
  {
    table: "deadline_clock",
    sql: `select id, company_id, agreement_id, kind, trigger, starts_at, to_char(start_local_day, 'YYYY-MM-DD') as start_local_day, due_at,
            to_char(due_local_day, 'YYYY-MM-DD') as due_local_day, unknown_reason, rule, rules_pack_version, rules_pack_sha256, created_by,
            created_at, created_xact from deadline_clock order by created_at, id`,
  },
  {
    table: "signed_link",
    sql: `select id, company_id, project_id, version_id, agreement_id, project_contact_id, purpose, files, expires_at, revoked_at, revoked_by,
            revoke_reason, created_by, created_at, created_xact from signed_link order by created_at, id`,
  },
  {
    table: "delivery",
    sql: `select id, company_id, project_id, version_id, agreement_id, payment_document_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
            recipient_snapshot, files, to_char(link_expires_on, 'YYYY-MM-DD') as link_expires_on, link_id, message_text, message_sha256, status,
            suppressed_reason, failed_reason, idempotency_key, request_sha256, created_by, created_at, created_xact, approved_by, approved_at,
            handed_by, handed_at, sent_at, sent_xact, outcome_by, outcome_at, revision, updated_at, closeout_document_id
          from delivery order by created_at, id`,
  },
  // Payments (T14): the schedule and its installments, each inbound event and the payment row that applied it, the money
  // documents and the contractor's work days. Money in integer cents; days as YYYY-MM-DD. The document PDFs go in payments/
  // beside the CSV, each with its SHA-256.
  { table: "payment_schedule", sql: `select id, company_id, project_id, agreement_id, version_id, schedule_number, supersedes_id, contract_cents, deposit_rule, cap_check, settings_version, idempotency_key, request_sha256, created_by, created_at, created_xact from payment_schedule order by created_at, id` },
  { table: "installment", sql: `select id, company_id, schedule_id, agreement_id, kind, amount_cents, due_upon, to_char(due_on, 'YYYY-MM-DD') as due_on, lien_waiver_point, created_by, created_at, created_xact from installment order by created_at, id` },
  { table: "inbound_event", sql: `select id, company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, conflicts_with_id, received_by, received_at, received_xact, received_while_executed from inbound_event order by received_at, id` },
  { table: "payment_event", sql: `select id, company_id, project_id, agreement_id, schedule_id, inbound_event_id, kind, amount_cents, installment_kind, relates_to_id, payer_type, payer_contact_id, to_char(occurred_on, 'YYYY-MM-DD') as occurred_on, tender, reference, capability_mode, recorded_by, recorded_at, recorded_xact from payment_event order by recorded_at, id` },
  { table: "payment_document", sql: `select id, company_id, project_id, agreement_id, schedule_id, kind, installment_kind, payment_event_id, corrects_document_id, schema, media_type, renderer, contract_cents, paid_to_date_cents, due_now_cents, amount_cents, number, number_unknown_reason, document_json, document_json_sha256, byte_size, sha256, idempotency_key, request_sha256, created_by, created_at, created_xact, wording_record, printed_text from payment_document order by created_at, id` },
  { table: "work_day", sql: `select id, company_id, agreement_id, party, crew_member_id, kind, to_char(work_day, 'YYYY-MM-DD') as work_day, corrects_id, note, idempotency_key, request_sha256, entered_by, entered_at, entered_xact from work_day order by entered_at, id` },
  // A36a E3: the General contractor's work-day proposals (migration 105), every row.
  { table: "work_day_proposal", sql: `select id, company_id, project_id, to_char(proposed_day, 'YYYY-MM-DD') as proposed_day, note, status, idempotency_key, request_sha256, proposed_by, decided_by, decided_at, decision_reason, decision_key, work_day_id, revision, created_at, updated_at from work_day_proposal order by created_at, id` },
  // A36b: the change requests and their events (migration 107), every row. A line's cost is the company's own; the file is the Owner's.
  { table: "change_request", sql: `select id, company_id, project_id, root_version_id, kind, reason, mid_install, hidden_condition_id, lines, idempotency_key, request_sha256, created_by, created_at, created_xact from change_request order by created_at, id` },
  { table: "change_request_event", sql: `select id, company_id, project_id, change_request_id, kind, reason, version_id, actor, created_at from change_request_event order by created_at, id` },
  // A10: the material days behind the lien deadline (a delivery moves it; a return, a credit and a pick-up never do).
  { table: "material_day", sql: `select id, company_id, agreement_id, kind, to_char(occurred_on, 'YYYY-MM-DD') as occurred_on, corrects_id, note, idempotency_key, request_sha256, entered_by, entered_at, entered_xact from material_day order by entered_at, id` },
  // A10: the crew and its documents, production records and work orders. The job documents' bytes are in job-documents/.
  // The model file of a job (A28, migration 100): every row, the ended ones too. The bytes are in model-files/ (read by row, like job documents).
  { table: "job_model_file", sql: `select id, company_id, project_id, blob_key, sha256, byte_size, file_name, media_type, attached_by, attached_at, ended_by, ended_at, revision, created_at, updated_at, area_id from job_model_file order by attached_at, id` },
  { table: "job_document", sql: `select id, company_id, project_id, crew_member_id, kind, blob_key, sha256, media_type, byte_size, file_name, idempotency_key, request_sha256, created_by, created_at, created_xact, area_id from job_document order by created_at, id` },
  { table: "crew_member", sql: `select id, company_id, display_name, trades, user_id, pay_to, payment_terms, rate_override_cents, form_1099, active, revision, idempotency_key, request_sha256, created_by, created_at, updated_at from crew_member order by created_at, id` },
  { table: "crew_document", sql: `select id, company_id, crew_member_id, kind, job_document_id, to_char(expires_on, 'YYYY-MM-DD') as expires_on, supersedes_id, idempotency_key, request_sha256, created_by, created_at, created_xact from crew_document order by created_at, id` },
  { table: "schedule_entry", sql: `select id, company_id, project_id, kind, to_char(starts_on, 'YYYY-MM-DD') as starts_on, to_char(ends_on, 'YYYY-MM-DD') as ends_on, status, crew_member_id, supersedes_id, reschedule_reason, move_group, confirmation_note, confirmation_document_id, idempotency_key, request_sha256, created_by, created_at, created_xact from schedule_entry order by created_at, id` },
  { table: "permit", sql: `select id, company_id, project_id, permit_required, no_permit_reason, status, authority, permit_number, fee_cents, card_fee_cents, to_char(applied_on, 'YYYY-MM-DD') as applied_on, to_char(issued_on, 'YYYY-MM-DD') as issued_on, to_char(finaled_on, 'YYYY-MM-DD') as finaled_on, inspections, posted_card_photo_id, file_ids, sources, supersedes_id, idempotency_key, request_sha256, created_by, created_at, created_xact from permit order by created_at, id` },
  { table: "site_review", sql: `select id, company_id, project_id, schedule_entry_id, weather_ok, site_ok, safety_note, idempotency_key, request_sha256, created_by, created_at, created_xact from site_review order by created_at, id` },
  { table: "work_order_version", sql: `select id, company_id, project_id, agreement_id, number, supersedes_id, contract_version_id, schema, content_json, content_sha256, idempotency_key, request_sha256, created_by, created_at, created_xact from work_order_version order by created_at, id` },
  { table: "work_order_acceptance", sql: `select id, company_id, work_order_version_id, crew_member_id, decision, typed_name, reason, on_behalf, idempotency_key, request_sha256, created_by, created_at, created_xact from work_order_acceptance order by created_at, id` },
  // A11: suppliers, material orders with their lines and events, supplier invoices and credits, job cost entries (one row per
  // state of a line, never added together) and readiness sign-offs. Receipts and return slips are job documents (job-documents/).
  { table: "supplier", sql: `select id, company_id, name, kind, store_ref, phone, email, address_line, note, active, revision, idempotency_key, request_sha256, created_by, created_at, created_xact, updated_at from supplier order by created_at, id` },
  { table: "material_order", sql: `select id, company_id, project_id, agreement_id, contract_version_id, supplier_id, fulfilment, source, change_version_id, warnings, idempotency_key, request_sha256, created_by, created_at, created_xact from material_order order by created_at, id` },
  { table: "material_order_setting", sql: `select id, company_id, order_id, supplier_id, fulfilment, seq, idempotency_key, request_sha256, created_by, created_at, created_xact from material_order_setting order by created_at, id` },
  { table: "material_order_line", sql: `select id, company_id, order_id, line_key, product_id, sku, label, unit, ordered_units, quantity_unknown_reason, unit_cents, price_unknown_reason, price_event_id, reorder_of_line_id, created_by, created_at, created_xact from material_order_line order by created_at, id` },
  { table: "material_event", sql: `select id, company_id, line_id, kind, units, job_document_id, to_char(occurred_on, 'YYYY-MM-DD') as occurred_on, received_as, note, paid_unit_cents, paid_price_unknown_reason, purchase_ref, idempotency_key, request_sha256, created_by, created_at, created_xact from material_event order by created_at, id` },
  { table: "supplier_cost_event", sql: `select id, company_id, order_id, kind, amount_cents, invoice_id, to_char(occurred_on, 'YYYY-MM-DD') as occurred_on, job_document_id, idempotency_key, request_sha256, created_by, created_at, created_xact from supplier_cost_event order by created_at, id` },
  { table: "material_receipt", sql: `select id, company_id, order_id, subtotal_cents, tax_cents, total_cents, rebate_cents, to_char(occurred_on, 'YYYY-MM-DD') as occurred_on, job_document_id, cost_entry_id, idempotency_key, request_sha256, created_by, created_at, created_xact from material_receipt order by created_at, id` },
  { table: "paperwork_fix", sql: `select id, seq, company_id, project_id, withdraws_id, document_kind, document_id, document_label, what, minutes, reason, idempotency_key, request_sha256, created_by, created_at, created_xact from paperwork_fix order by seq` },
  { table: "pilot_baseline", sql: `select id, seq, company_id, fixes, arrive_minutes, roof_minutes, office_minutes, photos_documents, idempotency_key, request_sha256, created_by, created_at, created_xact from pilot_baseline order by seq` },
  // owner6 (migration 230): a customer's late cancellation request and the Owner's decisions on it. costs_kept_cents is integer cents.
  { table: "cancellation_request", sql: `select seq, id, company_id, agreement_id, sent_at, received_at, method, postmark_unreadable, note, file_id, insurer_denial, why, recorded_by, recorded_at from cancellation_request order by seq` },
  { table: "cancellation_decision", sql: `select seq, id, company_id, request_id, decision, costs_kept_cents, note, decided_by, decided_at from cancellation_decision order by seq` },
  // legal1 (migration 341): each press of Acknowledge on a warning, with the sentence and facts shown.
  { table: "warning_ack", sql: `select seq, id, company_id, project_id, warning_key, subject_table, subject_id, fingerprint, warning_text, warning_values, acknowledged_by, acknowledged_at, created_xact from warning_ack order by seq` },
  { table: "pilot_review_result", sql: `select id, seq, company_id, figure, result, to_char(checked_on, 'YYYY-MM-DD') as checked_on, checked_by_name, note, idempotency_key, request_sha256, created_by, created_at, created_xact from pilot_review_result order by seq` },
  { table: "cost_entry", sql: `select id, company_id, project_id, posts_to_project_id, line_key, state, amount_cents, unknown_reason, no_charge_reason, crew_member_id, material_order_id, kind, corrects_id, paid_reference, note, idempotency_key, request_sha256, created_by, created_at, created_xact from cost_entry order by created_at, id` },
  { table: "readiness_signoff", sql: `select id, company_id, project_id, agreement_id, contract_version_id, work_order_version_id, schedule_entry_id, schema, facts_json, facts_sha256, signed_by, signed_at, signed_xact, idempotency_key, request_sha256 from readiness_signoff order by signed_at, id` },
  // Change orders (T15, A9): the money and reason of each change, and the file the customer returned signed. The returned
  // bytes are binary: they go in files of their own (change-orders/), not in these rows.
  { table: "change_order", sql: `select id, company_id, project_id, option_id, version_id, root_version_id, base_version_id, kind, reason, mid_install, old_total_cents, new_total_cents, change_cents, change_lines, created_by, created_at, created_xact from change_order order by created_at, id` },
  { table: "change_order_return_file", sql: `select id, company_id, version_id, method, media_type, byte_size, sha256, document_sha256, idempotency_key, request_sha256, created_by, created_at, created_xact from change_order_return_file order by created_at, id` },
  // The signed copy of a sent quote version (A31b): its bytes go in signed-copies/, not in these rows.
  { table: "quote_signed_copy", sql: `select id, company_id, version_id, method, media_type, byte_size, sha256, document_sha256, idempotency_key, request_sha256, created_by, created_at, created_xact from quote_signed_copy order by created_at, id` },
  // Closeout (A12a): the punch list, the checklist lines, the three completion records, the stored certificate and warranty (their PDF
  // bytes go in closeout/, not in these rows) and the warranty facts.
  { table: "punch_item", sql: `select id, company_id, project_id, text, status, photo_id, supersedes_id, idempotency_key, request_sha256, created_by, created_at, created_xact from punch_item order by created_at, id` },
  { table: "closeout_check", sql: `select id, company_id, project_id, line_key, done, evidence_table, evidence_id, note, idempotency_key, request_sha256, created_by, created_at, created_xact from closeout_check order by created_at, id` },
  { table: "review_request", sql: "select id, company_id, project_id, contact_point_id, body, handed_to_membership_id, handed_by_membership_id, handed_at, result, result_other, result_by_membership_id, result_at, revision, created_at, updated_at from review_request order by created_at, id" },
  { table: "completion_record", sql: `select id, company_id, project_id, kind, to_char(completed_on, 'YYYY-MM-DD') as completed_on, supersedes_id, idempotency_key, request_sha256, created_by, created_at, created_xact from completion_record order by created_at, id` },
  { table: "closeout_document", sql: `select id, company_id, project_id, agreement_id, kind, schema, contract_version_id, media_type, canonical_json, canonical_sha256, byte_size, sha256, number, number_unknown_reason, supersedes_id, idempotency_key, request_sha256, created_by, created_at, created_xact from closeout_document order by created_at, id` },
  { table: "warranty_record", sql: `select id, company_id, project_id, labor_years, manufacturer_registration_number, product, color, to_char(starts_on, 'YYYY-MM-DD') as starts_on, shift_code_document_id, receipt_document_id, registration_document_id, supersedes_id, idempotency_key, request_sha256, created_by, created_at, created_xact from warranty_record order by created_at, id` },
  // Inspection and measure records (A30): the checklist answers, findings, hidden conditions, their photo links and the order waste. All
  // append-only; a correction or a retraction is a new row naming the one it supersedes. The photo bytes are in photos/.
  { table: "inspection_answer", sql: `select id, company_id, project_id, line, answer, note, supersedes_id, created_by, created_at from inspection_answer order by created_at, id` },
  { table: "inspection_finding", sql: `select id, company_id, project_id, kind, note, retracted, supersedes_id, idempotency_key, created_by, created_at from inspection_finding order by created_at, id` },
  { table: "hidden_condition", sql: `select id, company_id, project_id, what, section_id, sheets, note, supersedes_id, created_by, created_at from hidden_condition order by created_at, id` },
  { table: "inspection_photo", sql: `select id, company_id, project_id, photo_id, line, finding_id, hidden_condition_id, created_by, created_at from inspection_photo order by created_at, id` },
  { table: "project_waste", sql: `select id, company_id, project_id, percent, reason, idempotency_key, created_by, created_at from project_waste order by created_at, id` },
  // Roof Layer Studio intake (migration 140): the saved file's record, its draft lines, who confirmed what, and the studio's own price totals.
  // The estimate is read through its view (the app role cannot select the base table): the export is the Owner's or an Admin's, who hold cost.read.
  { table: "studio_import", sql: `select id, company_id, project_id, property_id, blob_key, sha256, byte_size, file_name, studio_format, studio_version, studio_name, studio_saved_at, house_source, studio_tier, notes, imported_by, imported_at, area_id from studio_import order by imported_at, id` },
  { table: "studio_import_line", sql: `select id, company_id, import_id, seq, kind, value, studio_value, unit, label, studio_zero, uncertainty, note from studio_import_line order by import_id, seq, id` },
  { table: "studio_import_confirmation", sql: `select id, company_id, line_id, measurement_id, as_zero, confirmed_by, confirmed_at from studio_import_confirmation order by confirmed_at, id` },
  { table: "studio_import_estimate", sql: `select id, company_id, import_id, store, amount_cents, status, saved_on from studio_import_estimate_visible order by import_id, store, id` },
  // Canvassing (MX4): statuses, notes and assignments per building of the shared index, canvassers' peddler licences
  // (W6) and territories. Coordinates come from the shared index, credited in the canvass CSV; no contact data exists.
  { table: "canvass_event", sql: `select id, company_id, building_id, kind, status, dnk_reason, note, assigned_to, idempotency_key, request_sha256, actor, at, seq, area_id from canvass_event order by seq` },
  { table: "canvasser_licence", sql: `select id, company_id, membership_id, licence_number, to_char(expires_on, 'YYYY-MM-DD') as expires_on, recorded_by, recorded_at, seq from canvasser_licence order by seq` },
  { table: "territory", sql: `select id, company_id, name, st_asgeojson(area, 6) as area, area_id, assigned_to, to_char(storm_day, 'YYYY-MM-DD') as storm_day, created_by, created_at, retired_at, revision, updated_at from territory order by created_at, id` },
  // The City's records (A15c): the company's tag changes, refresh runs and export uploads. The City permit and parcel stores themselves are shared
  // reference tables, the same for every company: they are not exported here (see manifest.json, leftOut) and are in every backup.
  { table: "city_tag_change", sql: "select seq, id, company_id, permit_number, address_key, tag, note, created_by, created_at, area_id from city_tag_change order by seq" },
  // The export lines (description and contractor) are read through the Owner/Admin view: a request role has no grant on those columns.
  { table: "city_permit_export", sql: "select l.seq, l.company_id, l.upload_id, l.line, l.permit_number, l.description, l.contractor, l.source, x.area_id from city_permit_export_log l join city_permit_export x on x.seq = l.seq order by l.seq" },
  { table: "city_refresh_run", sql: "select id, company_id, layer, started_by, started_at, state, pages, rows_read, rows_new, rows_changed, resume_offset, resume_after, to_char(data_as_of, 'YYYY-MM-DD') as data_as_of, finished_at, failure, resumed_by, resumed_at, area_id, region_key from city_refresh_run order by started_at, id" },
  { table: "storm_import_run", sql: "select id, company_id, region_key, started_by, started_at, to_char(day_from, 'YYYY-MM-DD') as day_from, to_char(day_to, 'YYYY-MM-DD') as day_to, sources, state, reports_stored, mesh_days, source_days_unavailable, finished_at, failure from storm_import_run order by started_at, id" },
  { table: "city_export_upload", sql: "select l.seq, l.id, l.company_id, l.uploaded_by, l.uploaded_at, l.file_name, l.file_sha256, l.rows_in_file, l.matched, l.unmatched, l.has_contractor_column, l.unmatched_rows, x.area_id from city_export_upload_log l join city_export_upload x on x.seq = l.seq order by l.seq" },
  { table: "source_definition", sql: "select id, company_id, namespace, name, publisher, product_version, urls, reviewed_on, rights, attribution, capability_mode, enabled, revision from source_definition order by namespace" },
  { table: "source_record", sql: "select id, company_id, source_definition_id, raw_key, payload_hash, retrieved_at, capability_mode from source_record order by retrieved_at, id" },
  { table: "evidence", sql: "select id, company_id, kind, capability_mode, captured_at, captured_by, subject_table, subject_id, detail from evidence order by captured_at, id" },
  { table: "audit_event", sql: "select id, company_id, at, actor_user_id, actor_link_id, action, table_name, record_id, before, after from audit_event order by id" },
];

/** A number, with or without a sign, as the database writes one (a cent amount, a delta, a phone number with its plus): data, not a formula. */
const PLAIN_NUMBER = /^[+-]?\d+(\.\d+)?$/;

/**
 * Text stored as typed (a price file's cell, a note) may begin like a spreadsheet formula. The export keeps the text and puts a single quote in front of a
 * leading =, +, -, @, tab or carriage return, so a spreadsheet shows it and never runs it. A number is left as it is.
 */
function neutralised(s: string, value: unknown): string {
  return typeof value === "string" && /^[=+\-@\t\r]/.test(s) && !PLAIN_NUMBER.test(s) ? `'${s}` : s;
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const raw =
    value instanceof Date ? value.toISOString() : typeof value === "object" ? JSON.stringify(value) : String(value);
  const s = neutralised(raw, value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(fields: string[], rows: Record<string, unknown>[]): string {
  return [fields.join(","), ...rows.map((r) => fields.map((f) => cell(r[f])).join(","))].join("\r\n") + "\r\n";
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** A technical limit of the zip format (no ZIP64), not a product setting: each part's photos stay below it. */
export const EXPORT_PART_BYTES = 3_900_000_000;

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif" };

interface FileEntry {
  path: string;
  table?: string;
  rows?: number;
  bytes: number;
  sha256: string;
  photoId?: string;
  /** A customer quote PDF (T12): the version it was approved for. */
  versionId?: string;
  /** An agreement's stored document or returned file (T13). */
  agreementId?: string;
  /** A job document read from the blob store (A10). */
  jobDocumentId?: string;
}

export interface ExportPlan {
  exportId: string;
  fileName: string;
  createdAt: Date;
  companyName: string;
  part: number;
  parts: number;
  files: Array<{ path: string; bytes: Uint8Array }>;
  fileEntries: FileEntry[];
  photos: Array<{ id: string; path: string; blobKey: string; size: number; sha256: string; durable: boolean }>;
  /**
   * This part's returned files (T13): the customer's signed paper, up to PHO-3 each. Like photos, each is in one part
   * only and counts toward that part's size; its bytes are read one at a time while the zip streams, never held with
   * the records (T13 review F31).
   */
  returned?: Array<{ id: string; path: string; size: number; sha256: string; agreementId?: string; versionId?: string }>;
  /**
   * This part's job documents (A10), from the blob store the photos use: up to PHO-3 each, sliced into parts with the
   * photos and streamed from the store one at a time.
   */
  jobDocuments?: Array<{ id: string; path: string; blobKey: string; size: number; sha256: string }>;
  manifest: Record<string, unknown>;
}

export class NoSuchPartError extends Error {}

/** A synced photo as the export slices it into parts. */
export interface ExportPhoto {
  id: string;
  size: number;
}

/**
 * Splits photos, in the order given, into parts whose photos stay below `limit` bytes (a zip without ZIP64 stops
 * at 4 GiB). A photo is never split; one larger than the limit gets a part of its own. Pure.
 */
export function slicePhotos<T extends ExportPhoto>(photos: T[], limit = EXPORT_PART_BYTES): T[][] {
  const slices: T[][] = [[]];
  let used = 0;
  for (const p of photos) {
    if (used + p.size > limit && slices.at(-1)!.length) {
      slices.push([]);
      used = 0;
    }
    slices.at(-1)!.push(p);
    used += p.size;
  }
  return slices;
}

/** The photos an export holds: synced by `asOf`, in capture order. Every part of one export uses the same set. */
const EXPORT_PHOTOS_SQL = `select id, project_id, stage, blob_key, size_bytes, sha256, mime, durable_at from photo
  where state = 'synced' and synced_at <= $1 order by captured_at, id`;

/** The returned files an export holds (T13): uploaded by `asOf`, sliced into parts with the photos, ahead of them. */
const EXPORT_RETURNS_SQL = `select f.id, a.project_id, f.agreement_id, f.purpose, f.media_type, f.sha256, f.byte_size from agreement_return_file f
  join agreement a on a.company_id = f.company_id and a.id = f.agreement_id where f.created_at <= $1 order by a.project_id, f.agreement_id, f.created_at, f.id`;

/** The returned signed change orders an export holds (A9): filed by `asOf`, sliced into parts with the agreement returns. */
const EXPORT_CHANGE_RETURNS_SQL = `select f.id, v.project_id, f.version_id, f.media_type, f.sha256, f.byte_size from change_order_return_file f
  join estimate_version v on v.company_id = f.company_id and v.id = f.version_id where f.created_at <= $1 order by v.project_id, f.version_id, f.created_at, f.id`;

/** The signed copies of sent quote versions an export holds (A31b): filed by `asOf`, sliced into parts with the other returned files. */
const EXPORT_QUOTE_COPIES_SQL = `select f.id, v.project_id, f.version_id, f.media_type, f.sha256, f.byte_size from quote_signed_copy f
  join estimate_version v on v.company_id = f.company_id and v.id = f.version_id where f.created_at <= $1 order by v.project_id, f.version_id, f.created_at, f.id`;

/** The job documents an export holds (A10): filed by `asOf`, sliced into parts with the photos, after the returned files. */
const EXPORT_JOB_DOCUMENTS_SQL = `select id, project_id, crew_member_id, blob_key, sha256, media_type, byte_size from job_document
  where created_at <= $1 order by created_at, id`;

/**
 * The Roof Layer Studio files an export holds (migration 140): each saved file's bytes, unchanged, from the same blob store as the job documents,
 * sliced into parts with them. Listed as job documents (the plan's jobDocuments, the manifest's jobDocuments) under studio-imports/<project id>/.
 */
const EXPORT_STUDIO_IMPORTS_SQL = `select id, project_id, blob_key, sha256, byte_size from studio_import where imported_at <= $1 order by imported_at, id`;

/** The model files an export holds (A28): attached by `asOf`, ended ones too; sliced into parts with the job documents, whose way they go. */
const EXPORT_MODEL_FILES_SQL = `select id, project_id, blob_key, sha256, media_type, byte_size from job_model_file
  where attached_at <= $1 order by attached_at, id`;

/** The file extension of a stored PDF or image (T13, T15, A28). */
const RETURN_EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** How many parts an export as of `asOf` has, for the Owner's export buttons. Inside a tenant transaction. */
export async function exportParts(c: pg.PoolClient, asOf: Date): Promise<{ asOf: string; parts: number; photos: number; bytes: number }> {
  const { rows } = await c.query<{ id: string; size_bytes: string }>(EXPORT_PHOTOS_SQL, [asOf]);
  const { rows: returned } = await c.query<{ id: string; byte_size: number }>(EXPORT_RETURNS_SQL, [asOf]);
  const photos = rows.map((r) => ({ id: r.id, size: Number(r.size_bytes) }));
  const { rows: changeReturned } = await c.query<{ id: string; byte_size: number }>(EXPORT_CHANGE_RETURNS_SQL, [asOf]);
  const { rows: quoteCopies } = await c.query<{ id: string; byte_size: number }>(EXPORT_QUOTE_COPIES_SQL, [asOf]);
  const { rows: jobDocuments } = await c.query<{ id: string; byte_size: number }>(EXPORT_JOB_DOCUMENTS_SQL, [asOf]);
  const { rows: studioImports } = await c.query<{ id: string; byte_size: number }>(EXPORT_STUDIO_IMPORTS_SQL, [asOf]);
  const { rows: modelFiles } = await c.query<{ id: string; byte_size: number }>(EXPORT_MODEL_FILES_SQL, [asOf]);
  const items = [
    ...returned.map((r) => ({ id: r.id, size: Number(r.byte_size) })),
    ...changeReturned.map((r) => ({ id: r.id, size: Number(r.byte_size) })),
    ...quoteCopies.map((r) => ({ id: r.id, size: Number(r.byte_size) })),
    ...jobDocuments.map((r) => ({ id: r.id, size: Number(r.byte_size) })),
    ...studioImports.map((r) => ({ id: r.id, size: Number(r.byte_size) })),
    ...modelFiles.map((r) => ({ id: r.id, size: Number(r.byte_size) })),
    ...photos,
  ];
  return { asOf: asOf.toISOString(), parts: slicePhotos(items).length, photos: photos.length, bytes: photos.reduce((n, p) => n + p.size, 0) };
}

/**
 * Plans the export inside a tenant transaction: every record, the summary and this part's photos. The runtime role has
 * no rights on schema_migrations or the auth tables, by design, so the caller supplies both: the schema version comes
 * from schema_version() (migration 011), the database's own newest migration, and the member names from
 * company_member_names(), which returns only this company's members, on the same tenant connection.
 */
export async function planExport(
  c: pg.PoolClient,
  meta: {
    userId: string;
    schemaVersion: string;
    names: (ids: string[]) => Promise<Map<string, string>>;
    part?: number;
    /** Photos synced by this time; every part of one export passes the same value (default: now). */
    asOf?: Date;
  },
): Promise<ExportPlan> {
  const exportId = randomUUID();
  const createdAt = new Date();
  const files: Array<{ path: string; bytes: Uint8Array }> = [];
  const fileEntries: FileEntry[] = [];
  const data: Record<string, Record<string, unknown>[]> = {};

  for (const spec of TABLES) {
    const res = await c.query(spec.sql);
    data[spec.table] = res.rows;
    const columns = res.fields.map((f) => f.name);
    if (spec.table === "project") {
      // The effective source key is in the query; its words come from the company's list (a rename shows on old projects too).
      const list = await loadLeadSources(c);
      for (const r of res.rows) r.lead_source_label = labelOf(list, String(r.lead_source_key));
      columns.push("lead_source_label");
    }
    const bytes = strToU8(toCsv(columns, res.rows));
    const path = `csv/${spec.table}.csv`;
    files.push({ path, bytes });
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
      { text: `Work: ${p.work_type}. Lead source: ${Object.hasOwn(LEAD_SOURCES, String(p.lead_source)) ? `${p.lead_source}${p.lead_source_other ? ` (${p.lead_source_other})` : ""}` : p.lead_source_label}. Lead class: ${p.lead_class}.` },
      { text: `People: ${people.join("; ") || "none on file"}.` },
      { text: `Next action: ${p.next_action}, due ${p.next_action_due}, accountable ${who(p.accountable_user_id)}.` },
      { text: `Stages: ${stages.join(", ") || "none started"}. Calls logged: ${calls}. Upcoming appointments: ${appts.map((a) => (a.starts_at as Date).toISOString()).join(", ") || "none"}.` },
    );
  }
  const pdf = textPdf(`${company.name} records export`, lines);
  files.push({ path: "records-summary.pdf", bytes: pdf });
  fileEntries.push({ path: "records-summary.pdf", bytes: pdf.length, sha256: sha256(pdf) });

  // The customer quote PDFs (T12), byte for byte as stored at approval, hashed again as they are written.
  const { rows: quotes } = await c.query<{ project_id: string; number: number; version_id: string; kind: string; pdf: Buffer }>(
    `select v.project_id, v.number, v.id as version_id, d.kind, d.pdf from estimate_document d
       join estimate_version v on v.company_id = d.company_id and v.id = d.version_id
      order by v.project_id, v.number, v.id`,
  );
  for (const q of quotes) {
    const bytes = new Uint8Array(q.pdf);
    // A change order's document (T15) sits beside the quotes under its version id.
    const path = q.kind === "change_order" ? `quotes/${q.project_id}/${q.version_id}-change-order.pdf` : `quotes/${q.project_id}/v${q.number}-${q.version_id}.pdf`;
    files.push({ path, bytes });
    fileEntries.push({ path, versionId: q.version_id, bytes: bytes.length, sha256: sha256(bytes) });
  }

  // The completion certificates and warranties (A12a), byte for byte as stored, hashed again as they are written.
  const { rows: closeoutDocs } = await c.query<{ project_id: string; agreement_id: string; kind: string; id: string; pdf: Buffer }>(
    `select d.project_id, d.agreement_id, d.kind, d.id, d.pdf from closeout_document d order by d.project_id, d.created_at, d.id`,
  );
  for (const d of closeoutDocs) {
    const bytes = new Uint8Array(d.pdf);
    const path = `closeout/${d.project_id}/${d.id}-${d.kind}.pdf`;
    files.push({ path, bytes });
    fileEntries.push({ path, agreementId: d.agreement_id, bytes: bytes.length, sha256: sha256(bytes) });
  }

  // The agreements' documents and returned files (T13), byte for byte as stored, hashed again as they are written.
  const { rows: agreementDocs } = await c.query<{ project_id: string; agreement_id: string; kind: string; pdf: Buffer }>(
    `select a.project_id, d.agreement_id, d.kind, d.pdf from agreement_document d
       join agreement a on a.company_id = d.company_id and a.id = d.agreement_id order by a.project_id, d.agreement_id, d.kind`,
  );
  for (const d of agreementDocs) {
    const bytes = new Uint8Array(d.pdf);
    const path = `agreements/${d.project_id}/${d.agreement_id}-${d.kind}.pdf`;
    files.push({ path, bytes });
    fileEntries.push({ path, agreementId: d.agreement_id, bytes: bytes.length, sha256: sha256(bytes) });
  }
  // The payment documents (T14): each invoice, receipt and credit memo byte for byte as stored, hashed as it is written.
  const { rows: paymentDocs } = await c.query<{ project_id: string; agreement_id: string; kind: string; id: string; pdf: Buffer }>(
    `select d.project_id, d.agreement_id, d.kind, d.id, d.pdf from payment_document d order by d.project_id, d.agreement_id, d.created_at, d.id`,
  );
  for (const d of paymentDocs) {
    const bytes = new Uint8Array(d.pdf);
    const path = `payments/${d.project_id}/${d.agreement_id}-${d.kind}-${d.id}.pdf`;
    files.push({ path, bytes });
    fileEntries.push({ path, agreementId: d.agreement_id, bytes: bytes.length, sha256: sha256(bytes) });
  }
  // Returned files and photos in parts below the zip format's 4 GiB: the returned files first, then the photos in capture
  // order; the records go in every part. The set is pinned by asOf, so the parts of one export neither overlap nor miss a
  // file uploaded or a photo synced between downloads. Returned files are listed here and read while the zip streams.
  const asOf = meta.asOf ?? createdAt;
  const { rows: returnedRows } = await c.query<{ id: string; project_id: string; agreement_id: string; purpose: string; media_type: string; sha256: string; byte_size: number }>(
    EXPORT_RETURNS_SQL,
    [asOf],
  );
  const returnedItems = returnedRows.map((f) => ({
    kind: "return" as const,
    id: f.id,
    size: Number(f.byte_size),
    sha256: f.sha256,
    agreementId: f.agreement_id,
    path: `agreements/${f.project_id}/${f.agreement_id}-return-${f.purpose}-${f.sha256.slice(0, 12)}.${RETURN_EXT[f.media_type] ?? "bin"}`,
  }));
  const { rows: changeRows } = await c.query<{ id: string; project_id: string; version_id: string; media_type: string; sha256: string; byte_size: number }>(
    EXPORT_CHANGE_RETURNS_SQL,
    [asOf],
  );
  // The returned signed change orders (A9) go the same way as the agreement returns: listed here, pinned by asOf, sliced
  // into parts, read while the zip streams, never held whole in the plan.
  const changeItems = changeRows.map((f) => ({
    kind: "return" as const,
    id: f.id,
    size: Number(f.byte_size),
    sha256: f.sha256,
    versionId: f.version_id,
    path: `change-orders/${f.project_id}/${f.version_id}-returned-${f.id}.${RETURN_EXT[f.media_type] ?? "bin"}`,
  }));
  const { rows: copyRows } = await c.query<{ id: string; project_id: string; version_id: string; media_type: string; sha256: string; byte_size: number }>(
    EXPORT_QUOTE_COPIES_SQL,
    [asOf],
  );
  // The signed copies of sent quote versions (A31b) go the same way as the returned change orders.
  const copyItems = copyRows.map((f) => ({
    kind: "return" as const,
    id: f.id,
    size: Number(f.byte_size),
    sha256: f.sha256,
    versionId: f.version_id,
    path: `signed-copies/${f.project_id}/${f.version_id}-signed-${f.id}.${RETURN_EXT[f.media_type] ?? "bin"}`,
  }));
  const { rows: jobDocRows } = await c.query<{ id: string; project_id: string | null; crew_member_id: string | null; blob_key: string; sha256: string; media_type: string; byte_size: number }>(
    EXPORT_JOB_DOCUMENTS_SQL,
    [asOf],
  );
  const { rows: studioRows } = await c.query<{ id: string; project_id: string; blob_key: string; sha256: string; byte_size: number }>(EXPORT_STUDIO_IMPORTS_SQL, [asOf]);
  const { rows: modelRows } = await c.query<{ id: string; project_id: string; blob_key: string; sha256: string; media_type: string; byte_size: number }>(EXPORT_MODEL_FILES_SQL, [asOf]);
  const jobDocItems = [
    ...jobDocRows.map((d) => ({
      kind: "jobdoc" as const,
      id: d.id,
      size: Number(d.byte_size),
      sha256: d.sha256,
      blobKey: d.blob_key,
      path: `job-documents/${d.project_id ?? `crew/${d.crew_member_id}`}/${d.id}.${RETURN_EXT[d.media_type] ?? "bin"}`,
    })),
    ...studioRows.map((d) => ({
      kind: "jobdoc" as const,
      id: d.id,
      size: Number(d.byte_size),
      sha256: d.sha256,
      blobKey: d.blob_key,
      path: `studio-imports/${d.project_id}/${d.id}.json`,
    })),
    // A28: a job's model files (the live one and the ended ones), read by row from the store like a job document.
    ...modelRows.map((d) => ({
      kind: "jobdoc" as const,
      id: d.id,
      size: Number(d.byte_size),
      sha256: d.sha256,
      blobKey: d.blob_key,
      path: `model-files/${d.project_id}/${d.id}.${RETURN_EXT[d.media_type] ?? "bin"}`,
    })),
  ];
  const { rows: photoRows } = await c.query<{
    id: string;
    project_id: string;
    stage: string;
    blob_key: string;
    size_bytes: string;
    sha256: string;
    mime: string;
    durable_at: Date | null;
  }>(EXPORT_PHOTOS_SQL, [asOf]);
  const synced = photoRows.map((p) => ({
    id: p.id,
    projectId: p.project_id,
    stage: p.stage,
    blobKey: p.blob_key,
    size: Number(p.size_bytes),
    sha256: p.sha256,
    mime: p.mime,
    durable: p.durable_at !== null,
  }));
  const slices = slicePhotos<
    { id: string; size: number } & (
      | { kind: "return"; sha256: string; agreementId?: string; versionId?: string; path: string }
      | ({ kind: "jobdoc" } & (typeof jobDocItems)[number])
      | ({ kind: "photo" } & (typeof synced)[number])
    )
  >([
    ...returnedItems,
    ...changeItems,
    ...copyItems,
    ...jobDocItems,
    ...synced.map((p) => ({ ...p, kind: "photo" as const })),
  ]);
  const part = meta.part ?? 1;
  if (!Number.isInteger(part) || part < 1 || part > slices.length) throw new NoSuchPartError(`This export has ${slices.length} part(s).`);
  const returned = slices[part - 1]!.flatMap((r) => (r.kind === "return" ? [{ id: r.id, path: r.path, size: r.size, sha256: r.sha256, ...(r.agreementId !== undefined ? { agreementId: r.agreementId } : {}), ...(r.versionId !== undefined ? { versionId: r.versionId } : {}) }] : []));
  const jobDocuments = slices[part - 1]!.flatMap((d) => (d.kind === "jobdoc" ? [{ id: d.id, path: d.path, blobKey: d.blobKey, size: d.size, sha256: d.sha256 }] : []));
  const photos = slices[part - 1]!.flatMap((p) => (p.kind === "photo" ? [p] : [])).map((p) => ({
    id: p.id,
    path: `photos/${p.projectId}/${p.stage}/${p.id}.${EXTENSIONS[p.mime] ?? "bin"}`,
    blobKey: p.blobKey,
    size: p.size,
    sha256: p.sha256,
    durable: p.durable,
  }));

  const manifest = {
    format: "rooftec-records-export/1",
    exportId,
    createdAt: createdAt.toISOString(),
    createdBy: meta.userId,
    company: { id: company.id, name: company.name },
    part: { number: part, of: slices.length, photosSyncedBy: asOf.toISOString(), photoIds: photos.map((p) => p.id), returnedFileIds: returned.map((r) => r.id), jobDocumentIds: jobDocuments.map((d) => d.id) },
    versions: { schema: meta.schemaVersion, constants: CONSTANTS_VERSION },
    units: {
      time: "ISO 8601 in UTC; shown to people in the company time zone",
      location: "WGS 84 latitude and longitude, decimal degrees",
      money:
        "integer cents (price_event.price_cents; estimate_version.base_cents, extras_cents and total_cents; payment_schedule.contract_cents; installment.amount_cents; payment_event.amount_cents; payment_document.contract_cents, paid_to_date_cents, due_now_cents and amount_cents)",
      percent: "percent with 4 decimals, numeric(7,4) (estimate_version.overhead_pct, overhead_max_pct and margin_pct)",
      quotes:
        "quotes/<project id>/v<number>-<version id>.pdf: each approved customer quote PDF byte for byte; estimate_version.document_sha256 and estimate_document.sha256 are its SHA-256",
      agreements:
        "agreements/<project id>/<agreement id>-<contract|notice|execution_record>.pdf: each agreement document byte for byte (agreement_document.sha256); agreements/<project id>/<agreement id>-return-<signature|acknowledgment|cancellation>-<first 12 of its SHA-256>.<pdf|jpg|png>: each returned file (agreement_return_file.sha256), in one part with the photos",
      payments:
        "payments/<project id>/<agreement id>-<invoice|receipt|credit_memo>-<document id>.pdf: each invoice, receipt and credit memo byte for byte (payment_document.sha256)",
      closeout:
        "closeout/<project id>/<document id>-<completion_certificate|warranty>.pdf: each completion certificate and warranty byte for byte (closeout_document.sha256)",
      changeOrders:
        "quotes/<project id>/<version id>-change-order.pdf: each change order's customer document (estimate_document.sha256); change-orders/<project id>/<version id>-returned-<file id>.<pdf|jpg|png>: each returned signed file (change_order_return_file.sha256)",
      quoteSignedCopies:
        "signed-copies/<project id>/<version id>-signed-<file id>.<pdf|jpg|png>: each signed copy of a sent quote version byte for byte (quote_signed_copy.sha256)",
      jobDocuments:
        "job-documents/<project id>/<document id>.<pdf|jpg|png> and job-documents/crew/<crew member id>/<document id>.<pdf|jpg|png>: each job document byte for byte from the file store (job_document.sha256), in one part with the photos; studio-imports/<project id>/<import id>.json: each saved Roof Layer Studio file byte for byte (studio_import.sha256), counted with the job documents",
      clocks: "deadline_clock.starts_at and due_at in UTC; start_local_day, due_local_day and agreement.refund_due_by are days in agreement.time_zone (CLK-1)",
      area: "square feet (measurement.value for roof_area and plan_area; section_draft_value.value for areas)",
      length: "inches (measurement.value for eave, rake, hip, ridge and valley; roof_section.eave_overhang_in)",
      counts: "whole numbers (measurement.value for roof_vent and pipe_boot)",
      pitch: "rise per 12 (roof_section.pitch, pitch_low, pitch_high)",
      ids: "UUIDs and Better Auth user ids, kept as stored",
      photos: "originals, byte for byte; photos/<project id>/<stage>/<photo id>, and csv/photo.csv holds each one's record",
    },
    relationships,
    note: "A SHA-256 hash proves the bytes, not a signature.",
  };
  const day = createdAt.toISOString().slice(0, 10);
  const slug = company.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "company";
  return {
    exportId,
    fileName: `rooftec-export-${slug}-${day}${slices.length > 1 ? `-part-${part}-of-${slices.length}` : ""}.zip`,
    createdAt,
    companyName: company.name,
    part,
    parts: slices.length,
    files,
    fileEntries,
    photos,
    returned,
    jobDocuments,
    manifest,
  };
}

/**
 * Streams the planned export as a zip into `out`, honouring back-pressure. Each photo original is hashed again
 * as it is written; one that is missing on the server, or whose bytes changed, is named in the manifest. The
 * manifest, SHA256SUMS and README come last, so they hold the hashes of the bytes actually written.
 */
export async function streamExport(
  plan: ExportPlan,
  store: { size(key: string): Promise<number | null>; read(key: string): Readable },
  out: Writable,
  /** Reads one returned file's bytes (T13), as the zip streams: one file in memory at a time. */
  readReturned?: (id: string) => Promise<Uint8Array | null>,
): Promise<void> {
  let failure: Error | null = null;
  const closed = () => out.destroyed || out.writableEnded;
  const zip = new Zip((err, data, final) => {
    if (err) {
      failure = err;
      return;
    }
    if (closed()) return; // the client went away; nothing more to send
    out.write(data);
    if (final) out.end();
  });
  // Waits for the client to read more, or stops if it went away: a closed download emits close, never drain.
  const drain = () =>
    new Promise<void>((resolve, reject) => {
      if (failure) return reject(failure);
      if (closed()) return reject(new Error("the download was closed before it finished"));
      if (!out.writableNeedDrain) return resolve();
      const settle = (error?: Error) => {
        out.off("drain", onDrain);
        out.off("close", onClose);
        out.off("error", onError);
        if (error) reject(error);
        else resolve();
      };
      const onDrain = () => settle();
      const onClose = () => settle(new Error("the download was closed before it finished"));
      const onError = (e: Error) => settle(e);
      out.on("drain", onDrain);
      out.on("close", onClose);
      out.on("error", onError);
    });
  const addSmall = async (path: string, bytes: Uint8Array) => {
    const f = new ZipDeflate(path, { level: 6 });
    f.mtime = plan.createdAt;
    zip.add(f);
    f.push(bytes, true);
    await drain();
  };

  for (const f of plan.files) await addSmall(f.path, f.bytes);

  // Returned files, each read, hashed and written in turn; one missing or changed is named in the manifest.
  const returnedEntries: FileEntry[] = [];
  const returnedMissing: string[] = [];
  for (const r of plan.returned ?? []) {
    const bytes = readReturned ? await readReturned(r.id) : null;
    if (bytes === null || sha256(bytes) !== r.sha256) {
      returnedMissing.push(r.id);
      continue;
    }
    await addSmall(r.path, bytes);
    returnedEntries.push({ path: r.path, ...(r.agreementId !== undefined ? { agreementId: r.agreementId } : {}), ...(r.versionId !== undefined ? { versionId: r.versionId } : {}), bytes: bytes.length, sha256: r.sha256 });
  }

  const photoEntries: FileEntry[] = [];
  const missingKept: string[] = []; // not yet durable: the phone that took it still has it
  const missingBackedUp: string[] = []; // durable: the phone may have let go; the backups hold it
  const changed: string[] = [];
  for (const p of plan.photos) {
    if ((await store.size(p.blobKey)) !== p.size) {
      (p.durable ? missingBackedUp : missingKept).push(p.id);
      continue;
    }
    const f = new ZipPassThrough(p.path);
    f.mtime = plan.createdAt;
    zip.add(f);
    const hash = createHash("sha256");
    for await (const chunk of store.read(p.blobKey)) {
      hash.update(chunk as Buffer);
      f.push(chunk as Buffer);
      await drain();
    }
    f.push(new Uint8Array(0), true);
    const actual = hash.digest("hex");
    if (actual !== p.sha256) changed.push(p.id);
    photoEntries.push({ path: p.path, photoId: p.id, bytes: p.size, sha256: actual });
  }

  // Job documents (A10), streamed from the store like photos; one missing or not whole is named in the manifest.
  const jobDocEntries: FileEntry[] = [];
  const jobDocMissing: string[] = [];
  const jobDocChanged: string[] = [];
  for (const d of plan.jobDocuments ?? []) {
    if ((await store.size(d.blobKey)) !== d.size) {
      jobDocMissing.push(d.id);
      continue;
    }
    const f = new ZipPassThrough(d.path);
    f.mtime = plan.createdAt;
    zip.add(f);
    const hash = createHash("sha256");
    for await (const chunk of store.read(d.blobKey)) {
      hash.update(chunk as Buffer);
      f.push(chunk as Buffer);
      await drain();
    }
    f.push(new Uint8Array(0), true);
    const actual = hash.digest("hex");
    if (actual !== d.sha256) jobDocChanged.push(d.id);
    jobDocEntries.push({ path: d.path, jobDocumentId: d.id, bytes: d.size, sha256: actual });
  }

  const files = [...plan.fileEntries, ...returnedEntries, ...jobDocEntries, ...photoEntries];
  const leftOut = [
    ...(missingKept.length
      ? [{ what: `${missingKept.length} photo original(s): ${missingKept.join(", ")}`, why: "missing on the server, or not whole; not yet backed up, so the phone that took each one still keeps it" }]
      : []),
    ...(missingBackedUp.length
      ? [{ what: `${missingBackedUp.length} photo original(s): ${missingBackedUp.join(", ")}`, why: "missing on the server, or not whole; each is in the offsite backups: restore it from there (ops/backup/README.md)" }]
      : []),
    ...(returnedMissing.length ? [{ what: `${returnedMissing.length} returned file(s): ${returnedMissing.join(", ")}`, why: "not readable as stored when this export was written" }] : []),
    ...(jobDocMissing.length
      ? [{ what: `${jobDocMissing.length} job document(s): ${jobDocMissing.join(", ")}`, why: "missing on the server, or not whole; each is in the offsite backups: restore it from there (ops/backup/README.md)" }]
      : []),
    ...(plan.parts > 1
      ? [{ what: `the photos, returned files and job documents of the other part(s)`, why: `this is part ${plan.part} of ${plan.parts}: a zip stops at 4 GB; each part holds every record` }]
      : []),
    { what: "passwords, sessions and sign-in tokens", why: "Authentication secrets never leave the server" },
    { what: "signed-link token hashes (signed_link.token_sha256)", why: "A customer link's token never leaves the server, nor does its hash; csv/signed_link.csv holds every other column" },
    { what: "the City permit and parcel stores (city_permit, city_parcel)", why: "Shared public reference data, the same for every company, never a company's record; a refresh rebuilds it and every backup holds it (docs/spec/backup-restore.md). Owner names and mailing addresses stay out of a company export" },
    { what: "other companies' records", why: "Exports are company-scoped (invariant 1)" },
  ];
  const manifest = {
    ...plan.manifest,
    files,
    photos: { included: photoEntries.length, bytes: photoEntries.reduce((n, e) => n + e.bytes, 0), changedSinceUpload: changed },
    jobDocuments: { included: jobDocEntries.length, bytes: jobDocEntries.reduce((n, e) => n + e.bytes, 0), changedSinceUpload: jobDocChanged },
    leftOut,
  };
  await addSmall("manifest.json", strToU8(JSON.stringify(manifest, null, 2) + "\n"));
  await addSmall("SHA256SUMS", strToU8(files.map((f) => `${f.sha256}  ${f.path}`).join("\n") + "\n"));
  await addSmall(
    "README.txt",
    strToU8(
      [
        `${plan.companyName}: Rooftec records export ${plan.exportId}, made ${plan.createdAt.toISOString()} (UTC)${plan.parts > 1 ? `, part ${plan.part} of ${plan.parts}` : ""}.`,
        "",
        "Open it without Rooftec:",
        "  - records-summary.pdf opens in any PDF reader.",
        "  - csv/*.csv open in any spreadsheet. One file per kind of record; ids link the files (see manifest.json, relationships).",
        "  - photos/ holds the photo originals by Project and stage; csv/photo.csv has each photo's record.",
        "  - quotes/ holds each approved customer quote PDF by Project and version; csv/estimate_version.csv has each version's record.",
        "  - agreements/ holds each agreement's contract, notice and execution record, and the returned signed files, by Project; csv/agreement.csv has each agreement's record.",
        "  - closeout/ holds each completion certificate and warranty, by Project; csv/closeout_document.csv has each one's record.",
        "  - change-orders/ holds each returned signed change order, by Project; the change order's own document is in quotes/ as <version id>-change-order.pdf; csv/change_order.csv has each change's record.",
        "  - signed-copies/ holds each signed copy of a sent quote version, by Project; csv/quote_signed_copy.csv has each copy's record.",
        "  - job-documents/ holds each receipt, delivery or return photo, form, permit file and crew document, by Project or crew member; csv/job_document.csv has each one's record.",
        "  - studio-imports/ holds each saved Roof Layer Studio file as it was loaded, by Project; csv/studio_import.csv has each one's record.",
        "  - payments/ holds each invoice, receipt and credit memo, by Project; csv/payment_document.csv has each one's record, and csv/payment_event.csv the ledger.",
        "Check it:",
        "  - On Linux or macOS, in this folder: sha256sum -c SHA256SUMS  (or: shasum -a 256 -c SHA256SUMS)",
        "  - manifest.json lists every file's size, row count and SHA-256 hash, and what was left out and why.",
        ...(jobDocChanged.length ? [`  - ${jobDocChanged.length} job document(s) differ from the hash recorded at upload: see manifest.json, jobDocuments.changedSinceUpload.`] : []),
        ...(changed.length ? [`  - ${changed.length} photo(s) differ from the hash recorded at upload: see manifest.json, photos.changedSinceUpload.`] : []),
        "A hash proves the bytes, not a signature.",
        "",
      ].join("\n"),
    ),
  );
  zip.end();
  if (failure) throw failure;
}
