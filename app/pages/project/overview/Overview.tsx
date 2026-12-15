// The Overview page (A28): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Survey2-Project.tsx)
// drawn from the page bag (./bag.ts) on the job's data (./data.ts). The shell's own values come from the office layout's bag (Outlet context).
// What the person does here (attach a model, add a file, export, retire) calls the real routes; the dialogs that have no live sheet yet are drawn
// by this page (the file sheet by the generated PageAfter, Retire job… by app/shell/ProjectFrame.tsx).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router";

import type { PhotoStage } from "@rooftec/domain";

import { api } from "../../../lib/api";
import { queuePhoto } from "../../../lib/photo-capture";
import { listPhotos } from "../../../lib/photo-store";
import { type Me, syncPhotos } from "../../../lib/uploader";
import type { MemberRole } from "../../../lib/viewer";
import { menuKey } from "../../../kit/Menu";
import { syncModal, trapTab } from "../../../kit/Sheet";
import { useOnline } from "../../../shell/hooks";
import { RetireDialog, type RetireResult } from "../../../shell/ProjectFrame";
import { Page, PageAfter } from "../../../ui/generated/_pages/Survey2-Project";
import type { Bag } from "../../../ui/runtime";
import { type Actions, fileKindOf, NO_UI, overviewBag, RETIRE_REASONS, type Tab, type UiState } from "./bag";
import { addJobFile, attachModel, exportJob, type JobHead, retireJob, useOverviewData } from "./data";
import { t, tp } from "./words";
import { StatusLine } from "../../../ui/StatusLine";

export function Overview({ office, jobId, userId, companyId, role, timeZone, openLogCall }: { office: Bag; jobId: string; userId: string; companyId?: string; role: MemberRole; timeZone?: string; openLogCall?: (jobId: string, after: () => void) => void }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const tab: Tab = params.get("tab") === "photos" ? "photos" : params.get("tab") === "history" ? "history" : "summary";
  const { data, reload } = useOverviewData(jobId, { userId, role });
  const online = useOnline();
  // The clock is read only after mount: the server and the first client render have none, so a minute rolling over between them cannot break
  // hydration (the due chip's overdue mark is the one text that reads it).
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  // The sheets (the file sheet, Retire job…) are modal: while one is open the app behind it is inert (app/kit/Sheet.ts), so they are drawn on the body, beside the app, as the shell's own sheets are.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  const [ui, setUi] = useState<UiState>(NO_UI);
  const [retiring, setRetiring] = useState(false);
  const picked = useRef<File | null>(null);
  const patch = useCallback((p: Partial<UiState>) => setUi((u) => ({ ...u, ...p })), []);
  const say = useCallback((status: string) => setUi((u) => ({ ...u, status })), []);

  const head = typeof data.head === "string" ? null : data.head;

  const act: Actions = useMemo(
    () => ({
      go: (href) => navigate(href),
      patch,
      toggleMore: () => setUi((u) => ({ ...u, moreOpen: !u.moreOpen })),
      openRetire: () => {
        setUi((u) => ({ ...u, moreOpen: false }));
        setRetiring(true);
      },
      importStudio: () => {
        setUi((u) => ({ ...u, moreOpen: false }));
        navigate(`/projects/${jobId}/studio-import`);
      },
      exportJob: () => {
        setUi((u) => ({ ...u, moreOpen: false }));
        say(t("Preparing the export…"));
        void exportJob(jobId, fetch).then((r) => {
          if (!r.ok) return say(r.message);
          const url = URL.createObjectURL(r.blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = r.name;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 10_000);
          say(t("The export was saved."));
        });
      },
      openFile: () => {
        picked.current = null;
        setUi((u) => ({ ...u, fileOpen: true, fileForm: NO_UI.fileForm }));
      },
      closePop: () => setUi((u) => ({ ...u, fileOpen: false, moreOpen: false })),
      pickFile: (f) => {
        picked.current = f;
        setUi((u) => ({ ...u, fileForm: { ...u.fileForm, name: f ? f.name : "", err: "" } }));
      },
      saveFile: () => {
        const f = picked.current;
        if (!f) return setUi((u) => ({ ...u, fileForm: { ...u.fileForm, err: t("Choose a file first.") } }));
        const kind = fileKindOf(ui.fileForm.kind);
        void addJobFile(f, kind, jobId, fetch).then((r) => {
          if (!r.ok) return setUi((u) => ({ ...u, fileForm: { ...u.fileForm, err: r.message } }));
          setUi((u) => ({ ...u, fileOpen: false, status: tp("The file {1} was added.", f.name) }));
          reload();
        });
      },
      attachModel: (f) => {
        if (!f) return;
        say(t("Attaching the model file…"));
        void attachModel(f, jobId, fetch).then((r) => {
          if (!r.ok) return say(r.message);
          say(t("Model file attached."));
          reload();
        });
      },
      // Add photos (Carson, 2026-12-14; this revises A28 round 1's "not wired" reading, which held the page back because a browser-picked file carries only its
      // modified time). The capture time rule stays the crew phone's: the file's modified time (app/lib/photo-capture.ts). Each file is saved on this device first,
      // then the crew phone's uploader sends it (chunks or upload link, whichever store the server uses). The /crew redirect for the Owner is unchanged.
      addPhotos: (files, stage) => {
        if (!companyId || files.length === 0) return;
        const me: Me = { userId, companyId, role };
        say(t("Adding photos…"));
        void (async () => {
          const refused: string[] = [];
          const ids: string[] = [];
          for (const file of files) {
            const q = await queuePhoto(file, { me, projectId: jobId, stage: stage as PhotoStage });
            if (q.ok) ids.push(q.photo.id);
            else refused.push(q.message);
          }
          // A second run picks up a photo a run already in flight did not see.
          for (let run = 0; run < 2; run++) {
            await syncPhotos(me).catch(() => undefined);
            const left = (await listPhotos()).filter((p) => ids.includes(p.id) && p.state !== "synced");
            if (left.length === 0) break;
          }
          const mine = (await listPhotos()).filter((p) => ids.includes(p.id));
          const failed = mine.filter((p) => p.state !== "synced");
          const sent = mine.length - failed.length;
          const why = [...refused, ...failed.map((p) => `${p.name}: ${p.error?.message ?? t("It could not be uploaded yet. It stays on this device and uploads when it can.")}`)];
          say(why.length ? why.join(" ") : sent === 1 ? t("1 photo was added.") : tp("{1} photos were added.", sent));
          if (sent > 0) reload();
        })();
      },
      viewPhoto: (id) => void window.open(`/api/photos/${id}/original`, "_blank", "noopener"),
      openModel: () => void window.open(`/api/projects/${jobId}/model-file/content`, "_blank", "noopener"),
      retry: reload,
      logCall: openLogCall ? () => openLogCall(jobId, reload) : undefined,
      menuKey: (e) => menuKey(e, () => setUi((u) => ({ ...u, moreOpen: false }))),
    }),
    [jobId, navigate, patch, reload, say, ui.fileForm.kind, openLogCall, companyId, userId, role],
  );

  const v = useMemo(() => overviewBag({ jobId, role, userId, timeZone, tab, data, now, offline: !online, ui, act, office }), [jobId, role, userId, timeZone, tab, data, now, online, ui, act, office]);

  // The More menu: focus on its first item when it opens; Escape or a press outside closes it and gives focus back to its button.
  const wasMore = useRef(false);
  useEffect(() => {
    if (ui.moreOpen) {
      document.querySelector<HTMLElement>("#kit-more-m [role^='menuitem']")?.focus();
      const away = (e: MouseEvent) => {
        if (!(e.target as Element | null)?.closest?.(".kit-morew")) patch({ moreOpen: false });
      };
      document.addEventListener("mousedown", away);
      wasMore.current = true;
      return () => document.removeEventListener("mousedown", away);
    }
    if (wasMore.current) {
      wasMore.current = false;
      document.getElementById("kit-more-b")?.focus();
    }
    return undefined;
  }, [ui.moreOpen, patch]);
  // The file sheet is modal: Tab stays inside, the page behind is inert, Escape closes it.
  useEffect(() => {
    if (!ui.fileOpen) return undefined;
    syncModal(false);
    document.getElementById("pg-file-h")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") patch({ fileOpen: false });
      else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      setTimeout(() => syncModal(false), 0);
    };
  }, [ui.fileOpen, patch]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ui.moreOpen) patch({ moreOpen: false });
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [ui.moreOpen, patch]);

  const retire = async (reason: string, revision: number): Promise<RetireResult> => {
    const r = await retireJob(jobId, reason, revision, fetch);
    if (r.ok) return { kind: "ok" };
    if (r.status === 409 && r.code === "stale_revision") return { kind: "stale", changedBy: r.details?.changedBy ?? null, changedAt: r.details?.changedAt ?? null };
    return { kind: "refused", message: r.message };
  };
  const latest = async (): Promise<number | null> => {
    try {
      return (await api<JobHead>("GET", `/api/projects/${jobId}`)).revision;
    } catch {
      return null;
    }
  };

  const loading = data.head === "loading" || data.overview === "loading";
  return (
    <div data-sh-words style={{ display: "contents" }}>
      {loading ? (
        <p className="kit-p" role="status">
          {t("Loading the job…")}
        </p>
      ) : null}
      <StatusLine text={ui.status} />
      {Page(v)}
      {host
        ? createPortal(
            <>
              {PageAfter(v)}
              {retiring && head ? (
                <RetireDialog
                  jobNumber={head.jobNumber}
                  reasons={RETIRE_REASONS}
                  revision={head.revision}
                  timeZone={timeZone}
                  retire={retire}
                  latest={latest}
                  onClose={() => {
                    setRetiring(false);
                    document.getElementById("kit-more-b")?.focus();
                  }}
                  onDone={() => {
                    setRetiring(false);
                    say(t("The job was retired."));
                    reload();
                    setTimeout(() => document.getElementById("kit-fr-h1")?.focus(), 0);
                  }}
                />
              ) : null}
            </>,
            host,
          )
        : null}
    </div>
  );
}
