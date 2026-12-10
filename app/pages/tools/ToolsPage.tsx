import { parseDue, parseQuickTask, type IsoDay } from "@rooftec/domain";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { ApiError } from "../../lib/api";
import { useViewer } from "../../lib/viewer";
import { useOnline } from "../../shell/hooks";
import { useOffice } from "../../shell/office-context";
import { PageAfter, Page } from "../../ui/generated/_pages/Tools";
import { createNote, createTask, loadTools, markDone, reopenTask, saveNote, type ToolsLoad } from "./client";
import { afterFailedSave, keepaliveFits, NO_TOOLS_UI, TOOLS_UNDRAWN, toolOf, toolsValues, type Pop, type TaskRecord, type ToolsActions, type ToolsUi } from "./values";

// Tools, Notes and Tasks (A21): the third live office page, built on A49's pattern. It sits inside the office layout, reads the frame
// bag and the one popup manager through useOffice(), reads and writes through app/pages/tools/client.ts (the same client the shell
// rail uses), and fetches again after each write. The values the generated board reads come from app/pages/tools/values.ts.
//
// A note's body is plain text (the engine stores plain text with #P-n tokens): it is set with textContent and read with innerText,
// never as HTML. The formatting buttons that could not persist are hidden by DOM (by place, never by label: Español rewrites labels),
// as A49 makes #pg-f-eff read only.

const EMPTY: ToolsLoad = { state: "loading", notes: [], tasks: [], today: "", defaultListId: null, lists: [], jobs: [] };
const SAVE_MS = 700;
const CONFLICT = "This note changed somewhere else. Your last edit was not saved, and the note now shows the saved version.";
const FAILED = "Could not save. Check the connection and try again.";
const OFFLINE_ADD = "Adding a task needs a connection. Nothing was saved.";
const RETRY_MS = 5000;
/** A save that failed for a reason that may pass (no answer, a server fault, a busy server, a lapsed session) is kept and tried again. */
const retryable = (e: unknown) => !(e instanceof ApiError) || e.status >= 500 || e.status === 401 || e.status === 408 || e.status === 429;

const NOT_SAVED = "Your last note edit is not saved yet. It is kept and will be tried again when you open Notes.";

// Unsaved note edits and the revision each was made on live here, outside the component, so they outlive the page: an edit that could
// not be sent as the page went is picked up by the next ToolsPage (which draws it over the server's text and tries again). A stale
// revision is still refused with a 409 and said, never overwritten. Kept for one person only: another sign-in starts clean.
type NotePatch = { title?: string; body?: string; projectId?: string | null };
const pendingDirty: Record<string, NotePatch> = {};
const pendingRevs: Record<string, number> = {};
let pendingOwner: string | null = null;
/** The mounted page's "pick up what is waiting", or null while none is mounted. */
let pickUp: (() => void) | null = null;
function ownPending(userId: string): Record<string, NotePatch> {
  if (pendingOwner !== userId) {
    for (const k of Object.keys(pendingDirty)) delete pendingDirty[k];
    for (const k of Object.keys(pendingRevs)) delete pendingRevs[k];
    pendingOwner = userId;
  }
  return pendingDirty;
}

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
  const [ui, setUi] = useState<ToolsUi>(() => {
    // Titles typed on a page that has gone and not yet saved are drawn again.
    const titles: Record<string, string> = {};
    for (const [id, p] of Object.entries(ownPending(viewer.userId))) if (p.title !== undefined) titles[id] = p.title;
    return { ...NO_TOOLS_UI, noteId: noteParam, titles };
  });
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const root = useRef<HTMLDivElement | null>(null);

  const dataRef = useRef(data);
  dataRef.current = data;
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const toast = (t: string, undo?: () => void) => m.toast.show(t, undo ?? null);

  // Every read takes a number; only the newest answer is drawn, so a slower older read never overwrites a newer one. The last
  // good read is kept (not drawn) so a note's revision is still known while a later read is unavailable.
  const seq = useRef(0);
  const lastGood = useRef<ToolsLoad | null>(null);
  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    const d = await loadTools();
    if (mine !== seq.current) return;
    if (d.state === "ready") lastGood.current = d;
    setData(d);
  }, []);
  useEffect(() => {
    void refresh();
  }, [tries, refresh]);

  // A search result opens its note: /tools/notes?note=<id>.
  useEffect(() => {
    if (noteParam) setUi((u) => (u.noteId === noteParam ? u : { ...u, noteId: noteParam }));
  }, [noteParam]);

  // ---- the selected note, as the values builder reads it
  const sel = data.notes.find((n) => n.id === ui.noteId) ?? data.notes[0] ?? null;
  const selRef = useRef(sel);
  selRef.current = sel;

  // ---- saving a note: title and body wait together, one revision-checked PATCH at a time
  const dirty = useRef(pendingDirty);
  const revs = useRef(pendingRevs);
  const busy = useRef(false);
  const again = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const leaving = useRef(false);
  const gone = useRef(false);
  const warned = useRef(false);

  const flush = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current);
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    const keep = leaving.current; // the page is going: the saves must outlive it (fetch keepalive)
    let wrote = false;
    const failed = new Set<string>();
    try {
      for (const id of Object.keys(dirty.current)) {
        const patch = dirty.current[id]!;
        delete dirty.current[id];
        // What could not be saved goes back under anything typed since, and is tried again; it is never dropped.
        const restore = () => {
          dirty.current[id] = { ...patch, ...dirty.current[id] };
          if (rev !== undefined) revs.current[id] = rev; // the edit keeps the revision it was made on
          failed.add(id);
        };
        const rev =
          revs.current[id] ??
          dataRef.current.notes.find((n) => n.id === id)?.revision ??
          lastGood.current?.notes.find((n) => n.id === id)?.revision;
        if (rev === undefined) {
          restore();
          continue;
        }
        const body = { ...patch, ...(patch.title !== undefined ? { title: patch.title.trim() || "Untitled note" } : {}) };
        try {
          const n = await saveNote(id, rev, body, keepaliveFits(keep, { ...body, revision: rev }));
          revs.current[id] = n.revision;
          wrote = true;
          warned.current = false;
          setUi((u) => {
            const t = { ...u.titles };
            if (patch.title !== undefined && t[id] === patch.title) delete t[id];
            return { ...u, titles: t };
          });
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) {
            delete revs.current[id];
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
          } else if (retryable(e)) {
            restore();
            if (!warned.current) {
              warned.current = true;
              toast(e instanceof ApiError ? e.message : FAILED);
            }
          } else toast(e instanceof ApiError ? e.message : FAILED);
        }
      }
    } finally {
      busy.current = false;
    }
    again.current = false;
    if (Object.keys(dirty.current).some((id) => !failed.has(id))) return flush();
    if (failed.size) {
      const next = afterFailedSave(keep, gone.current);
      if (next === "later") timer.current = setTimeout(() => void flushRef.current(), RETRY_MS);
      // The page went while a plain save was out: it gets the one keepalive try the page-going save has, and no timer.
      else if (next === "once-more") {
        leaving.current = true;
        return flush();
      }
      // The last try as the page goes failed: the edit stays in the pending store for the next page, and the person is told once.
      if (next === "stop" && gone.current) {
        toast(NOT_SAVED);
        pickUp?.();
      }
      return;
    }
    if (wrote) setUi((u) => ({ ...u, saved: "saved" }));
    if (!keep && !gone.current) await refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, m]);
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const later = () => {
    clearTimeout(timer.current);
    if (gone.current) return;
    timer.current = setTimeout(() => void flushRef.current(), SAVE_MS);
  };
  // What is waiting is saved when the page goes: one keepalive try, never a retry timer after the page is gone.
  useEffect(() => {
    gone.current = false;
    leaving.current = false;
    const mine = () => {
      if (Object.keys(dirty.current).length) void refresh().then(() => flushRef.current());
    };
    pickUp = mine;
    mine(); // edits a page that has gone left behind
    return () => {
      if (pickUp === mine) pickUp = null;
      gone.current = true;
      clearTimeout(timer.current);
      leaving.current = true;
      if (Object.keys(dirty.current).length) void flushRef.current();
    };
  }, [refresh]);
  useEffect(() => {
    const go = () => {
      leaving.current = true;
      if (Object.keys(dirty.current).length) void flushRef.current();
    };
    const back = () => {
      leaving.current = false;
    };
    const online = () => {
      if (Object.keys(dirty.current).length) void flushRef.current();
    };
    window.addEventListener("pagehide", go);
    window.addEventListener("pageshow", back);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("pagehide", go);
      window.removeEventListener("pageshow", back);
      window.removeEventListener("online", online);
    };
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
    // The idempotency key stands for one add: any change to what would be added starts a new one.
    taskInput: (text) => {
      taskKey.current = undefined;
      setUi((u) => ({ ...u, taskDraft: text, taskErr: "" }));
    },
    pickJob: (number) => {
      taskKey.current = undefined;
      setUi((u) => ({ ...u, taskJob: number, taskErr: "" }));
    },
    dueIn: (text) => {
      taskKey.current = undefined;
      setUi((u) => ({ ...u, taskDue: text, taskErr: "" }));
    },
    setView: (view) => setUi((u) => ({ ...u, taskView: view })),
    listsOpen: (trigger) => m.toggle("PG-LISTS", { currentTarget: trigger as EventTarget | null }),
    pickList: (id) => {
      m.close();
      taskKey.current = undefined;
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
    if (!online) return toast(OFFLINE_ADD);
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

  // ---- by DOM, after each draw (a layout effect: the marks are on before the words walk that follows the draw)
  useLayoutEffect(() => {
    const r = root.current;
    if (!r) return;
    // The formatting that cannot persist (the engine stores plain text), and the team switch (single user), are not offered.
    // Found by place (TOOLS_UNDRAWN), never by label: in Español the words walk rewrites the labels.
    for (const sel of TOOLS_UNDRAWN) r.querySelectorAll<HTMLElement>(sel).forEach((b) => (b.style.display = "none"));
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
    // What a person typed (a note's title and body, a task's title) is theirs: the words walk (app/shell/words.ts) leaves it as typed.
    r.querySelectorAll<HTMLElement>(".pg-nrow .rt-tx > b, .pg-trow .rt-tx > b, .pg-tcard .pg-top > b, #pg-note-body").forEach((b) => b.setAttribute("data-sh-nw", ""));
    // The note body is plain text: set as text, never as markup; an unsaved edit is never overwritten.
    const el = r.querySelector<HTMLElement>("#pg-note-body");
    const n = selRef.current;
    if (el && n) {
      el.style.whiteSpace = "pre-wrap";
      el.setAttribute("contenteditable", "plaintext-only");
      const waiting = dirty.current[n.id]?.body !== undefined;
      if (el.dataset.nid !== n.id) {
        el.textContent = dirty.current[n.id]?.body ?? n.body;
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
