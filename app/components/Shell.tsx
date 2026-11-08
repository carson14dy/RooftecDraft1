import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { api, ApiError } from "../lib/api";
import { Icon, type IconName } from "./Icon";
import { PLANNED_NAV, plannedItem } from "./Planned";
import { StatePanel } from "./StatePanel";

export interface Me {
  userId: string;
  companyId: string;
  role: "owner_admin" | "estimator" | "crew";
  /** An Estimator's explicit permissions (D8); always false for anyone else. */
  internalCostGrant?: boolean;
  historyConfirmGrant?: boolean;
}

interface NavEntry {
  key: string;
  to: string;
  label: string;
  icon: IconName;
  planned: boolean;
  current: (path: string) => boolean;
}

const plannedEntry = (key: (typeof PLANNED_NAV)[number]): NavEntry => {
  const p = plannedItem(key)!;
  return { key, to: `/planned/${key}`, label: p.label, icon: p.icon, planned: true, current: (path) => path === `/planned/${key}` || (key === "dashboard" && path === "/") };
};

/**
 * The office sidebar from Carson's templates (design draft 1, Cream; template-route-map.md "The sidebar"): nine items
 * in his order. Pipeline, Maps and Settings are live; the six not built are muted with a "Planned" chip and lead to
 * one honest page naming the task behind them. Pricebook lives under Settings; the crew page is not an office item.
 */
export const NAV: readonly NavEntry[] = [
  plannedEntry("dashboard"),
  { key: "pipeline", to: "/pipeline", label: "Pipeline", icon: "kanban", planned: false, current: (p) => p === "/pipeline" || p.startsWith("/projects/") || p === "/projects" },
  { key: "maps", to: "/map", label: "Maps", icon: "map", planned: false, current: (p) => p === "/map" || p.startsWith("/properties/") },
  plannedEntry("calendar"),
  plannedEntry("planner"),
  plannedEntry("aerial"),
  plannedEntry("documents"),
  plannedEntry("productivity"),
  { key: "settings", to: "/settings", label: "Settings", icon: "gear", planned: false, current: (p) => p === "/settings" || p === "/pricebook" || p.startsWith("/pricebook/") },
];

const ROLE_NAME: Record<Me["role"], string> = { owner_admin: "Owner/Admin", estimator: "Estimator", crew: "Crew" };
const COLLAPSED_KEY = "rooftec.nav.collapsed";

/** The remembered sidebar state: per browser, and the page works the same when storage is unavailable. */
function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}
function writeCollapsed(value: boolean) {
  try {
    if (value) window.localStorage.setItem(COLLAPSED_KEY, "1");
    else window.localStorage.removeItem(COLLAPSED_KEY);
  } catch {
    // Storage blocked (private window, cleared site data): the choice lasts until the page reloads.
  }
}

/**
 * The office shell: the sidebar on the ivory ground, the header with the company name (from the company record, never
 * typed into the code) and "+ Project", folding into a top bar and a sheet on a phone. It checks the session once,
 * sends a signed-out visitor to sign in and a Crew member to the crew page. `where` is the page's accessible name.
 */
export function Shell({ where, children }: { where: string; children: (me: Me) => ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [company, setCompany] = useState<string>("");
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [backup, setBackup] = useState<{ level: "ok" | "warn" | "alert"; message: string } | null>(null);
  const [exportPlan, setExportPlan] = useState<{ asOf: string; parts: number } | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let live = true;
    api<Me>("GET", "/api/me")
      .then(async (m) => {
        if (!live) return;
        // Crew work from the phone page; the office screens are not theirs (permissions.md).
        if (m.role === "crew") {
          navigate("/crew", { replace: true });
          return;
        }
        setMe(m);
        const c = await api<{ name: string }>("GET", "/api/company").catch(() => null);
        if (live && c) setCompany(c.name);
        // Owner/Admin hears about backups that failed, are overdue or have no offsite copy (A11/S45).
        if (m.role === "owner_admin") {
          const b = await api<{ notice: { level: "ok" | "warn" | "alert"; message: string } }>("GET", "/api/system/backups").catch(() => null);
          if (live && b) setBackup(b.notice);
        }
      })
      .catch((e) => {
        if (live && e instanceof ApiError && e.status === 401) {
          navigate(`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
        }
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The collapsed rail is remembered per browser; read after the first render, so the server and the browser agree.
  useEffect(() => setCollapsed(readCollapsed()), []);
  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    writeCollapsed(next);
  };

  // The phone sheet closes on a new page, on Escape and on any link in it; focus goes back to the menu button.
  useEffect(() => setOpen(false), [location.pathname]);
  const closeSheet = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) menuButton.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSheet(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, closeSheet]);

  // The export is planned when the Owner asks for it, so it holds every photo synced up to that moment. One part
  // downloads at once; more parts (4 GB each) get one button each, all pinned to that same plan.
  const exportForm = useRef<HTMLFormElement>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const startExport = async () => {
    setExportError(null);
    const x = await api<{ asOf: string; parts: number }>("GET", "/api/exports/parts").catch(() => null);
    if (!x) {
      setExportError("The export could not be planned. Try again.");
      return;
    }
    setExportPlan(x);
    if (x.parts === 1 && exportForm.current) {
      exportForm.current.action = `/api/exports?${new URLSearchParams({ part: "1", asOf: x.asOf }).toString()}`;
      exportForm.current.submit();
    }
  };

  const signOut = async () => {
    await api("POST", "/api/auth/sign-out", {}).catch(() => undefined);
    navigate("/sign-in", { replace: true });
  };

  const path = location.pathname;
  // "+ Project" is on every office page except the pricebook (template 18) and the new-project page itself.
  const showNewProject = !(path === "/pricebook" || path === "/projects/new");
  const backupNote = backup && backup.level !== "ok" ? backup : null;
  const newProject = (
    <Link className="btn primary new-project" to="/projects/new" aria-label="+ Project" onClick={() => closeSheet(false)}>
      <Icon name="plus" size={20} />
      <span>Project</span>
    </Link>
  );

  return (
    <div className={`app${collapsed ? " collapsed" : ""}`}>
      <nav className={`sidebar${open ? " open" : ""}`} id="sidebar" aria-label="Main">
        <div className="side-top">
          <Link className="brand" to="/pipeline" aria-label="Rooftec home" onClick={() => closeSheet(false)}>
            <img className="brand-full" src="/brand/rooftec-logo.png" alt="Rooftec" width={108} height={44} />
            <img className="brand-mark" src="/brand/icon-192.png" alt="Rooftec" width={40} height={40} />
          </Link>
          <button
            className="collapse-btn"
            type="button"
            aria-label={collapsed ? "Show navigation" : "Hide navigation"}
            aria-expanded={!collapsed}
            aria-controls="nav-items"
            data-tip={collapsed ? "Show navigation" : "Hide navigation"}
            onClick={toggleCollapsed}
          >
            <span className="collapse-box">
              <Icon name={collapsed ? "chevronRight" : "chevronLeft"} size={20} />
            </span>
          </button>
          <button className="icon-btn plain sheet-close" type="button" aria-label="Close menu" ref={closeButton} onClick={() => closeSheet(true)}>
            <Icon name="close" />
          </button>
        </div>
        {showNewProject ? <div className="sheet-only sheet-action">{newProject}</div> : null}
        <ul className="nav-items" id="nav-items">
          {NAV.map((n) => {
            const current = n.current(path);
            return (
              <li key={n.key}>
                <Link
                  className={`nav-item${n.planned ? " planned" : ""}`}
                  to={n.to}
                  aria-current={current ? "page" : undefined}
                  data-nav={n.key}
                  title={collapsed ? (n.planned ? `${n.label} (Planned)` : n.label) : undefined}
                  onClick={() => closeSheet(false)}
                >
                  <Icon name={n.icon} />
                  <span className="nav-label">{n.label}</span>
                  {n.planned ? <span className="chip planned-chip">Planned</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
        {backupNote ? (
          <div className={`backup-note ${backupNote.level} side-note`} role="status" data-testid="backup-note">
            <b>Backups</b>
            <span>{backupNote.message}</span>
          </div>
        ) : null}
        <div className="bottom">
          <details className="account">
            <summary className="nav-item" title={collapsed ? "Account" : undefined}>
              <Icon name="user" />
              <span className="nav-label">Account</span>
            </summary>
            <div className="account-menu">
              <small>Signed in as</small>
              <b>{me ? ROLE_NAME[me.role] : "…"}</b>
            </div>
          </details>
          {me?.role === "owner_admin" ? (
            <>
              {/* Plain form posts: the browser streams each zip to disk, however large the photos make it. */}
              <form ref={exportForm} method="post" action="/api/exports" hidden />
              <button className="nav-item" type="button" onClick={() => void startExport()} title={collapsed ? "Export records and photos" : undefined}>
                <Icon name="export" />
                <span className="nav-label">Export records and photos</span>
              </button>
              {exportPlan && exportPlan.parts > 1
                ? Array.from({ length: exportPlan.parts }, (_, i) => (
                    <form key={`${exportPlan.asOf}-${i}`} method="post" action={`/api/exports?${new URLSearchParams({ part: String(i + 1), asOf: exportPlan.asOf }).toString()}`}>
                      <button className="nav-item" type="submit">
                        <Icon name="export" />
                        <span className="nav-label">
                          Download part {i + 1} of {exportPlan.parts}
                        </span>
                      </button>
                    </form>
                  ))
                : null}
              {exportError ? (
                <p className="hint export-error" role="alert">
                  {exportError}
                </p>
              ) : null}
            </>
          ) : null}
          <button className="nav-item" type="button" onClick={signOut} title={collapsed ? "Sign out" : undefined}>
            <Icon name="signOut" />
            <span className="nav-label">Sign out</span>
          </button>
        </div>
      </nav>
      <div className="col" role="region" aria-label={where}>
        <header className="topbar" id="topbar">
          <button
            className="icon-btn plain"
            type="button"
            aria-label="Open menu"
            aria-controls="sidebar"
            aria-expanded={open}
            ref={menuButton}
            onClick={() => setOpen(!open)}
          >
            <Icon name="menu" />
          </button>
          <img src="/brand/rooftec-logo.png" alt="" width={78} height={32} />
          <span className="topbar-text">
            <b className="company-name">{company}</b>
            <span className="where">{where}</span>
          </span>
        </header>
        <header className="app-head">
          <p className="company">{company}</p>
          {showNewProject ? newProject : null}
        </header>
        {backupNote ? (
          // On a phone, or with the rail collapsed, the sidebar's notice is out of sight, so it also shows here.
          <div className={`backup-note ${backupNote.level} phone-only`} role="status" data-testid="backup-note-phone">
            <b>Backups</b>
            <span>{backupNote.message}</span>
          </div>
        ) : null}
        {me ? (
          children(me)
        ) : (
          <main className="canvas">
            <StatePanel kind="loading" />
          </main>
        )}
      </div>
    </div>
  );
}
