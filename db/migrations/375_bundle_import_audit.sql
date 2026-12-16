-- 375: a project bundle load is audited (docs/briefs/sample7-export-bundle.md, part 2; G18).
-- `node server/cli.js import-bundle` writes one audit_event row after it loads a bundle: action 'import', table_name 'bundle', record_id the
-- bundle's export id, and the counts in `after`. The rows the bundle carries keep their own audit history as they were.

alter table audit_event drop constraint audit_event_action_check;
alter table audit_event add constraint audit_event_action_check
  check (action in ('insert', 'update', 'delete', 'role_change', 'export', 'import'));
