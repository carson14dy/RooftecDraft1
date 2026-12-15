import { LOW_STORAGE_WARN_BYTES, PHOTO_MAX_BYTES, PHOTO_STAGES, type PhotoStage, sniffPhotoType } from "@rooftec/domain";
import { type ChangeEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { Icon } from "../components/Icon";
import { api, ApiError } from "../lib/api";
import { coldLaunchHome, isColdCrewLaunch, markPhotosWaiting, ownerCrewHome, readLaunch } from "../lib/launch";
import { forgetLaunchHome, registerServiceWorker, saveShell, setLaunchHome, type StorageState, storageState } from "../lib/offline";
import { getMeta, type LocalPhoto, listPhotos, savePhoto, setMeta } from "../lib/photo-store";
import { forgetWho } from "../shell/old-words";
import { forgetChangedWords } from "../shell/words";
import { isMine, type Me, onUploadEvent, retryPhoto, sha256Hex, syncPhotos, uploadNow } from "../lib/uploader";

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
const STATE_WORD = {
  queued: "Queued",
  uploading: "Uploading",
  failed: "Failed",
  synced: "Synced",
} as const;
const time = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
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
  const [storage, setStorage] = useState<StorageState>({
    persisted: null,
    free: null,
  });
  const [shellSaved, setShellSaved] = useState(false);
  const [stage, setStage] = useState<PhotoStage>("before_work");
  const [section, setSection] = useState<string>("");
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    const all = await listPhotos();
    markPhotosWaiting(all.filter((p) => p.state !== "synced").length); // owner7: the server reads this before /crew draws
    setPhotos(all);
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
        // PWA landing fix: an old home-screen icon still opens /crew; a non-crew member goes to the front door.
        const home = coldLaunchHome({ ...readLaunch(), role: fresh.role });
        if (home) {
          await setLaunchHome(fresh.role); // not crew: clear any crew marker before leaving
          window.location.replace(home);
          return;
        }
        // Owner finish (2026-12-14): the crew phone is parked; the Owner goes to the office, never a dead end.
        // Photos kept on this phone (queued or failed) keep the page open so they upload under the Owner's sign-in.
        const unsent = fresh.role === "owner_admin" ? (await listPhotos()).filter((p) => p.state !== "synced").length : 0;
        const ownerHome = ownerCrewHome(fresh.role, new URLSearchParams(window.location.search).get("job"), unsent);
        if (ownerHome) {
          markPhotosWaiting(unsent); // unsent is 0 here: clears a stale cookie
          await setLaunchHome(fresh.role);
          window.location.replace(ownerHome);
          return;
        }
        await setLaunchHome(fresh.role);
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
          // Cold icon launch while signed out: plain sign-in, which lands by role (landingFor) once signed in.
          navigate(isColdCrewLaunch(readLaunch()) ? "/sign-in" : `/sign-in?next=${encodeURIComponent("/crew")}`, {
            replace: true,
          });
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
      <CrewFrame online={online} waiting={0} target="#sync" photosTarget="#sync">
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
    <section className="panel" id="sync" aria-labelledby="sync-h">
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
        <button className="btn" type="button" onClick={() => void uploadNow(me, jobIds)} disabled={!online}>
          <Icon name="refresh" size={20} />
          Upload now
        </button>
      </div>
    </section>
  );
  // Photos for jobs no longer on this member's list (access ended, or the job closed): kept for recovery.
  const kept = mine.filter((p) => !jobIds.has(p.projectId));
  const keptPanel = kept.length ? (
    <section className="panel" id="kept" aria-labelledby="kept-h">
      <header>
        <div>
          <h2 id="kept-h">Kept on this phone</h2>
          <p>Photos for jobs that are no longer on your list. They stay here until the Owner recovers them or a backup holds them.</p>
        </div>
      </header>
      <PhotoQueue photos={kept} onRetry={(id) => void retryPhoto(me, id, jobIds)} canRetry={online} />
    </section>
  ) : null;

  // The template's offline notice, in the app's words: the page opens offline once saved; uploads wait for a connection.
  const offlineNotice = (
    <div className="notice info" data-testid="offline-notice">
      <Icon name="info" size={24} />
      <p>
        {shellSaved ? "This page opens offline on this phone. " : "Open this page once with a connection so it opens offline. "}
        {online ? "Uploads resume when connected." : "You are offline: photos are queued on this device and upload when you are back online."}
      </p>
    </div>
  );

  // The job list: a card per job, the selected one in sand with a 4 px ochre bar. On a phone it stands alone until a job is picked.
  const jobList = (
    <section className={`panel crew-jobs${job ? " has-job" : ""}`} id="jobs" aria-labelledby="jobs-h">
      <header>
        <div>
          {job ? (
            <h2 id="jobs-h">Today's assigned jobs</h2>
          ) : (
            <h1 id="jobs-h" className="crew-h1">
              Your jobs
            </h1>
          )}
          <p>{saved ? `Saved on this phone at ${time(saved.savedAt)}.` : "No jobs saved on this phone yet."}</p>
        </div>
      </header>
      {jobs.length ? (
        <nav aria-label="Jobs" className="job-cards">
          {jobs.map((j) => (
            <button
              key={j.id}
              type="button"
              className={`job-card${j.id === job?.id ? " selected" : ""}`}
              aria-current={j.id === job?.id ? "true" : undefined}
              onClick={() => setParams({ job: j.id })}
            >
              <span className="icon-tile sm">
                <Icon name="house" size={22} />
              </span>
              <span className="job-card-text">
                <b data-sh-nw>{j.address}</b>
                <span>{j.workType}</span>
              </span>
              <Icon name="chevronRight" size={20} />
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
  );

  return (
    <CrewFrame online={online} waiting={waiting} me={me} target="#jobs" photosTarget={job ? "#photos" : kept.length ? "#kept" : "#sync"}>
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
            {offlineNotice}
            {jobList}
            {syncPanel}
            {keptPanel}
          </div>
        ) : (
          <div className="crew-grid has-job">
            {jobList}
            <div className="stack crew-detail">
              <section className="job panel" aria-labelledby="job-h">
                <span className="icon-tile">
                  <Icon name="house" size={24} />
                </span>
                <div className="job-text">
                  <h1 id="job-h" className="crew-h1" data-sh-nw>
                    {job.address}
                  </h1>
                  <p className="muted">
                    {job.city ? <span data-sh-nw>{job.city}</span> : null}
                    {job.city && job.workType ? " · " : ""}
                    {job.workType}
                  </p>
                </div>
                {jobs.length > 1 ? (
                  <button className="btn text all-jobs" type="button" onClick={() => setParams({})}>
                    All jobs ({jobs.length})
                  </button>
                ) : null}
              </section>
              {offlineNotice}

              {job.sections.length ? (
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
                        <option key={s.id} value={s.id} data-sh-nw>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </section>
              ) : null}

              <section className="panel" id="photos" aria-labelledby="req-h">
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
                          {s.synced} on the server
                          {shots.length ? ` · ${shots.length} on this phone` : ""}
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
                        <Icon name="image" size={20} />
                        Add a photo: {s.label.split(",")[0]}
                      </button>
                      {shots.length ? (
                        <PhotoQueue photos={shots} onRetry={(id) => void retryPhoto(me, id, jobIds)} canRetry={online} />
                      ) : (
                        <p className="none-yet">No photos on this phone for this stage.</p>
                      )}
                    </div>
                  );
                })}
              </section>
              {syncPanel}
              {keptPanel}
            </div>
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
            <Icon name="image" size={20} />
            {busy ? "Saving…" : "Capture photo"}
          </button>
        </div>
      ) : null}
    </CrewFrame>
  );
}

/**
 * The crew shell (template 19). From 860 px: a 256 px rail on the ivory ground (logo and four items) and a header with
 * the company name and a "Crew view" pill. Under 860 px: the crew bar (logo, online state, Sign out) and one column.
 * No money and no "+ Project" here (permissions.md: Crew sees no money).
 */
function CrewFrame({
  online,
  waiting,
  me,
  target,
  photosTarget,
  children,
}: {
  online: boolean;
  waiting: number;
  me?: Me;
  target: string;
  photosTarget: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const [company, setCompany] = useState<string | null>(null);
  // The company name comes only from the company record (never typed here); the last one read is kept for offline.
  useEffect(() => {
    let live = true;
    (async () => {
      const cached = await getMeta<string>("company").catch(() => undefined);
      if (live && cached) setCompany(cached);
      try {
        const c = await api<{ name: string }>("GET", "/api/company");
        if (!live || !c?.name) return;
        setCompany(c.name);
        await setMeta("company", c.name);
      } catch {
        /* no name shown when the read fails */
      }
    })();
    return () => {
      live = false;
    };
  }, [me?.userId]);
  // Signing out leaves every photo on the phone: queued ones upload after the next sign-in, or the Owner recovers them.
  const signOut = async () => {
    await api("POST", "/api/auth/sign-out", {}).catch(() => undefined);
    forgetChangedWords(); // the company's changed words and the saved language are not left for the next person (A39a)
    void forgetWho();
    await forgetLaunchHome();
    navigate("/sign-in?next=%2Fcrew", { replace: true });
  };
  const canSignOut = Boolean(me && online);
  return (
    <div className="crew-app" data-sh-words>
      <nav className="crew-rail" aria-label="Crew">
        <img className="crew-logo" src="/brand/rooftec-logo.png" alt="Rooftec" width={132} height={44} />
        <ul className="crew-rail-items">
          <li>
            <a className="rail-item" href={target}>
              <Icon name="folder" />
              <span>Assigned jobs</span>
            </a>
          </li>
          <li>
            <a className="rail-item" href={photosTarget}>
              <Icon name="image" />
              <span>Photos</span>
            </a>
          </li>
          <li>
            <a className="rail-item" href="#sync">
              <Icon name="refresh" />
              <span>Sync status</span>
            </a>
          </li>
          {canSignOut ? (
            <li>
              <button className="rail-item" type="button" onClick={() => void signOut()}>
                <Icon name="export" />
                <span>Sign out</span>
              </button>
            </li>
          ) : null}
        </ul>
      </nav>
      <div className="crew-frame">
        <header className="crew-bar">
          <img src="/brand/rooftec-logo.png" alt="Rooftec" width={88} height={36} />
          <span className="where">Today</span>
          <div className="crew-head-text">
            {company ? <p className="crew-company" data-sh-nw>{company}</p> : null}
            <span className="pill accent crew-pill">
              <Icon name="user" size={20} />
              Crew view
            </span>
          </div>
          <span className={`pill ${online ? "pos" : "warn"} net`} role="status" data-testid="net">
            {online ? "Online" : "Offline"} · {waiting} waiting
          </span>
          {me?.role === "owner_admin" ? (
            <Link className="btn text office" to="/pipeline">
              Office
            </Link>
          ) : null}
          {canSignOut ? (
            <button className="btn text bar-signout" type="button" onClick={() => void signOut()}>
              Sign out
            </button>
          ) : null}
        </header>
        {children}
      </div>
    </div>
  );
}

/** The photo queue (template 19): a table of filename and state, a list on a phone. One row per photo. */
function PhotoQueue({ photos, onRetry, canRetry }: { photos: LocalPhoto[]; onRetry: (id: string) => void; canRetry: boolean }) {
  return (
    <table className="queue">
      <thead>
        <tr>
          <th scope="col">Photo</th>
          <th scope="col">Status</th>
        </tr>
      </thead>
      <tbody>
        {photos.map((p) => (
          <Shot key={p.id} photo={p} onRetry={() => onRetry(p.id)} canRetry={canRetry} />
        ))}
      </tbody>
    </table>
  );
}

const STATE_PILL = {
  queued: "",
  uploading: "accent",
  failed: "neg",
  synced: "pos",
} as const;
const STATE_ICON = {
  queued: "refresh",
  uploading: "loader",
  failed: "alert",
  synced: "check",
} as const;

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
    <tr className="shot" data-testid="shot" data-state={photo.state} data-photo-id={photo.id}>
      <td>
        <div className="shot-file">
          {url ? <img src={url} alt={label} /> : <div className="shot-blank" role="img" aria-label={label} />}
          <div className="cap">
            <b data-sh-nw={photo.name ? "" : undefined}>{photo.name || "Photo"}</b>
            <span>
              {PHOTO_STAGES[photo.stage]} · {time(photo.capturedAt)}
            </span>
          </div>
        </div>
      </td>
      <td>
        <div className="shot-state">
          <span className={`pill state ${STATE_PILL[photo.state]} ${photo.state}`.replace(/\s+/g, " ")}>
            <Icon name={STATE_ICON[photo.state]} size={16} />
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
        </div>
      </td>
    </tr>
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
