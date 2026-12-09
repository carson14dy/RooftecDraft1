import { useEffect } from "react";
import { useNavigate } from "react-router";

import { StatePanel } from "../components/StatePanel";
import { api } from "../lib/api";
import { landingFor } from "../paper/landing";
import { OPENING_HEADING } from "../paper/opening";

export function meta() {
  return [{ title: "Rooftec" }];
}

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
  return (
    <main className="auth auth-home">
      <img className="auth-logo" src="/brand/rooftec-logo.png" alt="Rooftec" width={192} height={78} />
      <StatePanel kind="loading" title={OPENING_HEADING} headingLevel={1} />
    </main>
  );
}
