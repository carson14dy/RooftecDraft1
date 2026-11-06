-- 003: exports are audited (T9; G18: the audit covers creates, updates, deletes, role changes and exports).
-- An export writes one audit_event row: action 'export', table_name 'export', record_id the export's id,
-- and the manifest's file list in `after`.

alter table audit_event drop constraint audit_event_action_check;
alter table audit_event add constraint audit_event_action_check
  check (action in ('insert', 'update', 'delete', 'role_change', 'export'));
