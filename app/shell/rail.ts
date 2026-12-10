// The rail's Notes and Tasks (A21): the member's notes and tasks, read lazily when P-11 or P-12 opens and again after each write,
// through the one Tools client (../pages/tools/client.ts, the Tools page's own). Not read on every page load. The popups' values
// are ./popups/rail.ts. A task marked done shows the shell toast with Undo, which reopens it, as the page does.
import { parseQuickTask, type IsoDay } from "@rooftec/domain";
import { useEffect, useMemo, useRef, useState } from "react";

import { ApiError } from "../lib/api";
import { createNote, createTask, deleteNote, loadTools, markDone, reopenTask } from "../pages/tools/client";
import type { TaskRecord } from "../pages/tools/values";
import type { PopupManager } from "./popups/manager";
import { NO_RAIL, noteTitle, type RailActions, type RailState } from "./popups/rail";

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
  who: { userId: string; companyId: string },
  m: PopupManager,
  open: string | null,
  offline: boolean,
  clear: { note: () => void; task: () => void; restoreNote: (text: string) => void },
): { state: RailState; act: RailActions } {
  const [state, setState] = useState<RailState>(NO_RAIL);
  const seq = useRef(0);
  const ref = useRef(state);
  ref.current = state;
  const clearRef = useRef(clear);
  clearRef.current = clear;
  const busy = useRef(false);
  const want = !offline && (open === "P-11" || open === "P-12");

  const read = useMemo(
    () => async () => {
      const n = ++seq.current;
      const d = await loadTools();
      if (n === seq.current) setState(d);
      return d;
    },
    [],
  );
  useEffect(() => {
    if (want) void read();
  }, [want, open, who.userId, who.companyId, read]);

  const act = useMemo<RailActions>(() => {
    const toast = (t: string, undo?: () => void) => m.toast.show(t, undo ?? null);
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
          const n = await createNote({ title: titleOfText(text), body: text });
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
          await createTask({ title: q.title, due: q.due ?? today, projectId });
          clearRef.current.task();
          await read();
        }),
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
  }, [m, read, offline]);

  return { state, act };
}
