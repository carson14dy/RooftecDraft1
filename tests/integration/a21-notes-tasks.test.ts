import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, hasDatabase, type Member, newProject, type World } from "./helpers";
import { paymentApiWorld } from "./payment-api-helpers";
import { oneSection } from "./quote-helpers";

// A21 engine: a member's own notes, tasks and saved lists. Only the author reads or writes them; Crew has neither action; a job link must be
// in the company and readable by the member; a repeated create makes one row. Every value is synthetic and no dollar amount is stored.

const DAY_MS = 86_400_000;
const dayFrom = (tz: string, offset: number): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + offset * DAY_MS));

describe.skipIf(!hasDatabase)("A21: notes, tasks and lists", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let sales: Member;
  let projectId: string;
  let otherProjectId: string;
  let tz = "America/Chicago";
  const k = () => `a21-${randomUUID()}`;
  const api = (m: Member | null, method: string, path: string, b?: unknown) => w.request(m, method, `/api/tools/${path}`, b);

  beforeAll(async () => {
    w = await paymentApiWorld("a21");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    sales = w.estimatorA;
    projectId = (await buildRoof(w, w.ownerA, "21 Notes Ave", oneSection("2200", "6.00"))).projectId;
    otherProjectId = (await newProject(w, w.ownerB, "99 Elsewhere Rd")).projectId;
    tz = (await w.pool.query<{ time_zone: string }>("select time_zone from company where id = $1", [w.companyA])).rows[0]!.time_zone;
  }, 120_000);
  afterAll(async () => w?.close());

  describe("notes", () => {
    it("creates, lists, edits with a revision (a stale one refused) and deletes", async () => {
      const created = await api(w.ownerA, "POST", "notes", { idempotencyKey: k(), title: "Install day checklist", body: "Tarp the porch.\nCall Pat about #P-1.", pinned: true, projectId });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const note = created.body.note;
      expect(note).toMatchObject({ title: "Install day checklist", pinned: true, projectId, revision: 1 });
      expect(note.jobNumber).toMatch(/^P-\d+$/);
      expect(note.body).toBe("Tarp the porch.\nCall Pat about #P-1.");

      const listed = await api(w.ownerA, "GET", "notes");
      expect(listed.status).toBe(200);
      expect(listed.body.notes.map((n: { id: string }) => n.id)).toContain(note.id);

      const edited = await api(w.ownerA, "PATCH", `notes/${note.id}`, { revision: 1, body: "Tarp the porch first.", pinned: false });
      expect(edited.status, JSON.stringify(edited.body)).toBe(200);
      expect(edited.body.note).toMatchObject({ body: "Tarp the porch first.", pinned: false, revision: 2 });
      const stale = await api(w.ownerA, "PATCH", `notes/${note.id}`, { revision: 1, title: "Late" });
      expect(stale.status).toBe(409);
      expect(stale.body.error).toBe("stale_revision");
      expect((await api(w.ownerA, "PATCH", `notes/${note.id}`, { revision: 2 })).status).toBe(400);
      const cleared = await api(w.ownerA, "PATCH", `notes/${note.id}`, { revision: 2, projectId: null });
      expect(cleared.body.note).toMatchObject({ projectId: null, jobNumber: null });

      expect((await api(w.ownerA, "DELETE", `notes/${note.id}`)).status).toBe(200);
      expect((await api(w.ownerA, "DELETE", `notes/${note.id}`)).status).toBe(404);
      expect((await api(w.ownerA, "GET", "notes")).body.notes.map((n: { id: string }) => n.id)).not.toContain(note.id);
    });

    it("stores plain text as it is (no HTML is made) and refuses control characters", async () => {
      const r = await api(w.ownerA, "POST", "notes", { idempotencyKey: k(), title: "<b>Bold</b>", body: "<script>x</script>" });
      expect(r.status).toBe(201);
      expect(r.body.note).toMatchObject({ title: "<b>Bold</b>", body: "<script>x</script>" });
      expect((await api(w.ownerA, "POST", "notes", { idempotencyKey: k(), title: "Bad\u0000title" })).status).toBe(400);
      expect((await api(w.ownerA, "POST", "notes", { idempotencyKey: k(), title: "  " })).status).toBe(400);
    });

    it("a repeated create makes one row; the same key for other content is refused", async () => {
      const key = k();
      const first = await api(w.ownerA, "POST", "notes", { idempotencyKey: key, title: "Once", body: "x" });
      const again = await api(w.ownerA, "POST", "notes", { idempotencyKey: key, title: "Once", body: "x" });
      expect([first.status, again.status]).toEqual([201, 200]);
      expect(again.body).toMatchObject({ replayed: true });
      expect(again.body.note.id).toBe(first.body.note.id);
      expect(Number((await w.pool.query("select count(*) as n from tool_note where idempotency_key = $1", [key])).rows[0].n)).toBe(1);
      expect((await api(w.ownerA, "POST", "notes", { idempotencyKey: key, title: "Other" })).status).toBe(409);
      expect((await api(w.ownerA, "POST", "notes", { title: "No key" })).status).toBe(400);
    });

    it("keeps one member's notes from another, who reads, edits and deletes none of them (and may reuse the same key)", async () => {
      const key = k();
      const mine = (await api(w.ownerA, "POST", "notes", { idempotencyKey: key, title: "Owner only", body: "private" })).body.note;
      expect((await api(pm, "GET", "notes")).body.notes.map((n: { id: string }) => n.id)).not.toContain(mine.id);
      expect((await api(pm, "PATCH", `notes/${mine.id}`, { revision: 1, title: "Taken" })).status).toBe(404);
      expect((await api(pm, "DELETE", `notes/${mine.id}`)).status).toBe(404);
      // The same key from another member is that member's own create, never a replay of the first.
      const theirs = await api(pm, "POST", "notes", { idempotencyKey: key, title: "Owner only", body: "private" });
      expect(theirs.status).toBe(201);
      expect(theirs.body.note.id).not.toBe(mine.id);
      expect((await api(w.ownerA, "GET", "notes")).body.notes.find((n: { id: string }) => n.id === mine.id).title).toBe("Owner only");
      // Not even another company's Owner.
      expect((await api(w.ownerB, "PATCH", `notes/${mine.id}`, { revision: 1, title: "Taken" })).status).toBe(404);
    });
  });

  describe("tasks", () => {
    it("creates (making the default Tasks list on first use, never on a read), lists, edits, marks done, reopens and deletes", async () => {
      expect((await api(sales, "GET", "lists")).body.lists).toEqual([]);
      expect((await api(sales, "GET", "tasks")).body).toMatchObject({ tasks: [], defaultListId: null });
      expect((await api(sales, "GET", "lists")).body.lists).toEqual([]); // reads wrote nothing

      const due = dayFrom(tz, 5);
      const created = await api(sales, "POST", "tasks", { idempotencyKey: k(), title: "Order the dumpster", due, projectId });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const task = created.body.task;
      expect(task).toMatchObject({ title: "Order the dumpster", due, done: false, doneAt: null, group: "later", projectId, revision: 1 });
      expect(task.jobNumber).toMatch(/^P-\d+$/);
      const lists = (await api(sales, "GET", "lists")).body.lists;
      expect(lists).toHaveLength(1);
      expect(lists[0]).toMatchObject({ name: "Tasks", isDefault: true, open: 1, done: 0 });
      expect(task.listId).toBe(lists[0].id);

      const list = await api(sales, "GET", "tasks");
      expect(list.body.today).toBe(dayFrom(tz, 0));
      expect(list.body.defaultListId).toBe(lists[0].id);
      expect(list.body.tasks.map((t: { id: string }) => t.id)).toEqual([task.id]);

      const moved = await api(sales, "PATCH", `tasks/${task.id}`, { revision: 1, due: dayFrom(tz, -2), title: "Order the dumpster today" });
      expect(moved.body.task).toMatchObject({ group: "overdue", revision: 2, title: "Order the dumpster today" });
      expect((await api(sales, "PATCH", `tasks/${task.id}`, { revision: 1, title: "Late" })).status).toBe(409);
      const today = await api(sales, "PATCH", `tasks/${task.id}`, { revision: 2, due: dayFrom(tz, 0) });
      expect(today.body.task.group).toBe("today");
      const nodate = await api(sales, "PATCH", `tasks/${task.id}`, { revision: 3, due: null });
      expect(nodate.body.task).toMatchObject({ due: null, group: "no-date" });

      const done = await api(sales, "POST", `tasks/${task.id}/done`, { revision: 4 });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      expect(done.body.task).toMatchObject({ done: true, group: "done", revision: 5 });
      expect(done.body.task.doneAt).toMatch(/^\d{4}-\d\d-\d\dT/);
      expect((await api(sales, "POST", `tasks/${task.id}/done`, { revision: 4 })).status).toBe(409);
      const again = await api(sales, "POST", `tasks/${task.id}/done`, { revision: 5 }); // done on a done task: the row is left as it is
      expect(again.status, JSON.stringify(again.body)).toBe(200);
      expect(again.body.task).toMatchObject({ done: true, revision: 5, doneAt: done.body.task.doneAt });
      const reopened = await api(sales, "POST", `tasks/${task.id}/reopen`, { revision: 5 });
      expect(reopened.body.task).toMatchObject({ done: false, doneAt: null, group: "no-date", revision: 6 });
      const reopenedAgain = await api(sales, "POST", `tasks/${task.id}/reopen`, { revision: 6 }); // reopen on an open task: no change, no revision bump
      expect(reopenedAgain.status, JSON.stringify(reopenedAgain.body)).toBe(200);
      expect(reopenedAgain.body.task).toMatchObject({ done: false, doneAt: null, revision: 6 });

      expect((await api(sales, "DELETE", `tasks/${task.id}`)).status).toBe(200);
      expect((await api(sales, "DELETE", `tasks/${task.id}`)).status).toBe(404);
    });

    it("refuses a bad due day and keeps a task with no date as null, never a zero date", async () => {
      for (const due of ["tomorrow", "2026-02-30", 0, "0000-00-00"]) expect((await api(w.ownerA, "POST", "tasks", { idempotencyKey: k(), title: "Bad due", due })).status, String(due)).toBe(400);
      const r = await api(w.ownerA, "POST", "tasks", { idempotencyKey: k(), title: "No date" });
      expect(r.status).toBe(201);
      expect(r.body.task).toMatchObject({ due: null, group: "no-date" });
    });

    it("a repeated create makes one row", async () => {
      const key = k();
      const a = await api(w.ownerA, "POST", "tasks", { idempotencyKey: key, title: "Call Pat" });
      const b = await api(w.ownerA, "POST", "tasks", { idempotencyKey: key, title: "Call Pat" });
      expect([a.status, b.status]).toEqual([201, 200]);
      expect(b.body.task.id).toBe(a.body.task.id);
      expect(Number((await w.pool.query("select count(*) as n from tool_task where idempotency_key = $1", [key])).rows[0].n)).toBe(1);
      expect((await api(w.ownerA, "POST", "tasks", { idempotencyKey: key, title: "Call Lee" })).status).toBe(409);
    });

    it("keeps one member's tasks and lists from another", async () => {
      const mine = (await api(w.ownerA, "POST", "tasks", { idempotencyKey: k(), title: "Owner task" })).body.task;
      expect((await api(gc, "GET", "tasks")).body.tasks.map((t: { id: string }) => t.id)).not.toContain(mine.id);
      for (const [method, path, b] of [["PATCH", `tasks/${mine.id}`, { revision: 1, title: "Taken" }], ["POST", `tasks/${mine.id}/done`, { revision: 1 }], ["POST", `tasks/${mine.id}/reopen`, { revision: 1 }], ["DELETE", `tasks/${mine.id}`, undefined]] as const) {
        expect((await api(gc, method, path, b)).status, `${method} ${path}`).toBe(404);
      }
      // A task cannot be put in another member's list, nor a list used by another member.
      const ownersList = (await api(w.ownerA, "POST", "lists", { idempotencyKey: k(), name: "Owner list" })).body.list;
      expect((await api(gc, "POST", "tasks", { idempotencyKey: k(), title: "Sneaky", listId: ownersList.id })).status).toBe(404);
      expect((await api(gc, "PATCH", `lists/${ownersList.id}`, { revision: 1, name: "Taken" })).status).toBe(404);
      expect((await api(gc, "DELETE", `lists/${ownersList.id}`)).status).toBe(404);
      expect((await api(gc, "GET", "lists")).body.lists.map((l: { id: string }) => l.id)).not.toContain(ownersList.id);
      // The database refuses it too, whatever the route does.
      await expect(w.pool.query("insert into tool_task (company_id, membership_id, list_id, title) values ($1, $2, $3, 'Direct')", [w.companyA, gc.membershipId, ownersList.id])).rejects.toThrow();
    });
  });

  describe("lists", () => {
    it("creates, renames and deletes lists; the default keeps its name; deleting a list moves its tasks to the default list", async () => {
      const created = await api(pm, "POST", "lists", { idempotencyKey: k(), name: "Counsel questions" });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const list = created.body.list;
      expect(list).toMatchObject({ name: "Counsel questions", isDefault: false, open: 0, done: 0, revision: 1 });
      const all = (await api(pm, "GET", "lists")).body.lists;
      expect(all.map((l: { name: string }) => l.name)).toEqual(["Tasks", "Counsel questions"]); // the default is made with the first list
      const def = all[0];

      const t = (await api(pm, "POST", "tasks", { idempotencyKey: k(), title: "Ask about the lien notice", listId: list.id })).body.task;
      expect(t.listId).toBe(list.id);
      const renamed = await api(pm, "PATCH", `lists/${list.id}`, { revision: 1, name: "Counsel" });
      expect(renamed.body.list).toMatchObject({ name: "Counsel", open: 1, revision: 2 });
      expect((await api(pm, "PATCH", `lists/${list.id}`, { revision: 1, name: "Late" })).status).toBe(409);
      expect((await api(pm, "PATCH", `lists/${def.id}`, { revision: 1, name: "Mine" })).status).toBe(409);
      expect((await api(pm, "POST", "lists", { idempotencyKey: k(), name: "counsel" })).status).toBe(409); // names are unique per member, any case
      expect((await api(pm, "POST", "lists", { idempotencyKey: k(), name: "tasks" })).status).toBe(409);

      const gone = await api(pm, "DELETE", `lists/${list.id}`);
      expect(gone.body).toEqual({ ok: true, moved: 1 });
      expect((await api(pm, "GET", "tasks")).body.tasks.find((x: { id: string }) => x.id === t.id).listId).toBe(def.id);
      expect((await api(pm, "DELETE", `lists/${def.id}`)).status).toBe(409);
      expect((await api(pm, "GET", "lists")).body.lists).toHaveLength(1);
    });

    it("a repeated list create makes one list", async () => {
      const key = k();
      const a = await api(gc, "POST", "lists", { idempotencyKey: key, name: "Deliveries" });
      const b = await api(gc, "POST", "lists", { idempotencyKey: key, name: "Deliveries" });
      expect([a.status, b.status]).toEqual([201, 200]);
      expect(b.body.list.id).toBe(a.body.list.id);
      expect((await api(gc, "GET", "lists")).body.lists.filter((l: { name: string }) => l.name === "Deliveries")).toHaveLength(1);
    });
  });

  describe("access", () => {
    it("opens every route to the Owner, the Project manager, Sales and the General contractor, and to Crew none", async () => {
      const calls: Array<[string, string, unknown]> = [
        ["GET", "notes", undefined], ["POST", "notes", { idempotencyKey: k(), title: "Crew try" }], ["GET", "tasks", undefined], ["POST", "tasks", { idempotencyKey: k(), title: "Crew try" }],
        ["GET", "lists", undefined], ["POST", "lists", { idempotencyKey: k(), name: "Crew list" }],
      ];
      for (const m of [w.ownerA, pm, sales, gc]) for (const [method, path, b] of calls.slice(0, 1).concat(calls.slice(2, 3), calls.slice(4, 5))) expect((await api(m, method, path, b)).status, `${m.email} ${method} ${path}`).toBe(200);
      for (const [method, path, b] of calls) expect((await api(w.crewA, method, path, b)).status, `crew ${method} ${path}`).toBe(403);
      expect((await api(w.crewA, "DELETE", `notes/${randomUUID()}`)).status).toBe(403);
      expect((await api(w.crewA, "POST", `tasks/${randomUUID()}/done`, { revision: 1 })).status).toBe(403);
      expect((await api(null, "GET", "notes")).status).toBe(401);
      expect(Number((await w.pool.query("select count(*) as n from tool_note where membership_id = $1", [w.crewA.membershipId])).rows[0].n)).toBe(0);
    });

    it("lets the Owner narrow a role's Tools to Read, which closes the page (Read opens no route)", async () => {
      const set = await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "tools", level: "read" });
      expect(set.status, JSON.stringify(set.body)).toBeLessThan(300);
      try {
        expect((await api(sales, "GET", "notes")).status).toBe(403);
      } finally {
        await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "tools", level: "full" });
      }
      expect((await api(sales, "GET", "notes")).status).toBe(200);
    });
  });

  describe("house rules", () => {
    it("refuses the reserved receipt: prefix on an idempotency key, as the other routes do", async () => {
      const r = await api(w.ownerA, "POST", "notes", { idempotencyKey: "receipt:abcdefgh", title: "Reserved" });
      expect(r.status).toBe(400);
      expect((await api(w.ownerA, "POST", "tasks", { idempotencyKey: "receipt:abcdefgh", title: "Reserved" })).status).toBe(400);
      expect((await api(w.ownerA, "POST", "lists", { idempotencyKey: "receipt:abcdefgh", name: "Reserved" })).status).toBe(400);
    });

    it("answers 409 with a plain message, not a 500, when the company's time zone is not valid", async () => {
      await w.pool.query("update company set time_zone = 'Nowhere/Land' where id = $1", [w.companyA]);
      try {
        const r = await api(w.ownerA, "GET", "tasks");
        expect(r.status, JSON.stringify(r.body)).toBe(409);
        expect(JSON.stringify(r.body)).toMatch(/time zone/i);
      } finally {
        await w.pool.query("update company set time_zone = $2 where id = $1", [w.companyA, tz]);
      }
      expect((await api(w.ownerA, "GET", "tasks")).status).toBe(200);
    });
  });

  describe("a job link", () => {
    it("must be a job of the member's company: another company's job and a job that does not exist are refused", async () => {
      for (const id of [otherProjectId, randomUUID()]) {
        expect((await api(w.ownerA, "POST", "notes", { idempotencyKey: k(), title: "Linked", projectId: id })).status, id).toBe(404);
        expect((await api(w.ownerA, "POST", "tasks", { idempotencyKey: k(), title: "Linked", projectId: id })).status, id).toBe(404);
      }
      expect((await api(w.ownerA, "POST", "notes", { idempotencyKey: k(), title: "Linked", projectId: "not-an-id" })).status).toBe(400);
      const mine = (await api(w.ownerA, "POST", "tasks", { idempotencyKey: k(), title: "Link later" })).body.task;
      expect((await api(w.ownerA, "PATCH", `tasks/${mine.id}`, { revision: 1, projectId: otherProjectId })).status).toBe(404);
      expect((await api(w.ownerA, "PATCH", `tasks/${mine.id}`, { revision: 1, projectId })).status).toBe(200);
      // The database holds it too: a composite key on (company_id, project_id).
      await expect(w.pool.query("insert into tool_note (company_id, membership_id, project_id, title) values ($1, $2, $3, 'Direct')", [w.companyA, w.ownerA.membershipId, otherProjectId])).rejects.toThrow();
    });

    it("must be a job the member may read: a member whose Pipeline the Owner closed cannot link one", async () => {
      expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "project_manager", area: "pipeline", level: "none" })).status).toBeLessThan(300);
      try {
        const n = await api(pm, "POST", "notes", { idempotencyKey: k(), title: "Linked", projectId });
        expect(n.status, JSON.stringify(n.body)).toBe(403);
        expect((await api(pm, "POST", "tasks", { idempotencyKey: k(), title: "Linked", projectId })).status).toBe(403);
        expect((await api(pm, "POST", "notes", { idempotencyKey: k(), title: "Not linked" })).status).toBe(201);
      } finally {
        await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "project_manager", area: "pipeline", level: "full" });
      }
    });
  });

  it("holds no dollar amount in any answer or row it makes, and its audit trail names the author's rows", async () => {
    const answers = [(await api(w.ownerA, "GET", "notes")).body, (await api(w.ownerA, "GET", "tasks")).body, (await api(w.ownerA, "GET", "lists")).body];
    expect(JSON.stringify(answers)).not.toMatch(/\$\s?\d|cents|amount|price/i);
    const audit = await w.pool.query("select distinct table_name from audit_event where company_id = $1 and table_name like 'tool\\_%' order by 1", [w.companyA]);
    expect(audit.rows.map((r) => r.table_name)).toEqual(["tool_list", "tool_note", "tool_task"]);
  });
});
