import { LOW_STORAGE_WARN_BYTES, PHOTO_MAX_BYTES, PHOTO_STAGES, type PhotoStage, sniffPhotoType } from "@rooftec/domain";
import { type ChangeEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { api, ApiError } from "../lib/api";
import { registerServiceWorker, saveShell, type StorageState, storageState } from "../lib/offline";
import { getMeta, type LocalPhoto, listPhotos, savePhoto, setMeta } from "../lib/photo-store";
import { isMine, type Me, onUploadEvent, retryPhoto, sha256Hex, syncPhotos } from "../lib/uploader";

export function meta() {
  return [{ title: "Today · Rooftec crew" }];
}

interface Job {
  id: string;
  workType: string;
  address: string;
  city: string | null;
  point: { lat: number; lng: number } | null;
  sections: Array<{ id: string; name: string }>;
  stages: Array<{ stage: PhotoStage; label: string; synced: number }>;
}

interface Saved {
  jobs: Job[];
  savedAt: string;
}

const STAGES = Object.keys(PHOTO_STAGES) as PhotoStage[];
const STATE_WORD = { queued: "Queued", uploading: "Uploading", failed: "Failed", synced: "Synced" } as const;
const time = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");
const mb = (bytes: number) => `${Math.round(bytes / 1_000_000).toLocaleString()} MB`;

/**
 * The crew job view (T8, design draft #1's crew screen). Works offline after the morning pre-sync: the page
 * opens from the phone, photos are saved here first, and they upload on their own when a connection returns.
 * No prices and no customer contact details appear here (permissions.md; open item 3).
 */
export default function CrewPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [me, setMe] = useState<Me | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [photos, setPhotos] = useState<LocalPhoto[]>([]);
  const [online, setOnline] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [storage, setStorage] = useState<StorageState>({ persisted: null, free: null });
  const [shellSaved, setShellSaved] = useState(false);
  const [stage, setStage] = useState<PhotoStage>("before_work");
  const [section, setSection] = useState<string>("");
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    setPhotos(await listPhotos());
    setLastSync((await getMeta<string>("lastSync")) ?? null);
  }, []);

  // Who is signed in: from the server when online, else the last member seen on this phone.
  useEffect(() => {
    let live = true;
    setOnline(navigator.onLine);
    (async () => {
      const cachedMe = await getMeta<Me>("me");
      const cachedJobs = cachedMe ? await getMeta<Saved>(`jobs:${cachedMe.companyId}:${cachedMe.userId}`) : undefined;
      try {
        const fresh = await api<Me>("GET", "/api/me");
        if (!live) return;
        setMe(fresh);
        await setMeta("me", fresh);
        // The morning pre-sync: today's jobs onto the phone.
        const jobs = await api<Job[]>("GET", "/api/crew/jobs");
        const value = { jobs, savedAt: new Date().toISOString() };
        await setMeta(`jobs:${fresh.companyId}:${fresh.userId}`, value);
        if (live) setSaved(value);
      } catch (e) {
        if (!live) return;
        if (e instanceof ApiError && e.status === 401) {
          navigate(`/sign-in?next=${encodeURIComponent("/crew")}`, { replace: true });
          return;
        }
        if (e instanceof ApiError && e.status === 403) {
          setNotice("Your role has no crew jobs.");
          return;
        }
        // Offline, or the server is unreachable: work from what this phone saved.
        if (cachedMe) setMe(cachedMe);
        if (cachedJobs) setSaved(cachedJobs);
        if (!cachedMe) setNotice("Sign in once with a connection; after that this page works offline.");
      }
      await reload();
      const reg = await registerServiceWorker();
      if (reg && navigator.onLine) {
        await navigator.serviceWorker.ready;
        if (live) setShellSaved(await saveShell());
      } else if (live) {
        setShellSaved(Boolean(reg));
      }
      if (live) setStorage(await storageState());
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyed by the ids themselves, so refreshing the job list does not restart the upload loop.
  const jobKey = (saved?.jobs ?? []).map((j) => j.id).join(",");
  const jobIds = useMemo(() => new Set(jobKey ? jobKey.split(",") : []), [jobKey]);

  // After each upload run, refresh the server's counts per stage (online only; the saved list stays otherwise).
  const refreshJobs = useCallback(async (who: Me) => {
    try {
      const jobs = await api<Job[]>("GET", "/api/crew/jobs");
      const value = { jobs, savedAt: new Date().toISOString() };
      await setMeta(`jobs:${who.companyId}:${who.userId}`, value);
      setSaved(value);
    } catch {
      /* offline or signed out: keep what the phone saved */
    }
  }, []);

  // Upload whenever there is something to send and a connection: now, on reconnect, and every 30 seconds.
  useEffect(() => {
    if (!me) return;
    let uploadedSince = false;
    const off = onUploadEvent((e) => {
      if (e.kind === "signed_out") setSignedOut(true);
      if (e.kind === "changed") uploadedSince = true;
      if (e.kind === "done" && uploadedSince && navigator.onLine) {
        uploadedSince = false;
        void refreshJobs(me);
      }
      void reload();
    });
    const goOnline = () => {
      setOnline(true);
      void syncPhotos(me, jobIds);
    };
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    void syncPhotos(me, jobIds);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void syncPhotos(me, jobIds);
    }, 30_000);
    return () => {
      off();
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      window.clearInterval(timer);
    };
  }, [me, jobIds, reload, refreshJobs]);

  const jobs = saved?.jobs ?? [];
  const selectedId = params.get("job") ?? (jobs.length === 1 ? jobs[0]!.id : null);
  const job = jobs.find((j) => j.id === selectedId) ?? null;
  const mine = me ? photos.filter((p) => isMine(me, p)) : [];
  const forJob = job ? mine.filter((p) => p.projectId === job.id) : [];
  const counts = { synced: 0, uploading: 0, queued: 0, failed: 0 };
  for (const p of mine) counts[p.state] += 1;
  const waiting = counts.queued + counts.uploading + counts.failed;
  const lowStorage = storage.free !== null && storage.free < LOW_STORAGE_WARN_BYTES;

  const capture = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    if (!me || !job || files.length === 0) return;
    setBusy(true);
    setNotice(null);
    const refused: string[] = [];
    try {
      for (const file of files) {
        const original = await file.arrayBuffer();
        const mime = sniffPhotoType(new Uint8Array(original.slice(0, 12)));
        if (!mime) {
          refused.push(`${file.name}: not a photo Rooftec takes (JPEG, PNG, WebP or HEIC). Take it again with the camera.`);
          continue;
        }
        if (original.byteLength > PHOTO_MAX_BYTES) {
          refused.push(`${file.name}: larger than ${PHOTO_MAX_BYTES / 1_000_000} MB. Take it again at the camera's normal size.`);
          continue;
        }
        const photo: LocalPhoto = {
          id: crypto.randomUUID(),
          companyId: me.companyId,
          userId: me.userId,
          projectId: job.id,
          stage,
          sectionId: section || null,
          capturedAt: new Date(file.lastModified && file.lastModified <= Date.now() ? file.lastModified : Date.now()).toISOString(),
          mime,
          size: original.byteLength,
          sha256: await sha256Hex(original),
          name: file.name,
          state: "queued",
          sent: 0,
          error: null,
          syncedAt: null,
          thumb: await thumbnail(file),
        };
        try {
          await savePhoto(photo, original);
        } catch (err) {
          const full = err instanceof DOMException && err.name === "QuotaExceededError";
          refused.push(
            full
              ? `${file.name}: this phone is out of room for Rooftec, so the photo was not saved. Let the queued photos upload, then take it again.`
              : `${file.name}: the phone could not save it. Take it again.`,
          );
        }
      }
      // Ask the browser to keep Rooftec's storage (iPhone: home-screen install helps too).
      setStorage(await storageState(true));
    } finally {
      setBusy(false);
      if (refused.length) setNotice(refused.join(" "));
      await reload();
      void syncPhotos(me, jobIds);
    }
  };

  if (!me) {
    return (
      <CrewFrame online={online} waiting={0}>
        <main className="crew-main">
          {notice ? (
            <p className="error" role="alert">
              {notice}
            </p>
          ) : (
            <p className="loading" role="status">
              Opening today's jobs…
            </p>
          )}
        </main>
      </CrewFrame>
    );
  }

  // Shown on every view, so queued, failed and kept photos are always in sight (photo-contract.md item 2).
  const syncPanel = (
    <section className="panel" aria-labelledby="sync-h">
      <header>
        <div>
          <h2 id="sync-h">Photos on this phone</h2>
          <p>Every photo is saved here first, then uploads. Photos stay on this phone until a backup has them.</p>
        </div>
      </header>
      <div className="sync" data-testid="photo-counts">
        {(["synced", "uploading", "queued", "failed"] as const).map((s) => (
          <div key={s} className={`s-${s}`} data-testid={`count-${s}`}>
            <b>{counts[s]}</b>
            <span>{STATE_WORD[s]}</span>
          </div>
        ))}
      </div>
      <p className="sync-note">
        {shellSaved ? "This page opens offline on this phone. " : "Open this page once with a connection so it opens offline. "}
        {saved ? `Jobs saved at ${time(saved.savedAt)}. ` : ""}
        {lastSync ? `Last upload check ${time(lastSync)}.` : ""}
      </p>
      {lowStorage ? (
        <p className="error" role="status">
          Low storage: about {mb(storage.free!)} left for Rooftec on this phone. Let the photos upload before taking many more.
        </p>
      ) : null}
      {storage.persisted === false ? (
        <p className="hint muted">The browser may clear this page's storage when the phone runs low. Add Rooftec to the home screen to keep it.</p>
      ) : null}
      <div className="actions" style={{ justifyContent: "flex-start", marginTop: 12 }}>
        <button className="btn" type="button" onClick={() => void syncPhotos(me, jobIds)} disabled={!online}>
          Upload now
        </button>
      </div>
    </section>
  );
  // Photos for jobs no longer on this member's list (access ended, or the job closed): kept for recovery.
  const kept = mine.filter((p) => !jobIds.has(p.projectId));
  const keptPanel = kept.length ? (
    <section className="panel" aria-labelledby="kept-h">
      <header>
        <div>
          <h2 id="kept-h">Kept on this phone</h2>
          <p>Photos for jobs that are no longer on your list. They stay here until the Owner recovers them or a backup holds them.</p>
        </div>
      </header>
      <div className="shots">
        {kept.map((p) => (
          <Shot key={p.id} photo={p} onRetry={() => void retryPhoto(me, p.id, jobIds)} canRetry={online} />
        ))}
      </div>
    </section>
  ) : null;

  return (
    <CrewFrame online={online} waiting={waiting} me={me}>
      <main className="crew-main">
        {signedOut ? (
          <p className="error" role="alert">
            Your session ended. The photos stay on this phone. <Link to={`/sign-in?next=${encodeURIComponent("/crew")}`}>Sign in again</Link> to upload them.
          </p>
        ) : null}
        {notice ? (
          <p className="error" role="alert">
            {notice}
          </p>
        ) : null}
        {!job ? (
          <div className="crew-grid single">
            <section className="panel" aria-labelledby="jobs-h">
              <header>
                <div>
                  <h1 id="jobs-h" className="crew-h1">
                    Your jobs
                  </h1>
                  <p>{saved ? `Saved on this phone at ${time(saved.savedAt)}.` : "No jobs saved on this phone yet."}</p>
                </div>
              </header>
              {jobs.length ? (
                <nav aria-label="Jobs" className="stack" style={{ gap: 4 }}>
                  {jobs.map((j) => (
                    <button key={j.id} type="button" className="list-item" onClick={() => setParams({ job: j.id })}>
                      <b>{j.address}</b>
                      <span>{j.workType}</span>
                    </button>
                  ))}
                </nav>
              ) : (
                <div className="empty">
                  <b>No jobs assigned</b>
                  <span>The Owner assigns jobs. Pull this page down, or reopen it, once you have a connection.</span>
                </div>
              )}
            </section>
            {syncPanel}
            {keptPanel}
          </div>
        ) : (
          <div className={job.sections.length ? "crew-grid" : "crew-grid single"}>
            <div className="stack">
              <section className="job" aria-labelledby="job-h">
                <h1 id="job-h" className="crew-h1">
                  {job.address}
                </h1>
                <p className="muted">{[job.city, job.workType].filter(Boolean).join(" · ")}</p>
                {jobs.length > 1 ? (
                  <button className="btn text" type="button" onClick={() => setParams({})} style={{ paddingLeft: 0 }}>
                    All jobs ({jobs.length})
                  </button>
                ) : null}
              </section>
              {syncPanel}

              <section className="panel" aria-labelledby="req-h">
                <header>
                  <div>
                    <h2 id="req-h">Required photos</h2>
                    <p>Four stages for every job. Shoot each before it gets covered.</p>
                  </div>
                </header>
                {job.stages.map((s, i) => {
                  const shots = forJob.filter((p) => p.stage === s.stage);
                  return (
                    <div className="stage-block" key={s.stage} data-testid={`stage-${s.stage}`}>
                      <div className="stage-head">
                        <h3>
                          {i + 1}. {s.label}
                        </h3>
                        <span>
                          {s.synced} on the server{shots.length ? ` · ${shots.length} on this phone` : ""}
                        </span>
                      </div>
                      <button
                        className="btn stage-add"
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setStage(s.stage);
                          fileRef.current?.click();
                        }}
                      >
                        Add a photo: {s.label.split(",")[0]}
                      </button>
                      {shots.length ? (
                        <div className="shots">
                          {shots.map((p) => (
                            <Shot key={p.id} photo={p} onRetry={() => void retryPhoto(me, p.id, jobIds)} canRetry={online} />
                          ))}
                        </div>
                      ) : (
                        <p className="none-yet">No photos on this phone for this stage.</p>
                      )}
                    </div>
                  );
                })}
              </section>
              {keptPanel}
            </div>
            {job.sections.length ? (
              <aside className="stack" aria-label="Roof section">
                <section className="panel" aria-labelledby="next-h">
                  <header>
                    <div>
                      <h2 id="next-h">Roof section</h2>
                      <p>The next photos are filed under this section.</p>
                    </div>
                  </header>
                  <div className="field">
                    <label htmlFor="section">Section (optional)</label>
                    <select id="section" className="input" value={section} onChange={(e) => setSection(e.target.value)}>
                      <option value="">Whole roof</option>
                      {job.sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </section>
              </aside>
            ) : null}
          </div>
        )}
      </main>
      {job ? (
        <div className="shoot">
          <select className="input" aria-label="Stage for the next photo" value={stage} onChange={(e) => setStage(e.target.value as PhotoStage)}>
            {STAGES.map((s, i) => (
              <option key={s} value={s}>
                {i + 1}. {PHOTO_STAGES[s]}
              </option>
            ))}
          </select>
          <input
            ref={fileRef}
            id="take-photo"
            className="visually-hidden"
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => void capture(e)}
          />
          <button className="btn primary" type="button" onClick={() => fileRef.current?.click()} disabled={busy}>
            {busy ? "Saving…" : "Take photo"}
          </button>
        </div>
      ) : null}
    </CrewFrame>
  );
}

function CrewFrame({ online, waiting, me, children }: { online: boolean; waiting: number; me?: Me; children: ReactNode }) {
  const navigate = useNavigate();
  // Signing out leaves every photo on the phone: queued ones upload after the next sign-in, or the Owner recovers them.
  const signOut = async () => {
    await api("POST", "/api/auth/sign-out", {}).catch(() => undefined);
    navigate("/sign-in?next=%2Fcrew", { replace: true });
  };
  return (
    <div className="crew-app">
      <header className="crew-bar">
        <img src="/brand/rooftec-icon-light.svg" alt="Rooftec" width={32} height={32} />
        <span className="where">Today</span>
        <span className={`pill ${online ? "pos" : "warn"} net`} role="status" data-testid="net">
          {online ? "Online" : "Offline"} · {waiting} waiting
        </span>
        {me?.role === "owner_admin" ? (
          <Link className="btn text" to="/map">
            Office
          </Link>
        ) : null}
        {me && online ? (
          <button className="btn text" type="button" onClick={() => void signOut()}>
            Sign out
          </button>
        ) : null}
      </header>
      {children}
    </div>
  );
}

function Shot({ photo, onRetry, canRetry }: { photo: LocalPhoto; onRetry: () => void; canRetry: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!photo.thumb) return;
    const u = URL.createObjectURL(new Blob([photo.thumb], { type: "image/jpeg" }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [photo.thumb]);
  const pct = photo.size ? Math.floor((photo.sent / photo.size) * 100) : 0;
  const label = `${PHOTO_STAGES[photo.stage]}, ${time(photo.capturedAt)}`;
  return (
    <figure className="shot" data-testid="shot" data-state={photo.state} data-photo-id={photo.id}>
      {url ? <img src={url} alt={label} /> : <div className="shot-blank" role="img" aria-label={label} />}
      <div className="cap">
        <b>{photo.name || "Photo"}</b>
        <span>{time(photo.capturedAt)}</span>
      </div>
      <span className={`state ${photo.state}`}>
        {STATE_WORD[photo.state]}
        {photo.state === "uploading" ? ` ${pct}%` : ""}
        {photo.state === "synced" ? ", waiting for backup" : ""}
      </span>
      {photo.state === "uploading" ? (
        <div className="prog" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${label}`}>
          <i style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {photo.state === "failed" && photo.error ? (
        <>
          <p className="shot-error">
            {photo.error.message}
            {photo.error.next === "retry" ? " It tries again on its own." : ""}
          </p>
          <button className="btn retry" type="button" onClick={onRetry} disabled={!canRetry}>
            Retry
          </button>
        </>
      ) : null}
    </figure>
  );
}

/** A small JPEG preview (about 320 px), when the browser can decode the photo; null otherwise. */
async function thumbnail(file: File): Promise<ArrayBuffer | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 320 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.7));
    return blob ? await blob.arrayBuffer() : null;
  } catch {
    return null;
  }
}
