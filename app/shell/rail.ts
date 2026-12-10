// The rail's Notes and Tasks (A21): the member's notes and tasks, read lazily when P-11 or P-12 opens and again after each write,
// through the one Tools client (../pages/tools/client.ts, the Tools page's own). Not read on every page load. The popups' values
// are ./popups/rail.ts. A task marked done shows the shell toast with Undo, which reopens it, as the page does.
import { parseQuickTask, type IsoDay } from "@rooftec/domain";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { ApiError } from "../lib/api";
import { createNote, createTask, deleteNote, loadTools, markDone, reopenTask } from "../pages/tools/client";
import type { TaskRecord } from "../pages/tools/values";
import type { PopupManager } from "./popups/manager";
import { afterRead, heldKeys, NO_HELD, NO_RAIL, noteTitle, railWho, RAIL_USER_TEXT, UNREAD_NONE, UNREAD_STALE, type RailActions, type RailHeld, type RailState } from "./popups/rail";

const FAILED = "Could not save. Check the connection and try again.";
const TITLE_MAX = 80;
const say = (e: unknown) => (e instanceof ApiError ? e.message : FAILED);

/** The note's title: its first line, cut at 80 letters. */
export function titleOfText(text: string): string {
  const line = (text.split("\n").find((l) => l.trim()) ?? "").trim();
  return noteTitle(line.length > TITLE_MAX ? line.slice(0, TITLE_MAX - 1) + "…" : line);
}

/**
 * The hook: `open` is the popup now open (m.state.open). Reads when it becomes P-11 or P-12 (and again for the person, the
 * company or an online return), never on a timer. `draft` clears what was typed once the note or task is saved.
 */
export function useRail(
  who_: { userId: string; companyId: string },
  m: PopupManager,
  open: string | null,
  offline: boolean,
  clear: { note: () => void; task: () => void; restoreNote: (text: string) => void },
): { state: RailState; act: RailActions } {
  const who = railWho(who_);
  // The rows are held with the person they were read for: another person, or View as another, never sees them.
  const [held, setHeld] = useState<RailHeld>(NO_HELD);
  const state = held.who === who ? held.state : NO_RAIL;
  const seq = useRef(0);
  const ref = useRef(state);
  ref.current = state;
  const whoRef = useRef(who);
  whoRef.current = who;
  const heldRef = useRef(held);
  heldRef.current = held;
  const mRef = useRef(m);
  mRef.current = m;
  const clearRef = useRef(clear);
  clearRef.current = clear;
  const busy = useRef(false);
  const keys = useMemo(() => ({ note: heldKeys(), task: heldKeys() }), []);
  const want = !offline && (open === "P-11" || open === "P-12");

  // A read in flight for the person before is dropped when the person changes.
  useEffect(() => {
    seq.current += 1;
  }, [who]);
  const read = useMemo(
    () => async () => {
      const n = ++seq.current;
      const w = whoRef.current;
      const d = await loadTools();
      if (n !== seq.current) return d;
      const r = afterRead(heldRef.current.who === w ? heldRef.current : NO_HELD, w, d);
      heldRef.current = r.held;
      setHeld(r.held);
      // A read that failed is never drawn as an empty list: the last good rows stay, and the person is told.
      if (r.unread !== "none") mRef.current.toast.show(r.unread === "stale" ? UNREAD_STALE : UNREAD_NONE, null);
      return d;
    },
    [],
  );
  useEffect(() => {
    if (want) void read();
  }, [want, open, who, read]);
  // What a person typed (a note's or task's title) is theirs: the words walk (app/shell/words.ts) leaves it as typed. A layout
  // effect, so the mark is on before the walk that follows the draw.
  useLayoutEffect(() => {
    document.querySelectorAll<HTMLElement>(RAIL_USER_TEXT).forEach((b) => b.setAttribute("data-sh-nw", ""));
  });

  const act = useMemo<RailActions>(() => {
    const toast = (t: string, undo?: () => void) => m.toast.show(t, undo ?? null);
    const sig = (text: string) => whoRef.current + "\n" + text;
    const guard = async (f: () => Promise<void>) => {
      if (busy.current) return;
      busy.current = true;
      try {
        await f();
      } catch (e) {
        toast(say(e));
        await read();
      } finally {
        busy.current = false;
      }
    };
    return {
      saveNote: (text) =>
        void guard(async () => {
          const n = await createNote({ title: titleOfText(text), body: text }, keys.note.keyFor(sig(text)));
          keys.note.done();
          clearRef.current.note();
          await read();
          toast("Note saved", () => {
            void (async () => {
              try {
                await deleteNote(n.id);
                clearRef.current.restoreNote(text);
              } catch (e) {
                toast(say(e));
              }
              await read();
            })();
          });
        }),
      addTask: (text) =>
        void guard(async () => {
          const d = ref.current.state === "ready" && /^\d{4}-\d{2}-\d{2}$/.test(ref.current.today) ? ref.current : await read();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(d.today)) return void toast("The tasks are still loading. Try again in a moment.");
          const today = d.today as IsoDay;
          const q = parseQuickTask(text, today);
          if (q.dueError) return void toast(q.dueError);
          let projectId: string | null = null;
          if (q.jobNumber) {
            const key = (s: string) => String(Number(s.replace(/\D/g, "")));
            const job = d.jobs.find((j) => key(j.number) === key(q.jobNumber!));
            if (!job) return void toast(`${q.jobNumber} is not an open job you can link.`);
            projectId = job.id;
          }
          // "Add a task for today": no day typed means today.
          await createTask({ title: q.title, due: q.due ?? today, projectId }, keys.task.keyFor(sig(text + "\n" + today)));
          keys.task.done();
          clearRef.current.task();
          await read();
        }),
      say: (text) => toast(text),
      toggleTask: (t: TaskRecord, done: boolean) =>
        void guard(async () => {
          if (offline) return void toast("Changing a task needs a connection. Nothing was saved.");
          if (done) {
            const n = await markDone(t.id, t.revision);
            await read();
            toast("Task done: " + t.title, () => {
              void (async () => {
                try {
                  await reopenTask(t.id, n.revision);
                } catch (e) {
                  toast(say(e));
                }
                await read();
              })();
            });
          } else {
            await reopenTask(t.id, t.revision);
            await read();
          }
        }),
    };
  }, [m, read, offline, keys]);

  return { state, act };
}
