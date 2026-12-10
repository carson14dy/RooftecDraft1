import { parseDue, parseQuickTask, type IsoDay } from "@rooftec/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { ApiError } from "../../lib/api";
import { useViewer } from "../../lib/viewer";
import { useOnline } from "../../shell/hooks";
import { useOffice } from "../../shell/office-context";
import { PageAfter, Page } from "../../ui/generated/_pages/Tools";
import { createNote, createTask, loadTools, markDone, reopenTask, saveNote, type ToolsLoad } from "./client";
import { NO_TOOLS_UI, toolOf, toolsValues, type Pop, type TaskRecord, type ToolsActions, type ToolsUi } from "./values";

// Tools, Notes and Tasks (A21): the third live office page, built on A49's pattern. It sits inside the office layout, reads the frame
// bag and the one popup manager through useOffice(), reads and writes through app/pages/tools/client.ts (the same client the shell
// rail uses), and fetches again after each write. The values the generated board reads come from app/pages/tools/values.ts.
//
// A note's body is plain text (the engine stores plain text with #P-n tokens): it is set with textContent and read with innerText,
// never as HTML. The formatting buttons that could not persist are hidden by DOM, as A49 makes #pg-f-eff read only.

const EMPTY: ToolsLoad = { state: "loading", notes: [], tasks: [], today: "", defaultListId: null, lists: [], jobs: [] };
const HIDE_LABELS = ["Bold", "Italic", "Strikethrough", "Heading", "Mention a teammate"];
const SAVE_MS = 700;
const CONFLICT = "This note changed somewhere else. Your last edit was not saved, and the note now shows the saved version.";
const FAILED = "Could not save. Check the connection and try again.";

const jobKey = (n: string) => String(Number(n.replace(/\D/g, "")));

export function ToolsPage() {
  const { bag, m } = useOffice();
  const viewer = useViewer();
  const online = useOnline();
  const navigate = useNavigate();
  const params = useParams();
  const [search] = useSearchParams();
  const tool = toolOf(params.tool);
  const noteParam = search.get("note");

  const [data, setData] = useState<ToolsLoad>(EMPTY);
  const [tries, setTries] = useState(0);
  const [ui, setUi] = useState<ToolsUi>(() => ({ ...NO_TOOLS_UI, noteId: noteParam }));
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const root = useRef<HTMLDivElement | null>(null);

  const dataRef = useRef(data);
  dataRef.current = data;
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const toast = (t: string, undo?: () => void) => m.toast.show(t, undo ?? null);

  const refresh = useCallback(async () => {
    setData(await loadTools());
  }, []);
  useEffect(() => {
    let alive = true;
    void loadTools().then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [tries]);

  // A search result opens its note: /tools/notes?note=<id>.
  useEffect(() => {
    if (noteParam) setUi((u) => (u.noteId === noteParam ? u : { ...u, noteId: noteParam }));
  }, [noteParam]);

  // ---- the selected note, as the values builder reads it
  const sel = data.notes.find((n) => n.id === ui.noteId) ?? data.notes[0] ?? null;
  const selRef = useRef(sel);
  selRef.current = sel;

  // ---- saving a note: title and body wait together, one revision-checked PATCH at a time
  const dirty = useRef<Record<string, { title?: string; body?: string; projectId?: string | null }>>({});
  const revs = useRef<Record<string, number>>({});
  const busy = useRef(false);
  const again = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flush = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current);
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    let wrote = false;
    try {
      for (const id of Object.keys(dirty.current)) {
        const patch = dirty.current[id]!;
        delete dirty.current[id];
        const known = dataRef.current.notes.find((n) => n.id === id);
        const rev = revs.current[id] ?? known?.revision;
        if (rev === undefined) continue;
        const body = { ...patch, ...(patch.title !== undefined ? { title: patch.title.trim() || "Untitled note" } : {}) };
        try {
          const n = await saveNote(id, rev, body);
          revs.current[id] = n.revision;
          wrote = true;
          setUi((u) => {
            const t = { ...u.titles };
            if (patch.title !== undefined && t[id] === patch.title) delete t[id];
            return { ...u, titles: t };
          });
        } catch (e) {
          delete revs.current[id];
          if (e instanceof ApiError && e.status === 409) {
            // The note changed elsewhere: drop what was typed, show the saved version and say so.
            delete dirty.current[id];
            setUi((u) => {
              const t = { ...u.titles };
              delete t[id];
              return { ...u, titles: t, saved: "" };
            });
            const el = root.current?.querySelector<HTMLElement>("#pg-note-body");
            if (el) delete el.dataset.nid;
            toast(CONFLICT);
          } else toast(e instanceof ApiError ? e.message : FAILED);
        }
      }
    } finally {
      busy.current = false;
    }
    if (Object.keys(dirty.current).length || again.current) {
      again.current = false;
      if (Object.keys(dirty.current).length) return flush();
    }
    if (wrote) setUi((u) => ({ ...u, saved: Object.keys(dirty.current).length ? u.saved : "saved" }));
    await refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, m]);
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const later = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushRef.current(), SAVE_MS);
  };
  // What is waiting is saved when the page goes.
  useEffect(
    () => () => {
      if (Object.keys(dirty.current).length) void flushRef.current();
    },
    [],
  );
  useEffect(() => {
    const go = () => {
      if (Object.keys(dirty.current).length) void flushRef.current();
    };
    window.addEventListener("pagehide", go);
    return () => window.removeEventListener("pagehide", go);
  }, []);

  const bodyEl = () => root.current?.querySelector<HTMLElement>("#pg-note-body") ?? null;
  const readBody = (el: HTMLElement) => el.innerText.replace(/ /g, " ");

  // ---- the idMap: a job number to the job's id, from the open jobs and the rows that name one
  const jobId = useMemo(() => {
    const map = new Map<string, string>();
    for (const j of data.jobs) map.set(jobKey(j.number), j.id);
    for (const r of [...data.tasks, ...data.notes]) if (r.jobNumber && r.projectId) map.set(jobKey(r.jobNumber), r.projectId);
    return map;
  }, [data]);

  // ---- the caret kept while the Job menu is open (the menu takes focus)
  const caret = useRef<Range | null>(null);
  const taskKey = useRef<string | undefined>(undefined);

  const settle = async (e: unknown, fallback = FAILED) => {
    toast(e instanceof ApiError ? e.message : fallback);
    await refresh();
  };

  const actions: ToolsActions = {
    go: (t) => {
      void flush();
      navigate(`/tools/${t}`);
    },
    retry: () => setTries((n) => n + 1),
    pickNote: (id) => {
      void flush();
      setUi((u) => ({ ...u, noteId: id, saved: "" }));
    },
    newNote: () => {
      void (async () => {
        await flush();
        try {
          const n = await createNote({ title: "Untitled note", body: "" });
          setUi((u) => ({ ...u, noteId: n.id, noteQ: "", saved: "" }));
          await refresh();
          setTimeout(() => document.getElementById("pg-note-title")?.focus(), 0);
        } catch (e) {
          await settle(e);
        }
      })();
    },
    noteTitle: (id, value) => {
      setUi((u) => ({ ...u, titles: { ...u.titles, [id]: value }, saved: "editing" }));
      dirty.current[id] = { ...dirty.current[id], title: value };
      later();
    },
    noteInput: () => {
      const n = selRef.current;
      const el = bodyEl();
      if (!n || !el) return;
      dirty.current[n.id] = { ...dirty.current[n.id], body: readBody(el) };
      setUi((u) => (u.saved === "editing" ? u : { ...u, saved: "editing" }));
      later();
    },
    search: (q) => setUi((u) => ({ ...u, noteQ: q })),
    linkOpen: (trigger) => {
      const s = window.getSelection();
      const el = bodyEl();
      caret.current = s && s.rangeCount && el && el.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
      m.toggle("PG-LINKJOB", { currentTarget: trigger as EventTarget | null });
    },
    linkJob: (number) => {
      const n = selRef.current;
      const el = bodyEl();
      m.close();
      if (!n || !el) return;
      const text = document.createTextNode("#" + number + " ");
      const r = caret.current;
      if (r && el.contains(r.startContainer)) {
        r.deleteContents();
        r.insertNode(text);
        r.setStartAfter(text);
        r.collapse(true);
      } else {
        el.appendChild(text);
      }
      caret.current = null;
      el.focus();
      const id = jobId.get(jobKey(number));
      dirty.current[n.id] = { ...dirty.current[n.id], body: readBody(el), ...(id ? { projectId: id } : {}) };
      setUi((u) => ({ ...u, saved: "editing" }));
      void flush();
    },
    taskInput: (text) => {
      taskKey.current = undefined;
      setUi((u) => ({ ...u, taskDraft: text, taskErr: "" }));
    },
    pickJob: (number) => setUi((u) => ({ ...u, taskJob: number, taskErr: "" })),
    dueIn: (text) => setUi((u) => ({ ...u, taskDue: text, taskErr: "" })),
    setView: (view) => setUi((u) => ({ ...u, taskView: view })),
    listsOpen: (trigger) => m.toggle("PG-LISTS", { currentTarget: trigger as EventTarget | null }),
    pickList: (id) => {
      m.close();
      setUi((u) => ({ ...u, listId: id === dataRef.current.defaultListId ? null : id }));
    },
    addTask: () => {
      void addTask();
    },
    toggleTask: (t, done) => {
      void toggle(t, done);
    },
    menuKey: (e) => m.menuKey(e as Parameters<typeof m.menuKey>[0]),
  };

  const addTask = async () => {
    const u = uiRef.current;
    const d = dataRef.current;
    if (!online) return;
    const fail = (taskErr: string) => setUi((x) => ({ ...x, taskErr }));
    if (!u.taskDraft.trim()) return fail("Type the task first.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.today)) return fail("The tasks are still loading. Try again in a moment.");
    const today = d.today as IsoDay;
    const q = parseQuickTask(u.taskDraft, today);
    let due: string | null = q.due;
    if (u.taskDue.trim()) {
      const p = parseDue(u.taskDue, today);
      if (p.error) return fail(p.error);
      due = p.due;
    } else if (q.dueError) return fail(q.dueError);
    const number = q.jobNumber ?? (u.taskJob || null);
    let projectId: string | null = null;
    if (number) {
      const id = d.jobs.find((j) => jobKey(j.number) === jobKey(number))?.id;
      if (!id) return fail(`${number} is not an open job you can link.`);
      projectId = id;
    }
    taskKey.current ??= crypto.randomUUID();
    try {
      await createTask({ title: q.title, due, projectId, listId: u.listId }, taskKey.current);
      taskKey.current = undefined;
      setUi((x) => ({ ...x, taskDraft: "", taskJob: "", taskDue: "", taskErr: "" }));
      await refresh();
    } catch (e) {
      fail(e instanceof ApiError ? e.message : FAILED);
    }
  };

  const toggle = async (t: TaskRecord, done: boolean) => {
    if (!online) return toast("Changing a task needs a connection. Nothing was saved.");
    try {
      if (done) {
        const n = await markDone(t.id, t.revision);
        await refresh();
        toast("Done: " + t.title, () => {
          void (async () => {
            try {
              await reopenTask(t.id, n.revision);
            } catch (e) {
              toast(e instanceof ApiError ? e.message : FAILED);
            }
            await refresh();
          })();
        });
      } else {
        await reopenTask(t.id, t.revision);
        await refresh();
      }
    } catch (e) {
      await settle(e);
    }
  };

  // ---- the board's values
  const open = bag.shp?.PGLISTS ? "PG-LISTS" : bag.shp?.PGLINKJOB ? "PG-LINKJOB" : null;
  const values: Record<string, any> = (() => {
    const v: Record<string, any> = { ...toolsValues({ viewer, tool, data, ui: { ...ui, pop: open as Pop | null }, actions, office: bag }) };
    if (bag.shAnchStyle) v.pgMenuAnch = String(bag.shAnchStyle) + ";max-width:320px";
    v.pgTaskAddOff = !online;
    return { ...bag, ...v, shPageOk: true, shPageDenied: false };
  })();

  // ---- by DOM, after each draw
  useEffect(() => {
    const r = root.current;
    if (!r) return;
    // The formatting that cannot persist (the engine stores plain text), and the team switch (single user), are not offered.
    for (const label of HIDE_LABELS) r.querySelectorAll<HTMLElement>(`.pg-bar [aria-label="${label}"]`).forEach((b) => (b.style.display = "none"));
    r.querySelectorAll<HTMLElement>(".pg-bar .pg-bsep").forEach((b) => (b.style.display = "none"));
    r.querySelectorAll<HTMLElement>('[role="group"][aria-label="Whose tasks"]').forEach((b) => (b.style.display = "none"));
    // A job chip leads to its job.
    r.querySelectorAll<HTMLElement>(".rt-job").forEach((chip) => {
      const num = /P-\d+/.exec(chip.textContent ?? "")?.[0];
      const id = num ? jobId.get(jobKey(num)) : undefined;
      if (id) {
        chip.setAttribute("role", "link");
        chip.tabIndex = 0;
        chip.dataset.href = `/projects/${id}`;
        chip.style.cursor = "pointer";
      }
    });
    // The note body is plain text: set as text, never as markup; an unsaved edit is never overwritten.
    const el = r.querySelector<HTMLElement>("#pg-note-body");
    const n = selRef.current;
    if (el && n) {
      el.style.whiteSpace = "pre-wrap";
      el.setAttribute("contenteditable", "plaintext-only");
      const waiting = dirty.current[n.id]?.body !== undefined;
      if (el.dataset.nid !== n.id) {
        el.textContent = n.body;
        el.dataset.nid = n.id;
      } else if (!waiting && document.activeElement !== el && el.textContent !== n.body) el.textContent = n.body;
    }
  });

  const onClick = (e: React.MouseEvent) => {
    const href = (e.target as Element).closest?.<HTMLElement>(".rt-job[data-href]")?.dataset.href;
    if (href) navigate(href);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const href = (e.target as Element).closest?.<HTMLElement>(".rt-job[data-href]")?.dataset.href;
    if (href) {
      e.preventDefault();
      navigate(href);
    }
  };

  return (
    <>
      {/* data-sh-words: the page reads in the person's language through the word files (app/shell/words.ts). */}
      <div data-sh-words="" style={{ display: "contents" }} ref={root} onClick={onClick} onKeyDown={onKeyDown}>
        {Page(values)}
      </div>
      {/* The menus are drawn outside <main>, as the sample frame draws them (its `after`). */}
      {mounted ? createPortal(<div data-sh-words="" style={{ display: "contents" }}>{PageAfter(values)}</div>, document.body) : null}
    </>
  );
}
