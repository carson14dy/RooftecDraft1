// Tools, Notes and Tasks (A21): the one client of the engine routes under /api/tools (server/tools/). The Tools page and the
// shell rail's Notes and Tasks popups both read and write through these functions, so a note or task saved in one place is the
// one the other shows. Plain async functions over app/lib/api.ts (cookies, authorize() and View as apply); nothing is cached.
import { STEP_LABELS, type Step } from "@rooftec/domain";

import { api, newKey } from "../../lib/api";
import { stageColor, type Stage } from "../../ui/runtime";
import type { ActivityAnswer, ActivityData, ActivityFilter, AvailabilityAnswer, BookingRecord, BookingsAnswer, CalEvent, CalFeed, CalendarData, JobRef, ListRecord, NoteRecord, TaskRecord, ToolsData, WebsiteAnswer, WebsiteData } from "./values";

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

// ---- Calendar (A22): the engine's routes under /api/tools (server/tools/calendar.ts)
/** The week of events and dates. No `from` and `to`: the engine's default, this week in the company's zone (and its `today`). */
export async function calendar(from?: string, to?: string): Promise<CalFeed> {
  const q = from && to ? `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}` : "";
  return api<CalFeed>("GET", "/api/tools/calendar" + q);
}
/** Confirm a tentative appointment. A write quotes the revision read; a 409 means it changed elsewhere. */
export async function confirmEvent(e: Pick<CalEvent, "id" | "revision">): Promise<CalEvent> {
  return (await api<{ event: CalEvent }>("PATCH", `/api/tools/calendar/events/${encodeURIComponent(e.id)}`, { revision: e.revision, state: "confirmed" })).event;
}
export async function cancelEvent(e: Pick<CalEvent, "id" | "revision">, reason: string): Promise<CalEvent> {
  return (await api<{ event: CalEvent }>("PATCH", `/api/tools/calendar/events/${encodeURIComponent(e.id)}`, { revision: e.revision, state: "cancelled", cancelReason: reason })).event;
}
export async function bookings(): Promise<BookingsAnswer> {
  return api<BookingsAnswer>("GET", "/api/tools/bookings");
}
export async function acceptBooking(b: Pick<BookingRecord, "id" | "revision">): Promise<BookingRecord> {
  return (await api<{ booking: BookingRecord }>("POST", `/api/tools/bookings/${encodeURIComponent(b.id)}/accept`, { revision: b.revision })).booking;
}
export async function declineBooking(b: Pick<BookingRecord, "id" | "revision">, reason: string): Promise<BookingRecord> {
  return (await api<{ booking: BookingRecord }>("POST", `/api/tools/bookings/${encodeURIComponent(b.id)}/decline`, { revision: b.revision, reason })).booking;
}
export async function availability(): Promise<AvailabilityAnswer> {
  return api<AvailabilityAnswer>("GET", "/api/tools/booking-availability");
}
/** Switch an event type on or off on the booking page (Owner or Admin). Quotes the revision read (0 when nothing is stored yet). */
export async function setTypeAllowed(revision: number, type: "inspection" | "estimate_review", on: boolean): Promise<AvailabilityAnswer> {
  return api<AvailabilityAnswer>("PUT", "/api/tools/booking-availability", { revision, ...(type === "inspection" ? { allowInspection: on } : { allowEstimateReview: on }) });
}
/** The booking contact as one line ("email · phone"). A 409 booking_contact_missing carries the engine's reason. */
export async function bookingContact(): Promise<{ text: string; email: string | null; phone: string | null }> {
  return api("GET", "/api/tools/booking-contact");
}
export interface BookingContactValues { email: string | null; phone: string | null }
/** Owner or Admin: set or clear the email and the phone (each text, or null to clear). */
export async function saveBookingContact(v: { bookingEmail?: string | null; bookingPhone?: string | null }): Promise<BookingContactValues> {
  return api("PUT", "/api/tools/booking-contact", v);
}

/**
 * The Calendar tab's reads. The week is the feed's: with no range, this week in the company's zone. A feed that fails is "unavailable"
 * (never "none", invariant 6); the booking requests, the availability and the contact are secondary, and a read that fails leaves them
 * out (null). The board draws a null as "cannot be shown right now" (never as no requests, "Bookable", "Off" or "Not set"), and no contact.
 */
export async function loadCalendar(range?: { from: string; to: string }): Promise<CalendarData> {
  let feed: CalFeed;
  try {
    feed = await calendar(range?.from, range?.to);
  } catch {
    return { state: "unavailable", feed: null, bookings: null, availability: null, contactText: null };
  }
  const [bk, av, ct] = await Promise.allSettled([
    bookings(),
    availability(),
    feed.can.decide ? bookingContact() : Promise.resolve(null),
  ]);
  return {
    state: "ready",
    feed,
    bookings: bk.status === "fulfilled" ? bk.value : null,
    availability: av.status === "fulfilled" ? av.value : null,
    contactText: ct.status === "fulfilled" && ct.value ? ct.value.text : null,
  };
}

// ---- Activity and Website (A23): the engine's routes under /api/tools (server/tools/activity.ts and website.ts)
/** One page of the feed: the filter's rows, older than `before` when given. The engine's `nextBefore` says whether more are waiting. */
export async function activity(filter: ActivityFilter | string, before?: string | null): Promise<ActivityAnswer> {
  const q = new URLSearchParams({ filter });
  if (before) q.set("before", before);
  return api<ActivityAnswer>("GET", "/api/tools/activity?" + q.toString());
}
/** A read that fails is "unavailable" (never "none", invariant 6). */
export async function loadActivity(filter: ActivityFilter | string): Promise<ActivityData> {
  try {
    return { state: "ready", answer: await activity(filter), filter };
  } catch {
    return { state: "unavailable", answer: null, filter };
  }
}
/** The next page of the filter the read asked for (not the answer's echo of it), put after the rows already shown. A page that cannot be read leaves what is shown, and the caller says so. */
export async function loadMoreActivity(have: ActivityAnswer, filter: ActivityFilter | string): Promise<ActivityAnswer> {
  const next = await activity(filter, have.nextBefore);
  return { ...next, rows: [...have.rows, ...next.rows] };
}
export async function website(): Promise<WebsiteAnswer> {
  return api<WebsiteAnswer>("GET", "/api/tools/website");
}
export async function loadWebsite(): Promise<WebsiteData> {
  try {
    return { state: "ready", answer: await website() };
  } catch {
    return { state: "unavailable", answer: null };
  }
}
/** File an inquiry as a lead (A19's route, lead.create). The engine makes the Project, or returns the one a first press made. */
export async function fileInquiry(id: string, input: { workType: string; nextAction: string; nextActionDue: string }): Promise<{ created: boolean; reason: string }> {
  return api("POST", `/api/inquiries/${encodeURIComponent(id)}/file`, input);
}
