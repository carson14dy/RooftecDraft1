import { type ReactNode, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { api, ApiError } from "../lib/api";

export interface Me {
  userId: string;
  companyId: string;
  role: "owner_admin" | "estimator" | "crew";
}

/**
 * The office shell from design draft #1: the labelled sidebar on the page ground, folding into a top bar on a
 * phone. It checks the session once and sends a signed-out visitor to sign in.
 */
export function Shell({ where, children }: { where: string; children: (me: Me) => ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [company, setCompany] = useState<string>("");
  const [open, setOpen] = useState(false);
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

  const signOut = async () => {
    await api("POST", "/api/auth/sign-out", {}).catch(() => undefined);
    navigate("/sign-in", { replace: true });
  };

  const nav = [
    { to: "/map", label: "Map and properties" },
    { to: "/crew", label: "Crew view" },
  ];
  return (
    <div className="app">
      <nav className={`sidebar${open ? " open" : ""}`} id="sidebar" aria-label="Main">
        <Link className="brand" to="/map" aria-label="Rooftec home">
          <img src="/brand/rooftec-lockup-light.svg" alt="Rooftec" width={97} height={28} />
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
        <div className="bottom">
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
          <img src="/brand/rooftec-icon-light.svg" alt="" width={28} height={28} />
          <span className="where">{where}</span>
        </header>
        {me ? children(me) : <main className="canvas loading">Loading…</main>}
      </div>
    </div>
  );
}
