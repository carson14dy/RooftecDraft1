import { Link } from "react-router";

export function meta() {
  return [{ title: "Rooftec" }];
}

export default function Home() {
  return (
    <main className="auth">
      <div className="panel">
        <img className="brand-mark" src="/brand/rooftec-logo-full.png" alt="" width={233} height={120} />
        <h1>Rooftec</h1>
        <p className="muted">One file per roof job, for DeYoung Roofing.</p>
        <div className="actions" style={{ marginTop: 24, justifyContent: "flex-start" }}>
          <Link className="btn primary" to="/map">Open Rooftec</Link>
        </div>
      </div>
    </main>
  );
}
