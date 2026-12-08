import { canonicalJson } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import rules from "../app/words/rules.json";
import { DEFAULT_LANGUAGE, type Language, LANGUAGES } from "../app/lib/people";
import { checkWordChange, makeWords, type WordChanges, type WordFiles, type Words } from "../app/lib/words";
import en from "../public/words/en.json";
import es from "../public/words/es.json";
import { obj } from "./agreements";
import { type Action, HttpError } from "./authorize";
import type { Handler } from "./http";
import { idempotency } from "./quotes";
import { sha256Hex } from "./quote-pdf";

/**
 * Words and each person's language (A39a; plan 1.4h, rows W57, W58, W60; data-model.md "Language and words").
 *
 * - The word files (public/words/en.json and es.json) are read here as part of the build, so the server and the browser
 *   hold the same words. `words()` is the lookup over them; the pure rules are app/lib/words.ts.
 * - The company's changed words are word_change rows (migration 039), append-only. `readChanges` answers the latest text for
 *   each key and language; `changeWord` appends a row after checking it (a word of the files, not paperwork, not empty, every
 *   value marker kept, not a bare number); `restoreWord` appends a row that brings an earlier text back; nothing is updated
 *   or deleted, so every earlier text is kept.
 * - Reading is every member's (company.read): every member reading that language sees a changed word. Changing is
 *   Owner/Admin's (company.configure; the database refuses anyone else as well).
 * - Each member sets their own language through set_my_language() (migration 039): their own membership and nothing else.
 */

export const WORD_FILES: WordFiles = { en, es };

const base = makeWords(WORD_FILES, rules);

/** The lookup over the word files and the given changed words. */
export function words(changes: WordChanges = {}): Words {
  return Object.keys(changes).length ? makeWords(WORD_FILES, rules, changes) : base;
}

export interface WordRow {
  id: string;
  key: string;
  language: Language;
  text: string;
  note: string | null;
  restoresId: string | null;
  createdBy: string;
  createdAt: string;
}

const COLS = "id, key, language, text, note, restores_id, created_by, created_at";
interface DbRow { id: string; key: string; language: Language; text: string; note: string | null; restores_id: string | null; created_by: string; created_at: Date }
const view = (r: DbRow): WordRow => ({ id: r.id, key: r.key, language: r.language, text: r.text, note: r.note, restoresId: r.restores_id, createdBy: r.created_by, createdAt: r.created_at.toISOString() });

/** The latest changed text for each key and language in this company. */
export async function readChanges(c: pg.PoolClient): Promise<WordChanges> {
  const { rows } = await c.query<{ key: string; language: Language; text: string }>(
    "select distinct on (language, key) key, language, text from word_change order by language, key, created_at desc, id desc",
  );
  const out: Record<Language, Record<string, string>> = { en: {}, es: {} };
  for (const r of rows) out[r.language][r.key] = r.text;
  return out;
}

/** Every row for one word, newest first. */
export async function wordHistory(c: pg.PoolClient, key: string, language: Language): Promise<WordRow[]> {
  const { rows } = await c.query<DbRow>(`select ${COLS} from word_change where key = $1 and language = $2 order by created_at desc, id desc`, [key, language]);
  return rows.map(view);
}

const KEY_REUSED = "That idempotency key was already used for a different request.";
const FIELDS = new Set(["idempotencyKey", "key", "language", "text", "note"]);
const RESTORE_FIELDS = new Set(["idempotencyKey", "key", "language", "restoresId", "note"]);

function onlyFields(b: Record<string, unknown>, allowed: Set<string>): void {
  for (const k of Object.keys(b)) if (!allowed.has(k)) throw new HttpError(400, "invalid", `Unexpected field: ${k}.`);
}

function noteFrom(b: Record<string, unknown>): string | null {
  const v = b.note;
  if (v === undefined || v === null) return null;
  if (typeof v !== "string" || v.trim().length > 500) throw new HttpError(400, "invalid", "A note is text of 500 characters or fewer.", { field: "note" });
  return v.trim() || null;
}

/** Appends one word_change row, or answers the row this idempotency key already made. */
async function append(c: pg.PoolClient, f: { key: string; language: Language; text: string; note: string | null; restoresId: string | null; idempotencyKey: string }) {
  const sha = sha256Hex(canonicalJson({ key: f.key, language: f.language, text: f.text, note: f.note, restoresId: f.restoresId }));
  const prior = await c.query<{ id: string; request_sha256: string }>("select id, request_sha256 from word_change where idempotency_key = $1", [f.idempotencyKey]);
  if (prior.rows[0]) {
    if (prior.rows[0].request_sha256 !== sha) throw new HttpError(409, "key_reused", KEY_REUSED);
    const row = await c.query<DbRow>(`select ${COLS} from word_change where id = $1`, [prior.rows[0].id]);
    return { status: 200, row: view(row.rows[0]!), replayed: true };
  }
  // A parallel request with the same key can pass the read above; its insert then meets the unique key, and the row that won is answered.
  await c.query("savepoint word_insert");
  let rows: DbRow[];
  try {
    rows = (await c.query<DbRow>(
      `insert into word_change (company_id, key, language, text, note, restores_id, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7) returning ${COLS}`,
      [f.key, f.language, f.text, f.note, f.restoresId, f.idempotencyKey, sha],
    )).rows;
  } catch (e) {
    if ((e as { code?: string }).code !== "23505") throw e;
    await c.query("rollback to savepoint word_insert");
    const won = await c.query<DbRow & { request_sha256: string }>(`select ${COLS}, request_sha256 from word_change where idempotency_key = $1`, [f.idempotencyKey]);
    if (!won.rows[0]) throw e;
    if (won.rows[0].request_sha256 !== sha) throw new HttpError(409, "key_reused", KEY_REUSED);
    return { status: 200, row: view(won.rows[0]), replayed: true };
  }
  return { status: 201, row: view(rows[0]!), replayed: false };
}

function refuse(check: ReturnType<typeof checkWordChange>): asserts check is Extract<ReturnType<typeof checkWordChange>, { ok: true }> {
  if (!check.ok) throw new HttpError(check.code === "unknown_key" ? 404 : check.code === "paperwork" ? 403 : 400, check.code, check.message);
}

type Route = (action: Action, handler: Handler) => express.RequestHandler;

export function registerWordRoutes(api: express.Router, route: Route): void {
  // Every member: the company's changed words, and the person's own language. The word files are static (/words/en.json,
  // /words/es.json); this is the one part that is the company's, so the service worker keeps it for offline use.
  api.get("/words", route("company.read", async (_req, a, c) => {
    const me = await c.query<{ language: Language }>("select language from membership where id = $1", [a.membershipId]);
    return { body: { language: me.rows[0]?.language ?? DEFAULT_LANGUAGE, changes: await readChanges(c) } };
  }));

  // Each member sets their own language (W57): their own membership, no other.
  api.put("/me/language", route("company.read", async (req, _a, c) => {
    const b = obj(req.body);
    onlyFields(b, new Set(["language"]));
    const language = b.language;
    if (typeof language !== "string" || !(LANGUAGES as readonly string[]).includes(language)) throw new HttpError(400, "invalid", "A language is en or es.", { field: "language" });
    await c.query("select set_my_language($1)", [language]);
    return { body: { language } };
  }));

  // Owner/Admin: change a word. A new row; the earlier texts stay.
  api.post("/words", route("company.configure", async (req, _a, c) => {
    const b = obj(req.body);
    onlyFields(b, FIELDS);
    const check = checkWordChange(WORD_FILES, b.key, b.language, b.text);
    refuse(check);
    const out = await append(c, { key: b.key as string, language: b.language as Language, text: check.text, note: noteFrom(b), restoresId: null, idempotencyKey: idempotency(b) });
    return { status: out.status, body: { word: out.row, ...(out.replayed ? { replayed: true } : {}) } };
  }));

  // Owner/Admin: one word's history, newest first, with the file's own word for reference.
  api.get("/words/history", route("company.configure", async (req, _a, c) => {
    const key = req.query.key, language = req.query.language;
    if (typeof key !== "string" || typeof language !== "string" || !(LANGUAGES as readonly string[]).includes(language)) throw new HttpError(400, "invalid", "Send key and language.");
    const file = WORD_FILES[language as Language][key];
    if (file === undefined) throw new HttpError(404, "unknown_key", "That is not a word the app uses.");
    return { body: { key, language, file, history: await wordHistory(c, key, language as Language) } };
  }));

  // Owner/Admin: put an earlier text back, as a new row (nothing is edited). `restoresId` names an earlier row of the same
  // word; without it the file's own word is put back.
  api.post("/words/restore", route("company.configure", async (req, _a, c) => {
    const b = obj(req.body);
    onlyFields(b, RESTORE_FIELDS);
    const idempotencyKey = idempotency(b);
    const language = b.language;
    if (typeof b.key !== "string" || (language !== "en" && language !== "es")) throw new HttpError(400, "invalid", "Send key and language.");
    let text: string;
    let restoresId: string | null = null;
    if (b.restoresId === undefined || b.restoresId === null) {
      const file = WORD_FILES[language][b.key];
      if (file === undefined) throw new HttpError(404, "unknown_key", "That is not a word the app uses.");
      text = file;
    } else {
      if (typeof b.restoresId !== "string") throw new HttpError(400, "invalid", "restoresId must be an id.", { field: "restoresId" });
      const earlier = await c.query<{ id: string; text: string }>("select id, text from word_change where id::text = $1 and key = $2 and language = $3", [b.restoresId.toLowerCase(), b.key, language]);
      if (!earlier.rows[0]) throw new HttpError(404, "not_found", "Not found.");
      text = earlier.rows[0].text;
      restoresId = earlier.rows[0].id;
    }
    const check = checkWordChange(WORD_FILES, b.key, language, text);
    refuse(check);
    const out = await append(c, { key: b.key, language, text: check.text, note: noteFrom(b), restoresId, idempotencyKey });
    return { status: out.status, body: { word: out.row, ...(out.replayed ? { replayed: true } : {}) } };
  }));
}
