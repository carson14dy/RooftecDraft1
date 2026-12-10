// Tools, Notes and Tasks (A21): the one client of the engine routes under /api/tools (server/tools/). The Tools page and the
// shell rail's Notes and Tasks popups both read and write through these functions, so a note or task saved in one place is the
// one the other shows. Plain async functions over app/lib/api.ts (cookies, authorize() and View as apply); nothing is cached.
import { STEP_LABELS, type Step } from "@rooftec/domain";

import { api, newKey } from "../../lib/api";
import { stageColor, type Stage } from "../../ui/runtime";
import type { JobRef, ListRecord, NoteRecord, TaskRecord, ToolsData } from "./values";

/** An open job the member may link, with the id the job's address needs. */
export interface ToolsJob extends JobRef {
  id: string;
}
export type ToolsLoad = Omit<ToolsData, "jobs"> & { jobs: readonly ToolsJob[] };

// ---- notes
export async function listNotes(): Promise<NoteRecord[]> {
  return (await api<{ notes: NoteRecord[] }>("GET", "/api/tools/notes")).notes;
}
export async function createNote(input: { title: string; body?: string; projectId?: string | null; pinned?: boolean }, key = newKey()): Promise<NoteRecord> {
  return (await api<{ note: NoteRecord }>("POST", "/api/tools/notes", { ...input, idempotencyKey: key })).note;
}
/** A save quotes the revision read; a 409 (stale_revision) means the note changed elsewhere. */
export async function saveNote(id: string, revision: number, patch: { title?: string; body?: string; projectId?: string | null; pinned?: boolean }, keepalive = false): Promise<NoteRecord> {
  return (await api<{ note: NoteRecord }>("PATCH", `/api/tools/notes/${encodeURIComponent(id)}`, { ...patch, revision }, undefined, keepalive)).note;
}
export async function deleteNote(id: string): Promise<void> {
  await api("DELETE", `/api/tools/notes/${encodeURIComponent(id)}`);
}

// ---- tasks
export async function listTasks(): Promise<{ today: string; defaultListId: string | null; tasks: TaskRecord[] }> {
  return api("GET", "/api/tools/tasks");
}
export async function createTask(input: { title: string; due?: string | null; projectId?: string | null; listId?: string | null }, key = newKey()): Promise<TaskRecord> {
  return (await api<{ task: TaskRecord }>("POST", "/api/tools/tasks", { ...input, idempotencyKey: key })).task;
}
export async function markDone(id: string, revision: number): Promise<TaskRecord> {
  return (await api<{ task: TaskRecord }>("POST", `/api/tools/tasks/${encodeURIComponent(id)}/done`, { revision })).task;
}
export async function reopenTask(id: string, revision: number): Promise<TaskRecord> {
  return (await api<{ task: TaskRecord }>("POST", `/api/tools/tasks/${encodeURIComponent(id)}/reopen`, { revision })).task;
}
export async function deleteTask(id: string): Promise<void> {
  await api("DELETE", `/api/tools/tasks/${encodeURIComponent(id)}`);
}

// ---- saved lists
export async function listLists(): Promise<ListRecord[]> {
  return (await api<{ lists: ListRecord[] }>("GET", "/api/tools/lists")).lists;
}
export async function createList(name: string, key = newKey()): Promise<ListRecord> {
  return (await api<{ list: ListRecord }>("POST", "/api/tools/lists", { name, idempotencyKey: key })).list;
}

// ---- the open jobs the member may link (GET /api/projects: the job number, step and address)
interface ProjectRow {
  id: string;
  jobNumber: string;
  step?: Step;
  address_line?: string | null;
}
export async function openJobs(): Promise<ToolsJob[]> {
  const rows = await api<ProjectRow[]>("GET", "/api/projects");
  return rows.map((r) => ({
    id: r.id,
    number: r.jobNumber,
    address: r.address_line ?? null,
    ...(r.step && r.step in STEP_LABELS ? { stepName: STEP_LABELS[r.step], stepColor: stageColor(r.step as Stage) } : {}),
  }));
}

/**
 * Everything the board and the rail draw, read at once. A read that fails is "unavailable" for the board (never "none", invariant 6);
 * the jobs are a convenience, so a failed jobs read leaves the list empty and the board still draws.
 */
export async function loadTools(): Promise<ToolsLoad> {
  const [notes, tasks, lists, jobs] = await Promise.allSettled([listNotes(), listTasks(), listLists(), openJobs()]);
  const ok = notes.status === "fulfilled" && tasks.status === "fulfilled" && lists.status === "fulfilled";
  return {
    state: ok ? "ready" : "unavailable",
    notes: notes.status === "fulfilled" ? notes.value : [],
    tasks: tasks.status === "fulfilled" ? tasks.value.tasks : [],
    today: tasks.status === "fulfilled" ? tasks.value.today : "",
    defaultListId: tasks.status === "fulfilled" ? tasks.value.defaultListId : null,
    lists: lists.status === "fulfilled" ? lists.value : [],
    jobs: jobs.status === "fulfilled" ? jobs.value : [],
  };
}
