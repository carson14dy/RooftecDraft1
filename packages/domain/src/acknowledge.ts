// Warnings that never stop the action (legal1; docs/spec/acknowledge.md). Not the quote warnings of warnings.ts, which are advisory only. Carson, 2026-12-16: "For legal things I want an acknowledge button
// but nevers stops you. Only warns with acknowledge." The shapes a route, the server's helper (server/warnings.ts) and the screen share, and the
// one text a warning's fingerprint is made from. Pure: no I/O, no hashing (the server hashes the text).
import { canonicalJson } from "./canonical";

/** One warning: a short lowercase key for the rule, the English sentence (what the rule is, what is not met or not set), the facts at that moment. */
export interface AckWarning {
  key: string;
  text: string;
  values: Record<string, unknown>;
}

/** What the warning is about. `projectId` is the job it belongs to (the job's History shows the acknowledgement), or null. */
export interface AckSubject {
  table: string;
  id: string;
  projectId: string | null;
}

/** A warning as the screen sees it: pending (`acknowledged` null) or acknowledged by whom and when (ISO time). */
export interface AckWarningView {
  key: string;
  text: string;
  values: Record<string, unknown>;
  fingerprint: string;
  acknowledged: { by: string; at: string } | null;
}

/** The key format the table's check holds too. */
export const WARNING_KEY = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;

/** The text a fingerprint is the sha256 of: the key, the subject's table and id, and the facts. Changed facts make a new text, so a new fingerprint. */
export function fingerprintText(subject: Pick<AckSubject, "table" | "id">, warning: Pick<AckWarning, "key" | "values">): string {
  return canonicalJson({ key: warning.key, subject: { table: subject.table, id: subject.id }, values: warning.values });
}
