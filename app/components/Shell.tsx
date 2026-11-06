import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { api, ApiError } from "../lib/api";

export interface Me {
  userId: string;
  companyId: string;
  role: "owner_admin" | "estimator" | "crew";
  /** An Estimator's explicit permissions (D8); always false for anyone else. */
  internalCostGrant?: boolean;
  historyConfirmGrant?: boolean;
}

/**
 * The office shell from design draft #1: the labelled sidebar on the page ground, folding into a top bar on a
 * phone. It checks the session once and sends a signed-out visitor to sign in.
 */
export function Shell({ where, children }: { where: string; children: (me: Me) => ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [company, setCompany] = useState<string>("");
  const [open, setOpen] = useState(false);
  const [backup, setBackup] = useState<{ level: "ok" | "warn" | "alert"; message: string } | null>(null);
  const [exportPlan, setExportPlan] = useState<{ asOf: string; parts: number } | null>(null);
  const navigate = useNavigate();
  const location = useLocation();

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

  // Owner/Admin and the Estimator reach the office screens; an Estimator sees the pricebook's states, not prices.
  const nav = [
    { to: "/map", label: "Map and properties" },
    { to: "/pricebook", label: "Pricebook" },
    { to: "/crew", label: "Crew view" },
  ];
  return (
    <div className="app">
      <nav className={`sidebar${open ? " open" : ""}`} id="sidebar" aria-label="Main">
        <Link className="brand" to="/map" aria-label="Rooftec home">
          <img src="/brand/rooftec-logo.png" alt="Rooftec" width={108} height={44} />
        </Link>
        <div className="scope" aria-label={`Company: ${company}`}>
          <span>
            <small>Company</small>
            <b>{company || "…"}</b>
          </span>
        </div>
        {nav.map((n) => (
          <Link key={n.to} className="nav-item" to={n.to} aria-current={location.pathname.startsWith(n.to) ? "page" : undefined}>
            <span>{n.label}</span>
          </Link>
        ))}
        {backup && backup.level !== "ok" ? (
          <div className={`backup-note ${backup.level}`} role="status" data-testid="backup-note">
            <b>Backups</b>
            <span>{backup.message}</span>
          </div>
        ) : null}
        <div className="bottom">
          {me?.role === "owner_admin" ? (
            <>
              {/* Plain form posts: the browser streams each zip to disk, however large the photos make it. */}
              <form ref={exportForm} method="post" action="/api/exports" hidden />
              <button className="nav-item" type="button" onClick={() => void startExport()} style={{ border: 0, background: "transparent", cursor: "pointer", width: "100%" }}>
                Export records and photos
              </button>
              {exportPlan && exportPlan.parts > 1
                ? Array.from({ length: exportPlan.parts }, (_, i) => (
                    <form key={`${exportPlan.asOf}-${i}`} method="post" action={`/api/exports?${new URLSearchParams({ part: String(i + 1), asOf: exportPlan.asOf }).toString()}`}>
                      <button className="nav-item" type="submit" style={{ border: 0, background: "transparent", cursor: "pointer", width: "100%" }}>
                        Download part {i + 1} of {exportPlan.parts}
                      </button>
                    </form>
                  ))
                : null}
              {exportError ? <p className="hint" role="alert">{exportError}</p> : null}
            </>
          ) : null}
          <button className="nav-item" type="button" onClick={signOut} style={{ border: 0, background: "transparent", cursor: "pointer" }}>
            Sign out
          </button>
        </div>
      </nav>
      <div className="col">
        <header className="topbar" id="topbar">
          <button className="icon-btn plain" type="button" aria-label="Open menu" aria-controls="sidebar" aria-expanded={open} onClick={() => setOpen(!open)}>
            ☰
          </button>
          <img src="/brand/rooftec-logo.png" alt="" width={78} height={32} />
          <span className="where">{where}</span>
        </header>
        {backup && backup.level !== "ok" ? (
          // On a phone the sidebar is folded away, so the notice also shows here.
          <div className={`backup-note ${backup.level} phone-only`} role="status" data-testid="backup-note-phone">
            <b>Backups</b>
            <span>{backup.message}</span>
          </div>
        ) : null}
        {me ? children(me) : <main className="canvas loading">Loading…</main>}
      </div>
    </div>
  );
}
