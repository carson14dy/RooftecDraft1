import { useEffect } from "react";
import { useNavigate } from "react-router";

import { panelOf } from "../kit/PanelState";
import { api } from "../lib/api";
import { landingFor } from "../paper/landing";
import { OPENING_HEADING } from "../paper/opening";
import logo from "../../public/brand/rooftec-logo.png?url";
import kit from "../styles/kit.css?url";
import shell from "../styles/shell.css?url";
import page from "../styles/pages/SignIn.css?url";

export function meta() {
  return [{ title: "Rooftec" }];
}

// The front door draws on the sign-in board's page sheet (logo, one card, one column) and loads its own sheets, as sign in
// does (A24): the paper layout loads none (tests/unit/client-bundle.test.ts).
export const links = () => [shell, kit, page].map((href) => ({ rel: "stylesheet", href }));

const LOADING = panelOf("loading", false);

/** The front door: a visitor goes to sign-in, everyone else to their own first page (app/paper/landing.ts). */
export default function Index() {
  const navigate = useNavigate();
  useEffect(() => {
    let live = true;
    api<{ role: string }>("GET", "/api/me")
      .then((me) => live && navigate(landingFor(me.role), { replace: true }))
      .catch(() => live && navigate("/sign-in", { replace: true }));
    return () => {
      live = false;
    };
  }, [navigate]);
  // The kit's loading panel (K2, app/kit/PanelState.ts): a busy status, then the design's skeleton rows.
  return (
    <div className="sv-app">
      <div className="sv-shell">
        <main className="sv-main" id="sv-main">
          <div className="pg-phone">
            <div className="pg-body">
              <img className="pg-logo" src={logo} alt="Rooftec" />
              <section className="pg-card" role={LOADING.role} aria-busy={LOADING.busy || undefined}>
                <h1 className="pg-h1">{OPENING_HEADING}</h1>
                <ul className="kit-skel" aria-hidden="true">
                  <li />
                  <li />
                </ul>
              </section>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
