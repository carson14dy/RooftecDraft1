import { type FormEvent, useEffect, useRef, useState } from "react";

import { Icon } from "../components/Icon";
import { StatePanel } from "../components/StatePanel";

/**
 * The customer's link (T13; FX15-f): /l#t=<token>. The token is read from the address's fragment, which browsers never
 * send to a server, kept in memory only, cleared from the address bar at once, and sent only in the X-Rooftec-Link
 * header, never in a path or query (proxies log those). Every answer is no-store; the page imports nothing of the
 * constants. The signing page is simulated until counsel approves it: a consent and a typed name are recorded as
 * simulated evidence and never sign anything. Each error shows one plain sentence and no data.
 */

export function meta() {
  return [{ title: "Your documents" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" }];
}

/** The page itself is never cached or indexed, and leaks no referrer. */
export function headers() {
  return {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex",
  };
}

interface LinkData {
  purpose: "documents" | "review_and_sign";
  simulated: boolean;
  contractor: {
    legalName: string;
    address: string;
    cityLicenseNo: string;
    exciseLicenseNo: string;
  };
  property: string;
  files: { kind: string; title: string; sha256: string }[];
  expires: { day: string; text: string };
  consented: boolean;
  wording: string;
  /** This link's simulated signature, once recorded: the page shows it instead of the form (one per link). */
  signed?: { typedName: string; at: string; simulated: true } | null;
}

class LinkError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const PLAIN: Record<string, string> = {
  link_unavailable: "This link is not available.",
  link_expired: "This link has expired. Ask your contractor for a new one.",
  link_revoked: "This link was withdrawn by your contractor.",
  link_closed: "This link is no longer current. Ask your contractor for your current documents.",
  no_token: "This page opens from the link in your contractor's message. Open that link again.",
};

async function call<T>(token: string, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/public/link${path}`, {
    method,
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    headers: {
      "x-rooftec-link": token,
      accept: "application/json",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new LinkError(res.status, data?.error ?? "error", PLAIN[data?.error] ?? data?.message ?? "Something went wrong. Try again later.");
  return data as T;
}

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export default function LinkPage() {
  const token = useRef<string | null>(null);
  const [data, setData] = useState<LinkData | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signed, setSigned] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const signKey = useRef(newKey());

  /** Loads the link held now; an answer for a link that is no longer held is dropped. */
  const load = async () => {
    const mine = token.current;
    if (!mine) {
      setFailure(PLAIN.no_token!);
      return;
    }
    try {
      const d = await call<LinkData>(mine, "GET", "");
      if (token.current !== mine) return;
      setData(d);
      setFailure(null);
    } catch (e) {
      if (token.current !== mine) return;
      setData(null);
      setFailure(e instanceof LinkError ? e.message : "Something went wrong. Try again later.");
    }
  };

  // The token is read on mount and whenever the fragment changes in this document (a second link opened in the same tab
  // is a same-document navigation): it leaves the address bar at once, and the page starts over for the new link.
  useEffect(() => {
    const adopt = () => {
      const m = /(?:^#|&)t=([A-Za-z0-9_-]{20,100})(?:&|$)/.exec(window.location.hash);
      if (!m && token.current) {
        // A fragment without a token (or an emptied one) does not change the link held.
        if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
        return;
      }
      token.current = m ? m[1]! : null;
      // The token leaves the address bar at once: not in history, bookmarks or a screenshot of the address.
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
      setData(null);
      setFailure(null);
      setNotice(null);
      setSigned(null);
      setActionError(null);
      setBusy(false);
      signKey.current = newKey();
      void load();
    };
    adopt();
    window.addEventListener("hashchange", adopt);
    window.addEventListener("popstate", adopt);
    return () => {
      window.removeEventListener("hashchange", adopt);
      window.removeEventListener("popstate", adopt);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Runs one action for the link held now; its result is dropped if another link was opened meanwhile. */
  const act = async (fn: (mine: string) => Promise<void>) => {
    const mine = token.current;
    if (!mine) return;
    setActionError(null);
    setBusy(true);
    try {
      await fn(mine);
    } catch (e) {
      if (token.current !== mine) return;
      if (e instanceof LinkError && e.status === 410) {
        setData(null);
        setFailure(e.message);
      } else setActionError(e instanceof Error ? e.message : "That did not work. Try again.");
    } finally {
      if (token.current === mine) setBusy(false);
    }
  };

  const view = (sha256: string) =>
    act(async (mine) => {
      const res = await fetch(`/api/public/link/files/${sha256}`, {
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { "x-rooftec-link": mine },
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        throw new LinkError(res.status, d?.error ?? "error", PLAIN[d?.error] ?? d?.message ?? "The document could not be opened.");
      }
      const url = URL.createObjectURL(await res.blob());
      const w = window.open(url, "_blank");
      if (!w && token.current === mine) setNotice("Your browser blocked the new tab. Allow pop-ups for this page, then press View again.");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });

  const consent = () =>
    act(async (mine) => {
      await call(mine, "POST", "/consent", {});
      if (token.current === mine) await load();
    });

  const sign = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const typed = (e.currentTarget.elements.namedItem("typed-name") as HTMLInputElement).value.trim();
    const contract = data?.files.find((f) => f.kind === "contract");
    void act(async (mine) => {
      const r = await call<{ message: string }>(mine, "POST", "/sign", {
        typedName: typed,
        shownDocumentSha256: contract?.sha256 ?? "",
        idempotencyKey: signKey.current,
      });
      if (token.current === mine) setSigned(r.message);
    });
  };

  // An executed copy (it carries the execution record) is for keeping; a quote's documents are for signing and returning.
  const executedCopy = data?.purpose === "documents" && data.files.some((f) => f.kind === "execution_record");

  const locked = data?.purpose === "review_and_sign" && !data.consented;
  const title = !data ? "" : data.purpose === "review_and_sign" ? "Your agreement to review" : executedCopy ? "Your signed agreement" : "Your documents";

  return (
    <main className="link-page">
      <div className="link-col">
        <header className="link-brand">
          <img className="link-logo" src="/brand/rooftec-logo.png" alt="Rooftec" width={192} height={78} />
          {data ? <p className="link-company">{data.contractor.legalName}</p> : null}
        </header>
        {failure ? (
          <div className="panel link-card link-failure-card">
            <span className="icon-tile">
              <Icon name="info" />
            </span>
            <div className="link-failure-text">
              <h1>Your documents</h1>
              <p className="link-failure" role="alert" data-testid="link-failure">
                {failure}
              </p>
            </div>
          </div>
        ) : !data ? (
          <StatePanel kind="loading" title="Your documents" headingLevel={1} message="Opening your documents." />
        ) : (
          <>
            {data.simulated ? (
              <p className="link-banner" role="note" data-testid="simulated-banner">
                <span className="icon-tile">
                  <Icon name="lock" />
                </span>
                <span>
                  <b>SIMULATED SIGNING: this page does not sign anything.</b> Wording {data.wording}. Your contractor will send the paper to sign and return.
                </span>
              </p>
            ) : null}
            <div className="link-grid">
              {data.purpose === "review_and_sign" && !data.consented ? (
                <section className="panel link-card stack tight consent-step link-consent" aria-labelledby="consent-h">
                  <h2 id="consent-h">Electronic records</h2>
                  <p>
                    [{data.wording}] I agree to receive and review these documents electronically. Wording not yet written - {data.wording}.
                  </p>
                  <div>
                    <button className="btn primary" type="button" disabled={busy} onClick={() => void consent()} data-testid="consent">
                      I agree
                    </button>
                  </div>
                </section>
              ) : null}

              <section className="panel link-card stack link-docs" aria-labelledby="files-h">
                <div className="link-title">
                  <span className="icon-tile">
                    <Icon name="documents" />
                  </span>
                  <div className="link-title-text">
                    <h1>{title}</h1>
                    <p className="muted">For {data.property}</p>
                  </div>
                </div>
                <dl className="kv compact wrap contractor" data-testid="contractor">
                  <div>
                    <dt>Contractor</dt>
                    <dd>{data.contractor.legalName}</dd>
                  </div>
                  <div>
                    <dt>Address</dt>
                    <dd>{data.contractor.address}</dd>
                  </div>
                  <div>
                    <dt>City contractor licence no.</dt>
                    <dd>{data.contractor.cityLicenseNo}</dd>
                  </div>
                  <div>
                    <dt>SD excise tax licence no.</dt>
                    <dd>{data.contractor.exciseLicenseNo}</dd>
                  </div>
                </dl>
                <p className="muted" data-testid="link-expiry">
                  {data.expires.text}.
                </p>
                <h2 id="files-h">Documents</h2>
                <ul className="link-files">
                  {data.files.map((f) => (
                    <li key={f.sha256} data-kind={f.kind}>
                      <div>
                        <b>{f.title}</b>
                        <span className="hash full" data-testid={`fingerprint-${f.kind}`}>
                          {f.sha256}
                        </span>
                        <span className="muted small">Fingerprint (SHA-256): it matches the copy your contractor keeps.</span>
                      </div>
                      <button
                        className={locked ? "btn" : "btn primary"}
                        type="button"
                        disabled={busy}
                        aria-disabled={locked ? "true" : undefined}
                        aria-describedby={locked ? "locked-hint" : undefined}
                        onClick={() => (locked ? undefined : void view(f.sha256))}
                      >
                        View PDF
                      </button>
                    </li>
                  ))}
                </ul>
                {locked ? (
                  <p className="muted locked-hint" id="locked-hint">
                    Agree to electronic records above to open the documents.
                  </p>
                ) : null}
                {data.purpose === "documents" ? (
                  executedCopy ? (
                    <p className="muted">Your copy of the signed agreement. Keep it for your records - {data.wording}.</p>
                  ) : (
                    <p className="muted">Print, sign and return as your contractor asks - {data.wording}.</p>
                  )
                ) : null}
              </section>

              {data.purpose === "review_and_sign" && data.consented ? (
                signed || data.signed ? (
                  <section className="panel link-card link-sign">
                    <p className="ok-note" role="status" data-testid="signed-note">
                      {signed ?? `Recorded as a simulated signature (${data.signed!.typedName}, ${data.signed!.at}). It does not sign the agreement.`}
                    </p>
                  </section>
                ) : (
                  <form className="panel link-card form link-sign" aria-label="Type your name" onSubmit={sign}>
                    <h2 className="sub-head">Typed name (simulated)</h2>
                    <p className="muted">
                      This records a simulated signature only. It does not sign the agreement; your contractor will send the paper to sign.
                    </p>
                    <div className="field">
                      <label htmlFor="typed-name">Your full name</label>
                      <input className="input" id="typed-name" name="typed-name" required maxLength={120} autoComplete="name" />
                    </div>
                    <div>
                      <button className="btn primary" type="submit" disabled={busy}>
                        Record my typed name
                      </button>
                    </div>
                  </form>
                )
              ) : null}
              {notice ? <p className="notice link-aside">{notice}</p> : null}
              {actionError ? (
                <p className="error link-aside" role="alert">
                  {actionError}
                </p>
              ) : null}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
