import { useEffect } from "react";
import { useNavigate } from "react-router";

import { StatePanel } from "../components/StatePanel";
import { api } from "../lib/api";

export function meta() {
  return [{ title: "Rooftec" }];
}

/** The front door: a visitor goes to sign-in, Crew to today's jobs, everyone else to the Pipeline (the office home). */
export default function Home() {
  const navigate = useNavigate();
  useEffect(() => {
    let live = true;
    api<{ role: string }>("GET", "/api/me")
      .then((me) => live && navigate(me.role === "crew" ? "/crew" : "/pipeline", { replace: true }))
      .catch(() => live && navigate("/sign-in", { replace: true }));
    return () => {
      live = false;
    };
  }, [navigate]);
  return (
    <main className="auth auth-home">
      <img className="auth-logo" src="/brand/rooftec-logo.png" alt="Rooftec" width={192} height={78} />
      <StatePanel kind="loading" title="Opening Rooftec" headingLevel={1} />
    </main>
  );
}
