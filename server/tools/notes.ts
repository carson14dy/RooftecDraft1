import type express from "express";
import type pg from "pg";

import { ISO_US } from "../clocks";
import { type Actor, can, HttpError } from "../authorize";
import { idParam, revision } from "../http";
import { body, checkProject, hashOf, jobNumbers, keyOf, optionalId, plain, replayOf, type Route, staleOrNotMine } from "./common";

/**
 * The Tools page's Notes (A21): a member's own plain-text notes, each optionally linked to a job. A job is also written in the text
 * as a job-number token (the letter P, a dash, digits, after a hash), which the page resolves when it draws the note; nothing here parses or stores HTML. Only the author reads or writes a note.
 */

interface NoteRow {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  project_id: string | null;
  created_at: string;
  updated_at: string;
  revision: number;
}

const COLS = `id, title, body, pinned, project_id, ${ISO_US("created_at")} as created_at, ${ISO_US("updated_at")} as updated_at, revision`;

async function view(c: pg.PoolClient, rows: NoteRow[]) {
  const jobs = await jobNumbers(c, rows.map((r) => r.project_id));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    body: r.body,
    pinned: r.pinned,
    projectId: r.project_id,
    jobNumber: r.project_id ? (jobs.get(r.project_id) ?? null) : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    revision: r.revision,
  }));
}

async function one(c: pg.PoolClient, id: string, membershipId: string) {
  const { rows } = await c.query<NoteRow>(`select ${COLS} from tool_note where id = $1 and membership_id = $2`, [id, membershipId]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return (await view(c, rows))[0]!;
}

/** The search group "notes" (A21): the caller's own notes whose title or body holds the text, pinned first, then newest. Roles without tools.notes get none. */
export async function searchNotes({ c, actor, q, limit = 8 }: { c: pg.PoolClient; actor: Actor; q: { text: string }; limit?: number }) {
  if (!can(actor, "tools.notes")) return [];
  const pattern = `%${q.text.replace(/[\\%_]/g, "\\$&")}%`;
  const { rows } = await c.query<{ id: string; title: string; body: string; project_id: string | null }>(
    `select id, title, body, project_id from tool_note
      where company_id = app_company_id() and membership_id = $1 and (title ilike $2 or body ilike $2)
      order by pinned desc, updated_at desc, id limit $3`,
    [actor.membershipId, pattern, limit],
  );
  const jobs = await jobNumbers(c, rows.map((r) => r.project_id));
  return rows.map((r) => ({
    id: r.id,
    title: r.title.trim() || "Untitled note",
    subtitle: (r.project_id ? jobs.get(r.project_id) : undefined) ?? r.body.replace(/\s+/g, " ").trim().slice(0, 80),
    href: `/tools/notes?note=${r.id}`,
  }));
}

export function registerNoteRoutes(api: express.Router, route: Route): void {
  api.get("/tools/notes", route("tools.notes", async (_req, a, c) => {
    const { rows } = await c.query<NoteRow>(`select ${COLS} from tool_note where membership_id = $1 order by pinned desc, updated_at desc, id limit 500`, [a.membershipId]);
    return { body: { notes: await view(c, rows) } };
  }));

  api.post("/tools/notes", route("tools.notes", async (req, a, c) => {
    const b = body(req);
    const key = keyOf(b);
    const title = plain(b, "title", 200, { required: true })!;
    const text = plain(b, "body", 20000, { trim: false }) ?? "";
    const pinned = b.pinned === undefined ? false : b.pinned;
    if (typeof pinned !== "boolean") throw new HttpError(400, "invalid", "pinned is true or false.");
    const projectId = optionalId(b, "projectId") ?? null;
    const requestSha256 = hashOf({ title, body: text, pinned, projectId });
    const prior = await replayOf(c, "tool_note", a.membershipId, key, requestSha256);
    if (prior) return { status: 200, body: { replayed: true, note: await one(c, prior, a.membershipId) } };
    await checkProject(c, a, projectId);
    const { rows } = await c.query<{ id: string }>(
      `insert into tool_note (company_id, membership_id, project_id, title, body, pinned, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7) returning id`,
      [a.membershipId, projectId, title, text, pinned, key, requestSha256],
    );
    return { status: 201, body: { replayed: false, note: await one(c, rows[0]!.id, a.membershipId) } };
  }));

  api.patch("/tools/notes/:id", route("tools.notes", async (req, a, c) => {
    const id = idParam(req);
    const b = body(req);
    const rev = revision(b);
    const sets: string[] = [];
    const params: unknown[] = [id, a.membershipId, rev];
    const set = (col: string, v: unknown) => {
      params.push(v);
      sets.push(`${col} = $${params.length}`);
    };
    const title = plain(b, "title", 200, { required: b.title !== undefined });
    if (title !== undefined) set("title", title);
    const text = plain(b, "body", 20000, { trim: false });
    if (text !== undefined) set("body", text);
    if (b.pinned !== undefined) {
      if (typeof b.pinned !== "boolean") throw new HttpError(400, "invalid", "pinned is true or false.");
      set("pinned", b.pinned);
    }
    const projectId = optionalId(b, "projectId");
    if (projectId !== undefined) {
      await checkProject(c, a, projectId);
      set("project_id", projectId);
    }
    if (sets.length === 0) throw new HttpError(400, "invalid", "Send at least one of title, body, pinned and projectId.");
    const { rowCount } = await c.query(`update tool_note set ${sets.join(", ")} where id = $1 and membership_id = $2 and revision = $3`, params);
    if (!rowCount) await staleOrNotMine(c, "tool_note", id, a.membershipId);
    return { body: { note: await one(c, id, a.membershipId) } };
  }));

  api.delete("/tools/notes/:id", route("tools.notes", async (req, a, c) => {
    const { rowCount } = await c.query("delete from tool_note where id = $1 and membership_id = $2", [idParam(req), a.membershipId]);
    if (!rowCount) throw new HttpError(404, "not_found", "Not found.");
    return { body: { ok: true } };
  }));
}
