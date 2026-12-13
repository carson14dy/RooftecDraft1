// The customer link page's data and actions (A38 T2): GET /api/public/link, and the posts and file reads beside it, kept from the old link page (T13; FX15-f).
// The token is read from the address's fragment (`/l#t=<token>`, which browsers never send to a server), kept in memory only, cleared from the address bar at once,
// and sent only in the x-rooftec-link header, never in a path, a query, a log line or the page's HTML. Every call goes to a fixed /api/public/link address with no
// cookie and no referrer. `dataOf` is pure (the server's answer to what the page means); the hook below does the reading.
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { t } from "./words";

export interface LinkFile {
  kind: string;
  title: string;
  sha256: string;
}

/** The public answer (docs/changes/2026-12-10-A38a.md: an allowed list of keys), and on an invoice link only `invoice`. */
export interface LinkBody {
  purpose: "documents" | "review_and_sign";
  simulated: boolean;
  contractor: { legalName: string; address: string; cityLicenseNo: string; exciseLicenseNo: string };
  property: string;
  files: LinkFile[];
  expires: { day: string; text: string };
  consented: boolean;
  wording: string;
  /** This link's simulated signature, once recorded (one per link). */
  signed: { typedName: string; at: string } | null;
  invoice: { dueNowCents: string | null; payee: string } | null;
}

export const FAILS = ["link_unavailable", "link_expired", "link_revoked", "link_closed", "not_current", "no_token", "error"] as const;
export type FailCode = (typeof FAILS)[number];

export type LinkData = "loading" | { fail: FailCode } | { link: LinkBody };

/** The server's error code as a state of the page; a code the page does not know is the plain "something went wrong". */
export const failOf = (code: unknown): FailCode => (typeof code === "string" && (FAILS as readonly string[]).includes(code) ? (code as FailCode) : "error");

const str = (x: unknown): string => (typeof x === "string" ? x : "");

/** What the server's answer means to the page. Pure: the hook reads the response, this decides. */
export function dataOf(status: number, body: unknown): LinkData {
  const b = (body ?? {}) as Record<string, unknown>;
  if (status !== 200) return { fail: failOf(b.error) };
  if ((b.purpose !== "documents" && b.purpose !== "review_and_sign") || !Array.isArray(b.files)) return { fail: "error" };
  const c = (b.contractor ?? {}) as Record<string, unknown>;
  const e = (b.expires ?? {}) as Record<string, unknown>;
  const s = b.signed as Record<string, unknown> | null | undefined;
  const inv = b.invoice as Record<string, unknown> | null | undefined;
  return {
    link: {
      purpose: b.purpose,
      simulated: b.simulated === true,
      contractor: { legalName: str(c.legalName), address: str(c.address), cityLicenseNo: str(c.cityLicenseNo), exciseLicenseNo: str(c.exciseLicenseNo) },
      property: str(b.property),
      files: (b.files as unknown[])
        .map((f) => (f ?? {}) as Record<string, unknown>)
        .filter((f) => typeof f.sha256 === "string" && f.sha256 !== "")
        .map((f) => ({ kind: str(f.kind), title: str(f.title), sha256: str(f.sha256) })),
      expires: { day: str(e.day), text: str(e.text) },
      consented: b.consented === true,
      wording: str(b.wording),
      signed: s && typeof s === "object" ? { typedName: str(s.typedName), at: str(s.at) } : null,
      invoice: inv && typeof inv === "object" ? { dueNowCents: typeof inv.dueNowCents === "string" ? inv.dueNowCents : null, payee: str(inv.payee) } : null,
    },
  };
}

/** The token in an address's fragment (`#t=<token>`), or null. */
export const tokenOf = (hash: string): string | null => /(?:^#|&)t=([A-Za-z0-9_-]{20,100})(?:&|$)/.exec(hash)?.[1] ?? null;

export class LinkError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function call(token: string, method: "GET" | "POST", path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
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
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const d = (data ?? {}) as { error?: unknown; message?: unknown };
    throw new LinkError(res.status, typeof d.error === "string" ? d.error : "error", typeof d.message === "string" ? d.message : "");
  }
  return { status: res.status, body: data };
}

/** The server's reason when the job's papers are Spanish and a lawyer has not approved the Spanish wording (A33b3): its message is a sentence for staff. */
export const SIGN_HELD = "spanish_wording_not_lawyer_approved";

/** What the page shows for a failed action: the server's own message, except a held sign, which gets a sentence for the customer and hides the typed-name form. */
export function failureOf(e: unknown): { message: string; signHeld: boolean } {
  if (e instanceof LinkError && e.code === SIGN_HELD) return { message: t("This agreement cannot be signed on this page right now. Please contact your contractor."), signHeld: true };
  return { message: e instanceof LinkError && e.message ? e.message : t("That did not work. Try again."), signHeld: false };
}

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export interface LinkState {
  data: LinkData;
  busy: boolean;
  notice: string | null;
  actionError: string | null;
  /** The message the server answered to this page's own typed name. */
  signed: string | null;
  /** The server held the signature (Spanish wording not approved by a lawyer): the typed-name form is not drawn. */
  signHeld: boolean;
  agree: () => void;
  view: (sha256: string) => void;
  sign: (e: FormEvent<HTMLFormElement>) => void;
}

export function useLinkData(): LinkState {
  const token = useRef<string | null>(null);
  const [data, setData] = useState<LinkData>("loading");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signed, setSigned] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [signHeld, setSignHeld] = useState(false);
  const signKey = useRef(newKey());
  const working = useRef(false);
  const files = useRef<LinkFile[]>([]);

  /** Loads the link held now; an answer for a link that is no longer held is dropped. */
  const load = useCallback(async () => {
    const mine = token.current;
    if (!mine) {
      setData({ fail: "no_token" });
      return;
    }
    try {
      const r = await call(mine, "GET", "");
      if (token.current !== mine) return;
      const next = dataOf(r.status, r.body);
      files.current = typeof next === "object" && "link" in next ? next.link.files : [];
      setData(next);
    } catch (e) {
      if (token.current !== mine) return;
      files.current = [];
      setData({ fail: e instanceof LinkError ? failOf(e.code) : "error" });
    }
  }, []);

  // The token is read on mount and whenever the fragment changes in this document (a second link opened in the same tab is a same-document navigation): it leaves the
  // address bar at once, and the page starts over for the new link.
  useEffect(() => {
    const adopt = () => {
      const found = tokenOf(window.location.hash);
      if (!found && token.current) {
        // A fragment without a token (or an emptied one) does not change the link held.
        if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
        return;
      }
      token.current = found;
      // The token leaves the address bar at once: not in history, bookmarks or a screenshot of the address.
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
      setData("loading");
      setNotice(null);
      setSigned(null);
      setActionError(null);
      setSignHeld(false);
      setBusy(false);
      working.current = false;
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
  }, [load]);

  /** Runs one action for the link held now; its result is dropped if another link was opened meanwhile. */
  const act = useCallback(async (fn: (mine: string) => Promise<void>) => {
    const mine = token.current;
    if (!mine || working.current) return;
    working.current = true;
    setActionError(null);
    setBusy(true);
    try {
      await fn(mine);
    } catch (e) {
      if (token.current !== mine) return;
      if (e instanceof LinkError && e.status === 410) setData({ fail: failOf(e.code) });
      else {
        const f = failureOf(e);
        setActionError(f.message);
        if (f.signHeld) setSignHeld(true);
      }
    } finally {
      if (token.current === mine) {
        working.current = false;
        setBusy(false);
      }
    }
  }, []);

  const view = useCallback(
    (sha256: string) => {
      void act(async (mine) => {
        const res = await fetch(`/api/public/link/files/${sha256}`, {
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          headers: { "x-rooftec-link": mine },
        });
        if (!res.ok) {
          const d = (await res.json().catch(() => null)) as { error?: unknown; message?: unknown } | null;
          throw new LinkError(res.status, typeof d?.error === "string" ? d.error : "error", typeof d?.message === "string" ? d.message : t("The document could not be opened."));
        }
        const url = URL.createObjectURL(await res.blob());
        const w = window.open(url, "_blank");
        if (!w && token.current === mine) setNotice(t("Your browser blocked the new tab. Allow pop-ups for this page, then press View again."));
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      });
    },
    [act],
  );

  const agree = useCallback(() => {
    void act(async (mine) => {
      await call(mine, "POST", "/consent", {});
      if (token.current === mine) await load();
    });
  }, [act, load]);

  const sign = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const typed = (e.currentTarget.elements.namedItem("typed-name") as HTMLInputElement).value.trim();
      const contract = files.current.find((f) => f.kind === "contract");
      void act(async (mine) => {
        const r = await call(mine, "POST", "/sign", { typedName: typed, shownDocumentSha256: contract?.sha256 ?? "", idempotencyKey: signKey.current });
        const message = (r.body as { message?: unknown } | null)?.message;
        if (token.current === mine) setSigned(typeof message === "string" ? message : "");
      });
    },
    [act],
  );

  return { data, busy, notice, actionError, signed, signHeld, agree, view, sign };
}
