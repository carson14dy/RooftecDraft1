import { type IsoDay, isIsoDay, taskGroup } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { ISO_US } from "../clocks";
import { HttpError } from "../authorize";
import { idParam, revision } from "../http";
import { body, checkProject, companyToday, hashOf, jobNumbers, keyOf, optionalId, plain, replayOf, type Route, staleOrNotMine } from "./common";

/**
 * The Tools page's Tasks and saved lists (A21): a member's own. A task has a title, an optional due day (null when none), a done
 * state, an optional job and the list it sits in. The default list "Tasks" is made on the member's first task or first list (never by a
 * read), cannot be renamed or deleted, and takes the tasks of a list that is deleted. The groups come from packages/domain's taskGroup,
 * given today's day in the company's time zone.
 */

const DEFAULT_LIST = "Tasks";

interface TaskRow {
  id: string;
  title: string;
  due: string | null;
  done_at: string | null;
  list_id: string;
  project_id: string | null;
  created_at: string;
  revision: number;
}

const COLS = `id, title, to_char(due, 'YYYY-MM-DD') as due, ${ISO_US("done_at")} as done_at, list_id, project_id, ${ISO_US("created_at")} as created_at, revision`;

async function view(c: pg.PoolClient, rows: TaskRow[], today: IsoDay) {
  const jobs = await jobNumbers(c, rows.map((r) => r.project_id));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    due: r.due,
    done: r.done_at !== null,
    doneAt: r.done_at,
    group: taskGroup({ due: r.due, done: r.done_at !== null }, today),
    listId: r.list_id,
    projectId: r.project_id,
    jobNumber: r.project_id ? (jobs.get(r.project_id) ?? null) : null,
    createdAt: r.created_at,
    revision: r.revision,
  }));
}

async function one(c: pg.PoolClient, id: string, membershipId: string) {
  const { rows } = await c.query<TaskRow>(`select ${COLS} from tool_task where id = $1 and membership_id = $2`, [id, membershipId]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return (await view(c, rows, (await companyToday(c)) as IsoDay))[0]!;
}

/** The member's default list, made now if this is their first use. */
async function ensureDefault(c: pg.PoolClient, membershipId: string): Promise<string> {
  await c.query(
    `insert into tool_list (company_id, membership_id, name, is_default) values (app_company_id(), $1, $2, true)
     on conflict (company_id, membership_id) where is_default do nothing`,
    [membershipId, DEFAULT_LIST],
  );
  const { rows } = await c.query<{ id: string }>("select id from tool_list where membership_id = $1 and is_default", [membershipId]);
  return rows[0]!.id;
}

async function ownList(c: pg.PoolClient, id: string, membershipId: string): Promise<{ id: string; is_default: boolean; revision: number }> {
  const { rows } = await c.query<{ id: string; is_default: boolean; revision: number }>("select id, is_default, revision from tool_list where id = $1 and membership_id = $2", [id, membershipId]);
  if (!rows[0]) throw new HttpError(404, "not_found", "That list was not found.");
  return rows[0];
}

/** A due day: absent is undefined, null clears it, else a real calendar day. */
function dueOf(b: Record<string, unknown>): string | null | undefined {
  const v = b.due;
  if (v === undefined || v === null) return v;
  if (!isIsoDay(v)) throw new HttpError(400, "invalid", "due is a day, YYYY-MM-DD, or null for none.");
  return v;
}

async function listView(c: pg.PoolClient, membershipId: string) {
  const { rows } = await c.query<{ id: string; name: string; is_default: boolean; open: string; done: string; revision: number }>(
    `select l.id, l.name, l.is_default, l.revision,
            count(t.id) filter (where t.done_at is null) as open, count(t.id) filter (where t.done_at is not null) as done
       from tool_list l left join tool_task t on t.company_id = l.company_id and t.membership_id = l.membership_id and t.list_id = l.id
      where l.membership_id = $1 group by l.id order by l.is_default desc, lower(l.name), l.id`,
    [membershipId],
  );
  return rows.map((r) => ({ id: r.id, name: r.name, isDefault: r.is_default, open: Number(r.open), done: Number(r.done), revision: r.revision }));
}

export function registerTaskRoutes(api: express.Router, route: Route): void {
  // ---------- tasks ----------
  api.get("/tools/tasks", route("tools.tasks", async (_req, a, c) => {
    const today = (await companyToday(c)) as IsoDay;
    const { rows } = await c.query<TaskRow>(`select ${COLS} from tool_task where membership_id = $1 order by due nulls last, created_at, id limit 1000`, [a.membershipId]);
    const def = await c.query<{ id: string }>("select id from tool_list where membership_id = $1 and is_default", [a.membershipId]);
    return { body: { today, defaultListId: def.rows[0]?.id ?? null, tasks: await view(c, rows, today) } };
  }));

  api.post("/tools/tasks", route("tools.tasks", async (req, a, c) => {
    const b = body(req);
    const key = keyOf(b);
    const title = plain(b, "title", 300, { required: true })!;
    const due = dueOf(b) ?? null;
    const listId = optionalId(b, "listId") ?? null;
    const projectId = optionalId(b, "projectId") ?? null;
    const requestSha256 = hashOf({ title, due, listId, projectId });
    const prior = await replayOf(c, "tool_task", a.membershipId, key, requestSha256);
    if (prior) return { status: 200, body: { replayed: true, task: await one(c, prior, a.membershipId) } };
    await checkProject(c, a, projectId);
    const def = await ensureDefault(c, a.membershipId);
    const list = listId ? (await ownList(c, listId, a.membershipId)).id : def;
    const { rows } = await c.query<{ id: string }>(
      `insert into tool_task (company_id, membership_id, list_id, project_id, title, due, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7) returning id`,
      [a.membershipId, list, projectId, title, due, key, requestSha256],
    );
    return { status: 201, body: { replayed: false, task: await one(c, rows[0]!.id, a.membershipId) } };
  }));

  api.patch("/tools/tasks/:id", route("tools.tasks", async (req, a, c) => {
    const id = idParam(req);
    const b = body(req);
    const rev = revision(b);
    const sets: string[] = [];
    const params: unknown[] = [id, a.membershipId, rev];
    const set = (col: string, v: unknown) => {
      params.push(v);
      sets.push(`${col} = $${params.length}`);
    };
    const title = plain(b, "title", 300, { required: b.title !== undefined });
    if (title !== undefined) set("title", title);
    const due = dueOf(b);
    if (due !== undefined) set("due", due);
    const listId = optionalId(b, "listId");
    if (listId === null) throw new HttpError(400, "invalid", "listId names a list of yours; a task always sits in one.");
    if (listId !== undefined) set("list_id", (await ownList(c, listId, a.membershipId)).id);
    const projectId = optionalId(b, "projectId");
    if (projectId !== undefined) {
      await checkProject(c, a, projectId);
      set("project_id", projectId);
    }
    if (sets.length === 0) throw new HttpError(400, "invalid", "Send at least one of title, due, listId and projectId.");
    const { rowCount } = await c.query(`update tool_task set ${sets.join(", ")} where id = $1 and membership_id = $2 and revision = $3`, params);
    if (!rowCount) await staleOrNotMine(c, "tool_task", id, a.membershipId);
    return { body: { task: await one(c, id, a.membershipId) } };
  }));

  const mark = (done: boolean) =>
    route("tools.tasks", async (req, a, c) => {
      const id = idParam(req);
      const rev = revision(body(req));
      // Only a task in the other state is updated: done on a done task (or reopen on an open one) leaves the row as it is, with no done_at rewrite and no revision bump.
      const { rowCount } = await c.query(
        `update tool_task set done_at = ${done ? "now()" : "null"} where id = $1 and membership_id = $2 and revision = $3 and (done_at is not null) = ${done ? "false" : "true"}`,
        [id, a.membershipId, rev],
      );
      if (!rowCount) {
        const already = await c.query("select 1 from tool_task where id = $1 and membership_id = $2 and revision = $3", [id, a.membershipId, rev]);
        if (!already.rowCount) await staleOrNotMine(c, "tool_task", id, a.membershipId);
      }
      return { body: { task: await one(c, id, a.membershipId) } };
    });
  api.post("/tools/tasks/:id/done", mark(true));
  api.post("/tools/tasks/:id/reopen", mark(false));

  api.delete("/tools/tasks/:id", route("tools.tasks", async (req, a, c) => {
    const { rowCount } = await c.query("delete from tool_task where id = $1 and membership_id = $2", [idParam(req), a.membershipId]);
    if (!rowCount) throw new HttpError(404, "not_found", "Not found.");
    return { body: { ok: true } };
  }));

  // ---------- saved lists ----------
  api.get("/tools/lists", route("tools.tasks", async (_req, a, c) => ({ body: { lists: await listView(c, a.membershipId) } })));

  api.post("/tools/lists", route("tools.tasks", async (req, a, c) => {
    const b = body(req);
    const key = keyOf(b);
    const name = plain(b, "name", 60, { required: true })!;
    const requestSha256 = hashOf({ name });
    const prior = await replayOf(c, "tool_list", a.membershipId, key, requestSha256);
    const reply = async (id: string, replayed: boolean) => ({ status: replayed ? 200 : 201, body: { replayed, list: (await listView(c, a.membershipId)).find((l) => l.id === id) } });
    if (prior) return reply(prior, true);
    await ensureDefault(c, a.membershipId); // so a list named like the default is refused as a duplicate
    const { rows } = await c.query<{ id: string }>(
      "insert into tool_list (company_id, membership_id, name, idempotency_key, request_sha256) values (app_company_id(), $1, $2, $3, $4) returning id",
      [a.membershipId, name, key, requestSha256],
    );
    return reply(rows[0]!.id, false);
  }));

  api.patch("/tools/lists/:id", route("tools.tasks", async (req, a, c) => {
    const id = idParam(req);
    const b = body(req);
    const rev = revision(b);
    const name = plain(b, "name", 60, { required: true })!;
    if ((await ownList(c, id, a.membershipId)).is_default) throw new HttpError(409, "default_list", "The Tasks list keeps its name.");
    const { rowCount } = await c.query("update tool_list set name = $4 where id = $1 and membership_id = $2 and revision = $3", [id, a.membershipId, rev, name]);
    if (!rowCount) await staleOrNotMine(c, "tool_list", id, a.membershipId);
    return { body: { list: (await listView(c, a.membershipId)).find((l) => l.id === id) } };
  }));

  // Deleting a list never loses a task: its tasks move to the default list first.
  api.delete("/tools/lists/:id", route("tools.tasks", async (req, a, c) => {
    const id = idParam(req);
    if ((await ownList(c, id, a.membershipId)).is_default) throw new HttpError(409, "default_list", "The Tasks list cannot be deleted.");
    const def = await ensureDefault(c, a.membershipId);
    const moved = await c.query("update tool_task set list_id = $3 where list_id = $1 and membership_id = $2", [id, a.membershipId, def]);
    await c.query("delete from tool_list where id = $1 and membership_id = $2", [id, a.membershipId]);
    return { body: { ok: true, moved: moved.rowCount ?? 0 } };
  }));
}
