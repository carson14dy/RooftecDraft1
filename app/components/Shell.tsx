import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { api, ApiError } from "../lib/api";
import { ExportRecords } from "./ExportRecords";
import { Icon, type IconName } from "./Icon";
import { plannedItem } from "./Planned";
import { StatePanel } from "./StatePanel";
import type { RoleKey } from "../lib/people";
import { forgetLaunchHome } from "../lib/offline";
import { forgetWho } from "../shell/old-words";
import { forgetChangedWords } from "../shell/words";
import { useSessionWatch } from "../shell/session-watch";

export interface Me {
  userId: string;
  companyId: string;
  role: RoleKey;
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
  /** Only the Owner/Admin opens it (the server's project.read); for anyone else it is a muted line with its reason. */
  ownerOnly?: boolean;
}

/** The Planned page reached from inside the Settings hub marks that section current. (The project hub's Planned pages redirect to the Pipeline since A51 step 1.) */
const SETTINGS_PLANNED = new Set(["/planned/team"]);

const plannedEntry = (key: "aerial"): NavEntry => {
  const p = plannedItem(key)!;
  return { key, to: `/planned/${key}`, label: p.label, icon: p.icon, planned: true, current: (path) => path === `/planned/${key}` };
};

/**
 * The office sidebar from Carson's templates (design draft 1, Cream; template-route-map.md "The sidebar"): nine items
 * in his order. Pipeline, Maps and Settings are live; the six not built are muted with a "Planned" chip and lead to
 * one honest page naming the task behind them. Pricebook lives under Settings; the crew page is not an office item.
 */
export const NAV: readonly NavEntry[] = [
  // A25a: the Dashboard is the live front page at /.
  { key: "dashboard", to: "/", label: "Dashboard", icon: "house", planned: false, current: (p) => p === "/" },
  {
    key: "pipeline",
    to: "/pipeline",
    label: "Pipeline",
    icon: "kanban",
    planned: false,
    ownerOnly: true,
    current: (p) => p === "/pipeline" || p.startsWith("/projects/") || p === "/projects",
  },
  { key: "maps", to: "/maps", label: "Maps", icon: "map", planned: false, current: (p) => p === "/maps" || p === "/map" || p.startsWith("/properties/") },
  // A23: Calendar and Planner are the live Tools page (Calendar, Notes, Tasks, Activity, Website).
  { key: "tools", to: "/tools", label: "Tools", icon: "calendar", planned: false, current: (p) => p === "/tools" || p.startsWith("/tools/") },
  plannedEntry("aerial"),
  // A47 (moved here in A51 step 1): Documents is the live Index's Documents tab. /index is drawn in the office frame, so this sidebar never marks it current there.
  { key: "documents", to: "/index#tab=documents", label: "Documents", icon: plannedItem("documents")!.icon, planned: false, current: (p) => p === "/index" },
  // A48b: Reports is the live page; Productivity was its Planned predecessor.
  { key: "reports", to: "/reports", label: "Reports", icon: "bars", planned: false, current: (p) => p === "/reports" },
  { key: "settings", to: "/settings", label: "Settings", icon: "gear", planned: false, current: (p) => p === "/settings" || p === "/pricebook" || p.startsWith("/pricebook/") || SETTINGS_PLANNED.has(p) },
];

const ROLE_NAME: Record<Me["role"], string> = { owner_admin: "Owner/Admin", project_manager: "Project manager", estimator: "Estimator", general_contractor: "General contractor", crew: "Crew" };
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
  const navigate = useNavigate();
  const location = useLocation();
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  // Another tab signing in as someone else changes the cookie under this page: reload when focus returns.
  useSessionWatch(me?.userId, me?.companyId);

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
  // The page column is inert while the sheet is open (F2), so the menu button takes focus only once the sheet has
  // closed and the column is live again: the effect below runs after that render.
  const refocusMenu = useRef(false);
  const closeSheet = useCallback((refocus: boolean) => {
    refocusMenu.current = refocus;
    setOpen(false);
  }, []);
  useEffect(() => {
    if (open || !refocusMenu.current) return;
    refocusMenu.current = false;
    menuButton.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSheet(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, closeSheet]);

  const signOut = async () => {
    await api("POST", "/api/auth/sign-out", {}).catch(() => undefined);
    forgetChangedWords(); // the company's changed words and the saved language are not left for the next person (A39a)
    void forgetWho();
    await forgetLaunchHome();
    navigate("/sign-in", { replace: true });
  };

  const path = location.pathname;
  const isOwner = me?.role === "owner_admin";
  // "+ Project" is on every old office page except the pricebook (template 18), and only for the Owner/Admin: starting a
  // project is theirs, so nobody else is shown a control that can only refuse (F6). A29: it opens the New lead sheet (P-15)
  // of the office layout, through /pipeline?new=lead (the old shell has no office context).
  const showNewProject = isOwner && path !== "/pricebook";
  const backupNote = backup && backup.level !== "ok" ? backup : null;
  const newProject = (
    <Link className="btn primary new-project" to="/pipeline?new=lead" aria-label="+ Project" onClick={() => closeSheet(false)}>
      <Icon name="plus" size={20} />
      <span>Project</span>
    </Link>
  );

  return (
    <div className={`app${collapsed ? " collapsed" : ""}`} data-sh-words>
      <nav className={`sidebar${open ? " open" : ""}`} id="sidebar" aria-label="Main">
        <div className="side-top">
          <Link className="brand" to={me && !isOwner ? "/maps" : "/pipeline"} aria-label="Rooftec home" onClick={() => closeSheet(false)}>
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
            // Until the session is known, and for the Owner/Admin, every live item is a link. For the Estimator the
            // Pipeline is a muted line that says whose it is, not a link into a refusal (F1).
            if (n.ownerOnly && me && !isOwner) {
              return (
                <li key={n.key}>
                  <span
                    className="nav-item planned owner-only"
                    aria-current={current ? "page" : undefined}
                    data-nav={n.key}
                    title={collapsed ? `${n.label} (Owner/Admin only)` : undefined}
                  >
                    <Icon name={n.icon} />
                    <span className="nav-label">{n.label}</span>
                    <span className="chip planned-chip">Owner/Admin</span>
                  </span>
                </li>
              );
            }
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
          <details className="account sheet-only">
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
              <ExportRecords variant="nav" collapsed={collapsed} />
            </>
          ) : null}
          <button className="nav-item" type="button" onClick={signOut} title={collapsed ? "Sign out" : undefined}>
            <Icon name="signOut" />
            <span className="nav-label">Sign out</span>
          </button>
        </div>
      </nav>
      {/* While the phone sheet is open it covers the page, so the page is inert: Tab stays in the sheet (F2). */}
      <div className="col" role="region" aria-label={where} inert={open || undefined}>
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
            <b className="company-name" data-sh-nw>{company}</b>
            <span className="where">{where}</span>
          </span>
        </header>
        <header className="app-head">
          <p className="company" data-sh-nw>{company}</p>
          <div className="head-actions">
            {showNewProject ? newProject : null}
            {/* The account chip (templates 2-27): /api/me carries no name, so it shows the role, not initials. */}
            <details className="account-chip">
              <summary aria-label={`Account, ${me ? ROLE_NAME[me.role] : "loading"}`}>
                <Icon name="user" size={20} />
                <span>{me ? ROLE_NAME[me.role] : "…"}</span>
                <Icon name="chevronDown" size={16} />
              </summary>
              <div className="account-menu">
                <small>Signed in as</small>
                <b>{me ? ROLE_NAME[me.role] : "…"}</b>
                <button className="btn" type="button" onClick={signOut}>
                  <Icon name="signOut" size={20} />
                  Sign out
                </button>
              </div>
            </details>
          </div>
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
