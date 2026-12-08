// The old screens in the person's language (A39a part 2; plan 1.4h, rows W57, W58, W60). Every screen already on main
// that is not in the office frame (the office pages under routes/_old-screens.tsx and the crew phone) reads its fixed words
// in the language of the signed-in member, through the same walk as the frame (app/shell/words.ts) over the same word
// files and the company's changed words. A screen marks its root `data-sh-words`; a page that does not (sign-in, the
// customer's link) is not walked, and the public pages are left alone on purpose (A8a, A32, A49). Typed text, money,
// numbers, job numbers and clock values have no row and stay as they are.
//
// These pages have no viewer, so the person's language and company come once from GET /api/me (the same record the frame
// reads). With no answer at all (the crew phone offline) they come from the member this phone saved, so the crew page
// still reads in Español from the cached word files (public/sw.js).
import { useEffect, useState } from "react";
import { useLocation } from "react-router";

import { api, ApiError } from "../lib/api";
import { LANGUAGES, type Language } from "../lib/people";
import { getMeta } from "../lib/photo-store";
import { useShellWords } from "./words";

export interface Who {
  language: Language;
  companyId: string;
}

/** A page with no member behind it: sign-in, the password page and the customer's link. */
export const PUBLIC_PATH = /^\/(sign-in|set-password|l)(\/|$)/;

const asWho = (x: unknown): Who | null => {
  const r = (x ?? {}) as { language?: unknown; companyId?: unknown };
  return typeof r.companyId === "string" && r.companyId && (LANGUAGES as readonly unknown[]).includes(r.language) ? { language: r.language as Language, companyId: r.companyId } : null;
};

/** The signed-in member's language and company: from the server, else (no answer) from the member this phone saved. */
export async function readWho(
  read: () => Promise<unknown> = () => api("GET", "/api/me"),
  saved: () => Promise<unknown> = () => getMeta("me"),
): Promise<Who | null> {
  try {
    return asWho(await read());
  } catch (e) {
    if (e instanceof ApiError) return null; // signed out, or no right here: nothing to turn
    try {
      return asWho(await saved());
    } catch {
      return null;
    }
  }
}

function Walk({ who }: { who: Who }) {
  useShellWords(who.language, who.companyId);
  return null;
}

/** Rendered once by the old screens' layout: finds the member, then keeps the marked pages in their language. */
export function OldScreenWords() {
  const { pathname } = useLocation();
  const skip = PUBLIC_PATH.test(pathname);
  const [who, setWho] = useState<Who | null>(null);
  useEffect(() => {
    if (skip) return;
    let live = true;
    void readWho().then((w) => {
      if (live) setWho(w);
    });
    return () => {
      live = false;
    };
  }, [skip]);
  return who && !skip ? <Walk who={who} /> : null;
}
